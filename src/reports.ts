/** The reports in which committees explain a bill, found in its official steps. */
import { isOnline } from './laws.ts';
import type { Bill, CommitteeReport } from './model.ts';

export type { CommitteeReport };

/** Recent committee report PDFs can take weeks to appear on Congress.gov. Older ones are settled. */
const SETTLED_DAYS = 60;
const CONCURRENCY = 4;
const WRITTEN = /\b(H\. ?Rept\.|S\. ?Rept\.|written report No\.|Report No\.)\s*(\d+)-(\d+)(?:,?\s*(?:Part|Pt\.?)\s*([IVX]+|[1-9]\d*)\b)?/gi;

interface ParsedReport { base: string; label: string; part: number; date: string; url: string; final: boolean; }

function parsePart(raw: string | undefined): number {
  if (!raw) return 1;
  if (/^\d+$/.test(raw)) return Math.max(1, Number(raw));
  const values: Record<string, number> = { i: 1, v: 5, x: 10 };
  const s = raw.toLowerCase();
  let total = 0;
  for (let i = 0; i < s.length; i += 1) {
    const [cur, next] = [values[s[i]!] ?? 0, values[s[i + 1]!] ?? 0];
    total += cur < next ? -cur : cur;
  }
  return total >= 1 ? total : 1;
}

/** The oldest first, keeping each part distinct. The Senate's own lines give only a number. */
export function committeeReports({ congress, actions }: Pick<Bill, 'congress' | 'actions'>): (CommitteeReport & { url: string })[] {
  const found = new Map<string, ParsedReport>();
  const partsByBase = new Map<string, Set<number>>();
  for (const a of [...actions].sort((x, y) => x.date.localeCompare(y.date))) {
    for (const [, kind, of, number, rawPart] of a.text.matchAll(WRITTEN)) {
      if (Number(of) !== congress) continue;
      const [chamber, type] = /^h/i.test(kind!) ? ['House', 'hrpt'] : ['Senate', 'srpt'];
      const part = parsePart(rawPart);
      const base = `${type}:${of}-${number}`;
      const key = `${base}:${part}`;
      if (found.has(key)) continue;
      const suffix = part > 1 ? `-pt${part}` : '';
      found.set(key, {
        base,
        label: `${chamber} Report ${of}-${number}`,
        part,
        date: a.date,
        final: /conference report/i.test(a.text),
        url: `https://www.congress.gov/${of}/crpt/${type}${number}/CRPT-${of}${type}${number}${suffix}.pdf`,
      });
      const parts = partsByBase.get(base) ?? new Set<number>();
      parts.add(part);
      partsByBase.set(base, parts);
    }
  }
  return [...found.values()]
    .sort((a, b) => a.date.localeCompare(b.date) || a.part - b.part || a.label.localeCompare(b.label))
    .map((r) => ({
      name: (partsByBase.get(r.base)?.size ?? 1) > 1 || r.part > 1 ? `${r.label}, Part ${r.part}` : r.label,
      date: r.date,
      url: r.url,
      final: r.final,
    }));
}

/** Attaches each bill's committee reports, omitting links to recent PDFs that Congress.gov hasn't published yet. */
export async function findReports(bills: readonly Bill[], today: string, online = isOnline): Promise<{ reports: number; asked: number; waiting: string[] }> {
  const checked = new Map<string, Promise<boolean>>();
  const check = (url: string): Promise<boolean> => {
    let known = checked.get(url);
    if (!known) {
      known = Promise.resolve().then(() => online(url));
      checked.set(url, known);
    }
    return known;
  };
  const cutoff = Date.parse(today) - SETTLED_DAYS * 86_400_000;
  const pending: { report: CommitteeReport; url: string }[] = [];
  const waiting: string[] = [];
  let reports = 0;

  for (const bill of bills) {
    const parsed = committeeReports(bill);
    if (!parsed.length) continue;
    reports += parsed.length;
    const attached: CommitteeReport[] = [];
    for (const r of parsed) {
      if (Date.parse(r.date) > cutoff) {
        const entry: CommitteeReport = { name: r.name, date: r.date, final: r.final };
        attached.push(entry);
        pending.push({ report: entry, url: r.url });
      } else {
        attached.push(r);
      }
    }
    bill.reports = attached;
  }

  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < pending.length) {
      const item = pending[next++]!;
      if (await check(item.url)) item.report.url = item.url;
      else waiting.push(item.report.name);
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, pending.length) }, worker));
  return { reports, asked: checked.size, waiting };
}
