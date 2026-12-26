/** ZIP codes and the House districts they reach, from Data and Democracy's table. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** A state, its district (0 where the whole state is one, nothing where the ZIP code's can't be told), and the percent of the ZIP code there. */
export type Part = [state: string, district: number | null, percent: number];
/** `next` is set when the largest part of the ZIP code changes district with the next Congress. */
export interface Zip { now: Part[]; next?: Part[]; }
export interface ZipRow { zip5: string; state: string; [districts: `districts_${number}`]: string; }

const FIPS: Record<string, string> = {
  '01': 'AL', '02': 'AK', '04': 'AZ', '05': 'AR', '06': 'CA', '08': 'CO', '09': 'CT', 10: 'DE', 11: 'DC', 12: 'FL', 13: 'GA', 15: 'HI', 16: 'ID', 17: 'IL', 18: 'IN', 19: 'IA', 20: 'KS', 21: 'KY', 22: 'LA', 23: 'ME', 24: 'MD', 25: 'MA', 26: 'MI', 27: 'MN', 28: 'MS', 29: 'MO', 30: 'MT', 31: 'NE', 32: 'NV', 33: 'NH', 34: 'NJ', 35: 'NM', 36: 'NY', 37: 'NC', 38: 'ND', 39: 'OH', 40: 'OK', 41: 'OR', 42: 'PA', 44: 'RI', 45: 'SC', 46: 'SD', 47: 'TN', 48: 'TX', 49: 'UT', 50: 'VT', 51: 'VA', 53: 'WA', 54: 'WV', 55: 'WI', 56: 'WY',
};
/** The table gives these no district, because each is one. */
const ONE_SEAT = new Set(['AS', 'DC', 'GU', 'MP', 'PR', 'VI']);

/** "4837:0.98 4810:0.02", the largest share first. */
function partsOf(packed: string, state: string): Part[] {
  if (!packed) return [[state, ONE_SEAT.has(state) ? 0 : null, 100]];
  return packed.split(' ').map((pair) => {
    const [geoid = '', share = ''] = pair.split(':');
    const [abbr, code] = [FIPS[geoid.slice(0, 2)], Number(geoid.slice(2))];
    if (!abbr || geoid.length !== 4 || !Number.isInteger(code) || !(Number(share) > 0)) throw new Error(`Unreadable district "${pair}"`);
    // The Census Bureau writes 98 for a delegate's district.
    return [abbr, code === 98 ? 0 : code, Math.round(Number(share) * 100)];
  });
}

export function readZips(): ZipRow[] {
  const [head = '', ...lines] = readFileSync(join(import.meta.dirname, 'data/zips.csv'), 'utf8').trimEnd().split('\n');
  const names = head.split(',');
  return lines.map((line) => {
    const cells = line.split(',');
    if (cells.length !== names.length) throw new Error(`Unreadable ZIP code row "${line}"`);
    return Object.fromEntries(names.map((name, i) => [name, cells[i]])) as unknown as ZipRow;
  });
}

/** One small group for each first three digits, so a lookup loads only its neighbors. Nothing when the table lacks this Congress's lines. */
export function zipGroups(rows: readonly ZipRow[], congress: number): Map<string, Record<string, Zip>> {
  const groups = new Map<string, Record<string, Zip>>();
  for (const row of rows) {
    const packed = row[`districts_${congress}`];
    if (packed === undefined) return new Map();
    const now = partsOf(packed, row.state);
    const later = row[`districts_${congress + 1}`];
    const next = later ? partsOf(later, row.state) : undefined;
    const prefix = row.zip5.slice(0, 3);
    const group = groups.get(prefix) ?? {};
    group[row.zip5] = { now, ...(next && String(next[0]!.slice(0, 2)) !== String(now[0]!.slice(0, 2)) ? { next } : {}) };
    groups.set(prefix, group);
  }
  return groups;
}
