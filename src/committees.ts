/** Committee directory normalization, bill/hearing linking, and cross-Congress merging. */
import { billLabel, billPath, type Standing } from './facts.ts';
import type { Bill, Committee, CommitteeAssignment, CommitteeChamber, CommitteeReport, Hearing, Lawmaker, Records } from './model.ts';

export interface SubcommitteeSummary {
  systemCode: string;
  name: string;
  hearingCount: number;
  memberCount: number;
}

export interface CommitteeMember {
  id: string;
  name: string;
  party: string;
  state: string;
  position?: string;
  rank?: number;
}

export interface CommitteeHearingRef {
  id: string;
  congress: number;
  title: string;
  date: string;
  status: string;
  type: string;
  witnessCount: number;
  subcommittee?: string;
}

export interface CommitteeBillRef {
  id: string;
  congress: number;
  path: string;
  label: string;
  title: string;
  standing: string;
  since: string;
  reports: CommitteeReport[];
}

export interface CommitteeEntry {
  slug: string;
  systemCode: string;
  name: string;
  fullName: string;
  chamber: CommitteeChamber;
  type?: string;
  website?: string;
  isCurrent: boolean;
  congresses: number[];
  subcommittees: SubcommitteeSummary[];
  members: CommitteeMember[];
  hearings: CommitteeHearingRef[];
  reportedBills: CommitteeBillRef[];
  referredBills: CommitteeBillRef[];
}

export interface CommitteeDirectory {
  /** All active/referenced full committees in this Congress, sorted by chamber then name. */
  list: CommitteeEntry[];
  bySlug: ReadonlyMap<string, CommitteeEntry>;
  byCode: ReadonlyMap<string, CommitteeEntry>;
  /** Maps full display name, parent name, and normalized committee keys to a full committee entry. */
  byName: ReadonlyMap<string, CommitteeEntry>;
  /** Maps bill id to its resolved full committees. */
  billCommittees: ReadonlyMap<string, CommitteeEntry[]>;
}

const CHAMBER_ORDER: Record<CommitteeChamber, number> = { Senate: 0, House: 1, Joint: 2 };

export function parseChamber(raw: string): CommitteeChamber {
  const s = raw.trim().toLowerCase();
  if (s.startsWith('sen')) return 'Senate';
  if (s.startsWith('joi')) return 'Joint';
  return 'House';
}

/** Display name matching hearing records, e.g. "House Financial Services Committee" or "Joint Committee on Taxation". */
export function committeeFullName(chamber: CommitteeChamber, name: string): string {
  const clean = name.trim();
  if (!clean) return `${chamber} Committee`;
  if (chamber === 'Joint') return /^joint\b/i.test(clean) ? clean : `Joint ${clean}`;
  return new RegExp(`^${chamber}\\b`, 'i').test(clean) ? clean : `${chamber} ${clean}`;
}

/** Clean URL slug for a full committee, e.g. "house-financial-services" or "senate-judiciary". */
export function committeeSlug(chamber: CommitteeChamber, name: string): string {
  let clean = name.trim();
  clean = clean.replace(new RegExp(`^${chamber}\\s+`, 'i'), '');
  clean = clean.replace(/^(?:(?:permanent\s+)?(?:select|special)\s+)?committee\s+on\s+(?:the\s+)?/i, '');
  clean = clean.replace(/\s+committee$/i, '');
  const body = clean.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const prefix = chamber.toLowerCase();
  if (!body) return `${prefix}-committee`;
  return body.startsWith(`${prefix}-`) ? body : `${prefix}-${body}`;
}

