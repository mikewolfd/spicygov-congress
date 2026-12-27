/** Which official text a public law's number opens. */
import type { Bill } from './model.ts';

/** A law's own text can take weeks to come out, and not in order. One this old has it. */
const SETTLED_DAYS = 120;
const LAW = /^became public law no:?\s*(\d+)-(\d+)/i;

const lawText = (congress: string, number: string): string => `https://www.congress.gov/${congress}/plaws/publ${number}/PLAW-${congress}publ${number}.pdf`;

/** Whether Congress.gov has the file. When it can't be asked, the answer is no, and the page links to a text that is there. */
export async function isOnline(url: string): Promise<boolean> {
  try {
    const response = await fetch(url, { headers: { 'user-agent': 'spicygov-congress-site/1.0' }, signal: AbortSignal.timeout(15_000) });
    await response.body?.cancel();
    return response.ok && /pdf/.test(response.headers.get('content-type') ?? '');
  } catch {
    return false;
  }
}

/** Gives each bill that became a public law its number and its text: the law's own, or the final bill until that is out. */
export async function findLaws(bills: readonly Bill[], today: string, online = isOnline): Promise<{ laws: number; asked: number; waiting: string[] }> {
  let [laws, asked] = [0, 0];
  const waiting: string[] = [];
  for (const bill of bills) {
    for (const action of bill.actions) {
      const [, congress, number] = LAW.exec(action.text) ?? [];
      if (!congress || !number) continue;
      laws += 1;
      const own = lawText(congress, number);
      let published = true;
      if (Date.parse(today) - Date.parse(action.date) < SETTLED_DAYS * 86_400_000) {
        asked += 1;
        published = await online(own);
      }
      const url = published ? own : bill.versions.find((v) => /^enrolled/i.test(v.name) && v.url)?.url;
      bill.law = { number: `${congress}-${number}`, published, ...(url ? { url } : {}) };
      if (published) for (const v of bill.versions) if (/^public law$/i.test(v.name)) v.url ??= own;
      if (!published) waiting.push(bill.law.number);
      break;
    }
  }
  return { laws, asked, waiting };
}
