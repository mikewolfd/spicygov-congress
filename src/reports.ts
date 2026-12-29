/** The reports in which committees explain a bill, found in its official steps. */
import type { Bill } from './model.ts';

export interface CommitteeReport { name: string; date: string; url: string; /** Set when both chambers' negotiators wrote it, about the version they agreed on. */ final: boolean; }
const WRITTEN = /\b(H\. ?Rept\.|S\. ?Rept\.|written report No\.|Report No\.)\s*(\d+)-(\d+)/gi;
/** The oldest first. The Senate's own lines give only a number. */
export function committeeReports({ congress, actions }: Pick<Bill, 'congress' | 'actions'>): CommitteeReport[] {
  const found = new Map<string, CommitteeReport>();
  for (const a of [...actions].sort((x, y) => x.date.localeCompare(y.date))) {
    for (const [, kind, of, number] of a.text.matchAll(WRITTEN)) {
      if (Number(of) !== congress) continue;
      const [chamber, type] = /^h/i.test(kind!) ? ['House', 'hrpt'] : ['Senate', 'srpt'];
      const name = `${chamber} Report ${of}-${number}`;
      if (!found.has(name)) found.set(name, { name, date: a.date, final: /conference report/i.test(a.text), url: `https://www.congress.gov/${of}/crpt/${type}${number}/CRPT-${of}${type}${number}.pdf` });
    }
  }
  return [...found.values()];
}