/** Normalized lookup key aligning "House Financial Services Committee" with "Committee on Financial Services". */
export function normalizeCommitteeKey(chamber: CommitteeChamber | undefined, rawName: string): string {
  let s = rawName.trim();
  // Take parent committee before any ", Subcommittee..." suffix.
  const commaSub = s.indexOf(', ');
  if (commaSub > 0 && /subcommittee/i.test(s.slice(commaSub))) s = s.slice(0, commaSub);
  let inferred = chamber;
  if (!inferred) {
    if (/^senate\b/i.test(s)) inferred = 'Senate';
    else if (/^house\b/i.test(s)) inferred = 'House';
    else if (/^joint\b/i.test(s)) inferred = 'Joint';
  }
  s = s
    .replace(/^(?:u\.?s\.?|united states)\s+/i, '')
    .replace(/^(?:house|senate|joint)\s+/i, '')
    .replace(/^(?:(?:permanent\s+)?(?:select|special|standing)\s+)?committee\s+on\s+(?:the\s+)?/i, '')
    .replace(/\((?:permanent\s+)?(?:select|special)\)/gi, '')
    .replace(/\s+committee$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  return `${(inferred ?? '').toLowerCase()}:${s}`;
}

/** Splits a hearing committee display label into full committee name and optional subcommittee label. */
export function splitHearingCommittee(label: string): { parent: string; chamber: CommitteeChamber; subcommittee?: string } {
  const clean = label.trim();
  const chamber = /^senate\b/i.test(clean) ? 'Senate' : /^joint\b/i.test(clean) ? 'Joint' : 'House';
  const match = /^(.+?),\s+(Subcommittee\b.+|.+\bSubcommittee\b.*)$/i.exec(clean);
  if (match) return { parent: match[1]!.trim(), chamber, subcommittee: match[2]!.trim() };
  return { parent: clean, chamber };
}

/** Extracts committee names mentioned in bill referral/reporting action lines. */
export function committeesNamedInActions(bill: Pick<Bill, 'type' | 'actions'>): { chamber: CommitteeChamber; name: string; reported: boolean }[] {
  const originChamber: CommitteeChamber = bill.type.startsWith('h') ? 'House' : 'Senate';
  const found: { chamber: CommitteeChamber; name: string; reported: boolean }[] = [];
  const seen = new Set<string>();
  const add = (chamber: CommitteeChamber, raw: string, reported: boolean): void => {
    const name = raw.replace(/\s+/g, ' ').replace(/[.,;:]+$/, '').trim();
    if (!name || name.length < 3 || name.length > 100) return;
    const key = `${chamber}|${name.toLowerCase()}|${reported}`;
    if (seen.has(key)) return;
    seen.add(key);
    found.push({ chamber, name, reported });
  };
  for (const action of bill.actions) {
    const text = action.text;
    const rep = /\b(?:reported(?:\s*\([^)]*\))?\s+by|ordered to be reported(?:\s*\([^)]*\))?\s+by)\s+(?:the\s+)?(?:(House|Senate|Joint)\s+)?((?:(?:Permanent\s+)?(?:Select|Special)\s+)?Committee\s+on\s+[^.;]+)/i.exec(text);
    if (rep) {
      const ch = rep[1] ? parseChamber(rep[1]) : /\bH\.\s*Rept\./i.test(text) ? 'House' : /\bS\.\s*Rept\./i.test(text) ? 'Senate' : originChamber;
      add(ch, rep[2]!, true);
    }
    const ref = /\breferred(?:\s+sequentially)?\s+to\s+(?:the\s+)?(?:(House|Senate|Joint)\s+)?((?:(?:Permanent\s+)?(?:Select|Special)\s+)?Committee\s+on\s+[^.;]+)/i.exec(text);
    if (ref) {
      const ch = ref[1] ? parseChamber(ref[1]) : /\bin\s+the\s+senate\b|\bsenate\b/i.test(text) ? 'Senate' : /\bin\s+the\s+house\b|\bhouse\b/i.test(text) ? 'House' : originChamber;
      add(ch, ref[2]!, false);
    }
  }
  return found;
}

const POSITION_ORDER = (pos?: string): number => {
  if (!pos) return 10;
  const p = pos.toLowerCase();
  if (/\bchair(?:man|woman|person)?\b/.test(p) && !/vice|ranking|co-/.test(p)) return 0;
  if (/\branking\b/.test(p)) return 1;
  if (/\bvice\b|\bco-?chair\b/.test(p)) return 2;
  return 5;
};

