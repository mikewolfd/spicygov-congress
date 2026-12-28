/** Checks the built site's size against the active host's limit and formats where bytes went. */
export const MOST_BYTES = 1_000_000_000;
/** Warn at 85% of the GitHub Pages limit so operators have room to act before publishing stops. */
export const WARN_BYTES = 850_000_000;
/** Cloudflare R2 free-tier storage ceiling (10 GB) and 85% early warning. */
export const R2_MOST_BYTES = 10_000_000_000;
export const R2_WARN_BYTES = 8_500_000_000;

export type SiteHost = 'pages' | 'both' | 'r2';

export interface ByteBreakdown {
  byType: Readonly<Record<string, number>>;
  byCongress: Readonly<Record<string, number>>;
}

export interface BudgetOptions {
  warnBytes?: number;
  mostBytes?: number;
  label?: string;
}

export interface BudgetResult {
  level: 'ok' | 'warn' | 'over';
  headroom: number;
  breakdown: string;
  message?: string;
}

const mb = (bytes: number): string => `${(bytes / 1e6).toFixed(1)} MB`;

function parseByteOverride(raw: string | undefined, name: string): number | undefined {
  if (!raw?.trim()) return undefined;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive integer byte count, got ${raw}`);
  }
  return value;
}

/** Resolves budget thresholds for the configured host (`pages`, `both`, or `r2`). */
export function budgetForHost(hostRaw = 'pages', overrides: { warn?: string; most?: string } = {}): Required<BudgetOptions> {
  const host = hostRaw.trim().toLowerCase() || 'pages';
  if (host !== 'pages' && host !== 'both' && host !== 'r2') {
    throw new Error(`SITE_HOST must be pages, both, or r2, got ${hostRaw}`);
  }
  const base = host === 'r2'
    ? { warnBytes: R2_WARN_BYTES, mostBytes: R2_MOST_BYTES, label: 'Cloudflare R2' }
    : { warnBytes: WARN_BYTES, mostBytes: MOST_BYTES, label: 'GitHub Pages' };
  const mostBytes = parseByteOverride(overrides.most, 'MOST_BYTES') ?? base.mostBytes;
  const warnBytes = parseByteOverride(overrides.warn, 'WARN_BYTES') ?? Math.min(base.warnBytes, Math.floor(mostBytes * 0.85));
  return { warnBytes, mostBytes, label: base.label };
}

function sortedEntries(counts: Readonly<Record<string, number>>): [string, number][] {
  return Object.entries(counts).sort(([ak, av], [bk, bv]) => bv - av || ak.localeCompare(bk));
}

function line(label: string, counts: Readonly<Record<string, number>>, total: number): string {
  const entries = sortedEntries(counts);
  if (!entries.length) return `${label}: none`;
  return `${label}: ${entries.map(([key, bytes]) => `${key} ${mb(bytes)} (${total > 0 ? ((bytes / total) * 100).toFixed(1) : '0.0'}%)`).join(', ')}`;
}

/** Formats per-page-type and per-Congress byte totals, largest first. */
export function formatBreakdown(total: number, breakdown: ByteBreakdown): string {
  return `${line('by type', breakdown.byType, total)}\n${line('by Congress', breakdown.byCongress, total)}`;
}

/** Evaluates built site size against the warning threshold and hard host limit. */
export function checkBudget(
  bytes: number,
  breakdown: ByteBreakdown,
  { warnBytes = WARN_BYTES, mostBytes = MOST_BYTES, label = 'GitHub Pages' }: BudgetOptions = {},
): BudgetResult {
  const text = formatBreakdown(bytes, breakdown);
  const headroom = mostBytes - bytes;
  const top = sortedEntries(breakdown.byType)[0];
  const largest = top ? ` Largest: ${top[0]} ${mb(top[1])} (${bytes > 0 ? ((top[1] / bytes) * 100).toFixed(1) : '0.0'}%).` : '';
  if (bytes > mostBytes) {
    return {
      level: 'over',
      headroom,
      breakdown: text,
      message: `The site is larger than ${label} allows: ${mb(bytes)} exceeds ${mb(mostBytes)} limit by ${mb(bytes - mostBytes)}.${largest}\n${text}`,
    };
  }
  if (bytes > warnBytes) {
    return {
      level: 'warn',
      headroom,
      breakdown: text,
      message: `Warning: site is ${mb(bytes)} (${((bytes / mostBytes) * 100).toFixed(1)}% of ${mb(mostBytes)} limit; ${mb(headroom)} headroom remaining).${largest}\n${text}`,
    };
  }
  return { level: 'ok', headroom, breakdown: text };
}
