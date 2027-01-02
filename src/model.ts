/** The records the pages are written from, in one shape whichever catalog they came from. */
export type Chamber = 'House' | 'Senate';
export type CommitteeChamber = 'Senate' | 'House' | 'Joint';

export interface Committee {
  systemCode: string;
  name: string;
  chamber: CommitteeChamber;
  parentSystemCode?: string;
  type?: string;
  website?: string;
  isCurrent?: boolean;
}

export interface CommitteeAssignment {
  systemCode: string;
  parentSystemCode?: string;
  committeeName: string;
  chamber: CommitteeChamber;
  bioguideId: string;
  party?: string;
  state?: string;
  position?: string;
  rank?: number;
  isSubcommittee?: boolean;
}

export interface Member { id: string; name: string; party: string; state: string; }

export interface Action { date: string; text: string; }

export interface TextVersion { code: string; name: string; date: string; url?: string; }

export interface Report { title: string; date: string; url: string; }

export interface Summary { text: string; date: string; version: string; }

export interface Lobbying { client: string; filings: number; latest: string; text: string; url?: string; }

/** `same` was listed as identical, `within` is a law that holds this bill's text, and `holds` is a bill whose text this law holds. */
export type Tie = 'same' | 'within' | 'holds' | 'other';

export interface CommitteeReport {
  name: string;
  date: string;
  /** Omitted when a recent report's PDF isn't online yet. */
  url?: string;
  /** Set when both chambers' negotiators wrote it, about the version they agreed on. */
  final: boolean;
}

export interface Bill {
  id: string;
  congress: number;
  type: string;
  number: number;
  title: string;
  /** Set when `title` is the short name instead. */
  officialTitle?: string;
  /** Set when the other chamber put different text under this number. */
  replaced?: boolean;
  /** What the version each chamber passed was called, when that isn't today's title. */
  nameIn?: Partial<Record<Chamber, string>>;
  /** An older name that people may know it by, and when it had it. */
  earlierName?: { name: string; when: string };
  /** Every title the bill has had, to check that a filing means this bill. */
  otherTitles: string[];
  /** The short names for the whole bill, which people search for. */
  shortTitles?: string[];
  introduced: string;
  sponsor?: Member;
  policyArea?: string;
  summary?: Summary;
  actions: Action[];
  /** Set for a public law. Until the law's own text is out, `published` is false and `url` opens the final bill. */
  law?: { number: string; published: boolean; url?: string };
  /** Committee and conference reports found in the bill's official steps, oldest first. */
  reports?: CommitteeReport[];
  /** Committee system codes or names linked to this bill. */
  committees?: string[];
  cosponsors: Member[];
  versions: TextVersion[];
  /** Reports by Congress's research service that discuss the bill, the newest first. */
  research?: Report[];
  /** Every group is counted, and the ones with the most filings are listed. */
  lobbying: { groups: number; list: Lobbying[] };
  costEstimates: { title: string; date: string; url?: string }[];
  /** Bills that the official record ties to this one. */
  related?: { id: string; tie: Tie }[];
}

export interface Vote {
  id: string;
  chamber: Chamber;
  number: number;
  date: string;
  question: string;
  subject: string;
  result: string;
  yes: number;
  no: number;
  /** The share the chamber's rules asked for, as the record states it, such as "2/3". */
  required: string;
  billId?: string;
  url?: string;
}

/** How one member voted. "Absent" covers anyone who voted neither yes nor no. */
export interface Ballot { member: Member; cast: 'yes' | 'no' | 'absent'; }

export interface Witness {
  key: string;
  name: string;
  /** The id of the lawmaker this is, when a member of Congress spoke. */
  lawmaker?: string;
  position?: string;
  organization?: string;
  documents: { kind: string; url: string }[];
}

export interface HearingDocument { title: string; kind: string; url: string; }

export interface Hearing {
  id: string;
  title: string;
  date: string;
  chamber?: string;
  type: string;
  status: string;
  start?: string;
  place?: string;
  committees: string[];
  billIds: string[];
  witnesses: Witness[];
  documents: HearingDocument[];
  recordings: { url: string; name: string }[];
  /** What the archive says about each part: present, partial, unknown and so on. */
  coverage: Record<string, string>;
}

export interface Term { chamber: Chamber; state: string; /** Nothing for a senator, and 0 for a state's only seat. */ district?: number; party: string; start: string; end: string; /** Which ends come from the first or last recorded vote, where the member list is behind or missing. */ fromVotes?: 'start' | 'end'; }

/** Someone who held a seat in this Congress, with every term they have served, newest first. */
export interface Lawmaker { id: string; name: string; lastName: string; nickname?: string; terms: Term[]; }

/**
 * One letter for each vote of a chamber, in the order of `votesIn`: Y yes, N no, G guilty, Q not guilty, P present, M missed,
 * O anything else, and a space when they had no part in it. A small letter went against most of their party that day.
 */
export type Ballots = Partial<Record<Chamber, string>>;
/** How each party voted on one measure, the larger party first. */
export type PartyVotes = { party: string; yes: number; no: number }[];
export interface VotingRecord { ballots: Ballots; /** As the votes state it, the earliest first. */ parties: string[]; }

export interface Records {
  congress: number;
  /** Set once this Congress is over: nothing in it can move any further. */
  ended: boolean;
  /** The newest date found in the records themselves. */
  asOf: string;
  releases: { catalog: string; id: string }[];
  bills: Bill[];
  votes: Vote[];
  hearings: Hearing[];
  lawmakers: Lawmaker[];
  /** By the lawmaker's id. */
  voting: ReadonlyMap<string, VotingRecord>;
  /** How each member voted, for the votes that stood out, by vote id. */
  ballots: ReadonlyMap<string, Ballot[]>;
  /** Party totals for votes on passing a bill, by vote id. */
  splits?: ReadonlyMap<string, PartyVotes>;
  /** Committee directory rows when loaded from the archive/catalog. */
  committees?: Committee[];
  /** Member committee assignments for this Congress when loaded. */
  committeeAssignments?: CommitteeAssignment[];
}