/** Builds the committee directory and links hearings, bills, reports, and members for one Congress. */
export function buildCommitteeDirectory(
  records: Records,
  standings: ReadonlyMap<string, Standing>,
  lawmakers: ReadonlyMap<string, Lawmaker>,
): CommitteeDirectory {
  const byCode = new Map<string, CommitteeEntry>();
  const subByCode = new Map<string, { systemCode: string; parentCode: string; name: string; chamber: CommitteeChamber }>();
  const byNorm = new Map<string, CommitteeEntry>();
  const byBareNorm = new Map<string, CommitteeEntry[]>();
  const bySlug = new Map<string, CommitteeEntry>();

  const registerKeys = (entry: CommitteeEntry): void => {
    const keys = [
      normalizeCommitteeKey(entry.chamber, entry.name),
      normalizeCommitteeKey(entry.chamber, entry.fullName),
    ];
    for (const key of keys) {
      if (!byNorm.has(key)) byNorm.set(key, entry);
      const bare = key.slice(key.indexOf(':') + 1);
      if (bare) {
        const list = byBareNorm.get(bare) ?? [];
        if (!list.includes(entry)) list.push(entry);
        byBareNorm.set(bare, list);
      }
    }
  };

  const makeEntry = (c: Committee): CommitteeEntry => {
    const fullName = committeeFullName(c.chamber, c.name);
    let slug = committeeSlug(c.chamber, c.name);
    if (bySlug.has(slug)) {
      const suffix = c.systemCode.toLowerCase().replace(/[^a-z0-9]+/g, '');
      slug = `${slug}-${suffix || bySlug.size}`;
    }
    const entry: CommitteeEntry = {
      slug,
      systemCode: c.systemCode,
      name: c.name,
      fullName,
      chamber: c.chamber,
      ...(c.type ? { type: c.type } : {}),
      ...(c.website ? { website: c.website } : {}),
      isCurrent: c.isCurrent ?? true,
      congresses: [records.congress],
      subcommittees: [],
      members: [],
      hearings: [],
      reportedBills: [],
      referredBills: [],
    };
    bySlug.set(slug, entry);
    if (c.systemCode) byCode.set(c.systemCode.toLowerCase(), entry);
    registerKeys(entry);
    return entry;
  };

  // First pass: register parent committees from loaded records.committees.
  const loaded = records.committees ?? [];
  for (const c of loaded) {
    if (c.parentSystemCode) continue;
    makeEntry(c);
  }
  for (const c of loaded) {
    if (!c.parentSystemCode) continue;
    subByCode.set(c.systemCode.toLowerCase(), {
      systemCode: c.systemCode.toLowerCase(),
      parentCode: c.parentSystemCode.toLowerCase(),
      name: c.name,
      chamber: c.chamber,
    });
  }

  const resolveByName = (chamber: CommitteeChamber | undefined, rawName: string): CommitteeEntry | undefined => {
    const key = normalizeCommitteeKey(chamber, rawName);
    const exact = byNorm.get(key);
    if (exact) return exact;
    const bare = key.slice(key.indexOf(':') + 1);
    const candidates = byBareNorm.get(bare);
    if (candidates?.length === 1) return candidates[0];
    return undefined;
  };

  const ensureFromName = (chamber: CommitteeChamber, rawName: string): CommitteeEntry => {
    const existing = resolveByName(chamber, rawName);
    if (existing) return existing;
    const clean = rawName.replace(new RegExp(`^${chamber}\\s+`, 'i'), '').trim() || rawName;
    const syntheticCode = `syn-${committeeSlug(chamber, clean)}`;
    return makeEntry({ systemCode: syntheticCode, name: clean, chamber, isCurrent: true });
  };

  const activeCodes = new Set<string>();
  const subHearingCounts = new Map<string, Map<string, number>>();
  const subMemberCounts = new Map<string, Map<string, number>>();
  const subNamesByParent = new Map<string, Map<string, string>>();

  // Track subcommittees declared in records.committees.
  for (const sub of subByCode.values()) {
    const parent = byCode.get(sub.parentCode);
    if (!parent) continue;
    const map = subNamesByParent.get(parent.slug) ?? new Map<string, string>();
    map.set(sub.systemCode, sub.name);
    subNamesByParent.set(parent.slug, map);
  }

  // Link hearings to parent committees.
  const byName = new Map<string, CommitteeEntry>();
  for (const h of records.hearings) {
    for (const label of h.committees) {
      const { parent, chamber, subcommittee } = splitHearingCommittee(label);
      const entry = ensureFromName(chamber, parent);
      byName.set(label, entry);
      byName.set(parent, entry);
      activeCodes.add(entry.slug);
      if (!entry.hearings.some((existing) => existing.id === h.id)) {
        entry.hearings.push({
          id: h.id,
          congress: records.congress,
          title: h.title,
          date: h.date,
          status: h.status,
          type: h.type,
          witnessCount: h.witnesses.length,
          ...(subcommittee ? { subcommittee } : {}),
        });
      }
      if (subcommittee) {
        const subMap = subNamesByParent.get(entry.slug) ?? new Map<string, string>();
        const subKey = [...subMap.entries()].find(([, n]) => n.toLowerCase() === subcommittee.toLowerCase())?.[0] ?? `sub-${subcommittee.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
        subMap.set(subKey, subcommittee);
        subNamesByParent.set(entry.slug, subMap);
        const counts = subHearingCounts.get(entry.slug) ?? new Map<string, number>();
        counts.set(subKey, (counts.get(subKey) ?? 0) + 1);
        subHearingCounts.set(entry.slug, counts);
      }
    }
  }

  // Link committee assignments (optional table).
  const seenMembers = new Map<string, Set<string>>();
  for (const a of records.committeeAssignments ?? []) {
    const code = a.systemCode.toLowerCase();
    const parentCode = a.parentSystemCode?.toLowerCase();
    const subInfo = subByCode.get(code);
    let entry = parentCode ? byCode.get(parentCode) : byCode.get(code);
    if (!entry && subInfo) entry = byCode.get(subInfo.parentCode);
    if (!entry && !a.isSubcommittee && a.committeeName) {
      entry = ensureFromName(a.chamber, a.committeeName);
    }
    if (!entry) continue;
    activeCodes.add(entry.slug);
    if (a.isSubcommittee || parentCode) {
      const subMap = subNamesByParent.get(entry.slug) ?? new Map<string, string>();
      if (!subMap.has(code) && a.committeeName) subMap.set(code, a.committeeName);
      subNamesByParent.set(entry.slug, subMap);
      const counts = subMemberCounts.get(entry.slug) ?? new Map<string, number>();
      counts.set(code, (counts.get(code) ?? 0) + 1);
      subMemberCounts.set(entry.slug, counts);
      continue;
    }
    const members = seenMembers.get(entry.slug) ?? new Set<string>();
    if (!a.bioguideId || members.has(a.bioguideId)) continue;
    members.add(a.bioguideId);
    seenMembers.set(entry.slug, members);
    const lm = lawmakers.get(a.bioguideId);
    if (!lm) continue;
    const term = lm.terms[0];
    entry.members.push({
      id: lm.id,
      name: lm.name,
      party: a.party || term?.party || '',
      state: a.state || term?.state || '',
      ...(a.position ? { position: a.position } : {}),
      ...(a.rank !== undefined ? { rank: a.rank } : {}),
    });
  }

  // Link bills to committees (from bill.committees if loaded, plus bill actions/reports).
  const billCommittees = new Map<string, CommitteeEntry[]>();
  const addBillLink = (bill: Bill, entry: CommitteeEntry, isReported: boolean): void => {
    activeCodes.add(entry.slug);
    const list = billCommittees.get(bill.id) ?? [];
    if (!list.includes(entry)) list.push(entry);
    billCommittees.set(bill.id, list);

    const standing = standings.get(bill.id)!;
    const reports = (bill.reports ?? []).filter((r) => !r.final);
    const ref: CommitteeBillRef = {
      id: bill.id,
      congress: bill.congress,
      path: billPath(bill),
      label: billLabel(bill),
      title: bill.title,
      standing: standing.label,
      since: standing.since,
      reports,
    };
    if (isReported || reports.length > 0) {
      if (!entry.reportedBills.some((b) => b.id === bill.id)) entry.reportedBills.push(ref);
    } else if (!entry.referredBills.some((b) => b.id === bill.id)) {
      entry.referredBills.push(ref);
    }
  };

  for (const bill of records.bills) {
    const actionMatches = committeesNamedInActions(bill);
    const reportedSlugs = new Set<string>();
    for (const m of actionMatches) {
      const entry = resolveByName(m.chamber, m.name);
      if (!entry) continue;
      if (m.reported) reportedSlugs.add(entry.slug);
      addBillLink(bill, entry, m.reported);
    }
    for (const ref of bill.committees ?? []) {
      const lower = ref.toLowerCase();
      const sub = subByCode.get(lower);
      const entry = byCode.get(lower) ?? (sub ? byCode.get(sub.parentCode) : undefined) ?? resolveByName(undefined, ref);
      if (!entry) continue;
      addBillLink(bill, entry, reportedSlugs.has(entry.slug));
    }
  }

  // Keep only committees that are current OR have activity (hearings, bills, or assignments) in this Congress.
  const kept = [...bySlug.values()]
    .filter((c) => c.isCurrent || activeCodes.has(c.slug))
    .sort((a, b) => CHAMBER_ORDER[a.chamber] - CHAMBER_ORDER[b.chamber] || a.fullName.localeCompare(b.fullName));

  const keptSlugs = new Set(kept.map((c) => c.slug));
  for (const entry of kept) {
    entry.hearings.sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
    entry.reportedBills.sort((a, b) => b.since.localeCompare(a.since) || a.path.localeCompare(b.path));
    entry.referredBills.sort((a, b) => b.since.localeCompare(a.since) || a.path.localeCompare(b.path));
    entry.members.sort((a, b) => POSITION_ORDER(a.position) - POSITION_ORDER(b.position) || (a.rank ?? 999) - (b.rank ?? 999) || a.name.localeCompare(b.name));

    const subMap = subNamesByParent.get(entry.slug);
    if (subMap) {
      const hCounts = subHearingCounts.get(entry.slug);
      const mCounts = subMemberCounts.get(entry.slug);
      entry.subcommittees = [...subMap.entries()]
        .map(([code, name]) => ({
          systemCode: code,
          name,
          hearingCount: hCounts?.get(code) ?? 0,
          memberCount: mCounts?.get(code) ?? 0,
        }))
        .filter((s) => s.hearingCount > 0 || s.memberCount > 0 || entry.isCurrent)
        .sort((a, b) => a.name.localeCompare(b.name));
    }
    byName.set(entry.fullName, entry);
    byName.set(entry.name, entry);
  }

  return {
    list: kept,
    bySlug: new Map(kept.map((c) => [c.slug, c])),
    byCode: new Map([...byCode].filter(([, c]) => keptSlugs.has(c.slug))),
    byName: new Map([...byName].filter(([, c]) => keptSlugs.has(c.slug))),
    billCommittees: new Map(
      [...billCommittees]
        .map(([id, list]): [string, CommitteeEntry[]] => [id, list.filter((c) => keptSlugs.has(c.slug))])
        .filter(([, list]) => list.length > 0),
    ),
  };
}

/** Merges per-Congress committee snapshots (added oldest-to-newest) into one site-wide directory. */
export function mergeCommittees(bySlug: Map<string, CommitteeEntry>, dir: CommitteeDirectory): void {
  for (const next of dir.list) {
    const prev = bySlug.get(next.slug);
    if (!prev) {
      bySlug.set(next.slug, {
        ...next,
        congresses: [...next.congresses],
        subcommittees: next.subcommittees.map((s) => ({ ...s })),
        members: [...next.members],
        hearings: [...next.hearings],
        reportedBills: [...next.reportedBills],
        referredBills: [...next.referredBills],
      });
      continue;
    }
    const newerCongress = (next.congresses[0] ?? 0) >= (prev.congresses[0] ?? 0);
    prev.congresses = [...new Set([...prev.congresses, ...next.congresses])].sort((a, b) => b - a);
    prev.isCurrent = prev.isCurrent || next.isCurrent;
    if (newerCongress) {
      if (next.website) prev.website = next.website;
      if (next.type) prev.type = next.type;
      if (next.members.length) prev.members = [...next.members];
    } else if (!prev.members.length && next.members.length) {
      prev.members = [...next.members];
    }
    const existingHearings = new Set(prev.hearings.map((h) => h.id));
    for (const h of next.hearings) if (!existingHearings.has(h.id)) prev.hearings.push(h);
    prev.hearings.sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));

    const existingReported = new Set(prev.reportedBills.map((b) => b.id));
    for (const b of next.reportedBills) if (!existingReported.has(b.id)) prev.reportedBills.push(b);
    prev.reportedBills.sort((a, b) => b.since.localeCompare(a.since) || a.path.localeCompare(b.path));

    const existingReferred = new Set([...existingReported, ...prev.referredBills.map((b) => b.id)]);
    for (const b of next.referredBills) if (!existingReferred.has(b.id)) prev.referredBills.push(b);
    prev.referredBills.sort((a, b) => b.since.localeCompare(a.since) || a.path.localeCompare(b.path));

    const subMap = new Map(prev.subcommittees.map((s) => [s.name.toLowerCase(), { ...s }]));
    for (const s of next.subcommittees) {
      const k = s.name.toLowerCase();
      const cur = subMap.get(k);
      if (cur) {
        cur.hearingCount += s.hearingCount;
        if (newerCongress && s.memberCount) cur.memberCount = s.memberCount;
      } else {
        subMap.set(k, { ...s });
      }
    }
    prev.subcommittees = [...subMap.values()].sort((a, b) => a.name.localeCompare(b.name));
  }
}
