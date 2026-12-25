/** Congress's own 32 policy areas. Its research service gives each bill one of them. */
import { billLabel, canBeLaw, type Standing } from './facts.ts';
import type { Bill, Hearing, Vote } from './model.ts';
import type { View } from './view.ts';

export interface Topic {
  name: string;
  slug: string;
  /** What the area covers, in this site's words. */
  covers: string;
  /** Subjects a reader may expect here, and the area Congress files them under. */
  elsewhere: [subject: string, name: string][];
}

const TRADE = 'Foreign Trade and International Finance';
const CRIME = 'Crime and Law Enforcement';
const MONEY = 'Finance and Financial Sector';
const BUDGET = 'Economics and Public Finance';
const LANDS = 'Public Lands and Natural Resources';
const RIGHTS = 'Civil Rights and Liberties, Minority Issues';
const AFFAIRS = 'International Affairs';
const AGENCIES = 'Government Operations and Politics';

const AREAS: [name: string, covers: string, ...elsewhere: [string, string][]][] = [
  ['Agriculture and Food', 'Farming, crop and livestock prices, food safety and food aid.', ['Trade in farm goods', TRADE]],
  ['Animals', 'Animal welfare, wildlife and veterinary care.', ['Endangered species', 'Environmental Protection'], ['Wildlife refuges', LANDS]],
  ['Armed Forces and National Security', 'The military, its bases and weapons, intelligence and veterans.', ['Arms sales and alliances', AFFAIRS]],
  ['Arts, Culture, Religion', 'The arts, libraries, museums, film and religion.', ['Religious freedom', RIGHTS], ['Copyright', 'Commerce']],
  [RIGHTS, 'Discrimination, free speech, privacy, due process and abortion rights.', ['Abortion procedures', 'Health']],
  ['Commerce', 'Businesses large and small, consumer protection, competition and patents.', ['Imports and exports', TRADE]],
  ['Congress', 'Members, committees, rules and the Capitol itself.'],
  [CRIME, 'Crimes, policing, prosecution, sentencing and prisons.', ['Terrorism', 'Emergency Management'], ['Terrorism abroad', AFFAIRS]],
  [BUDGET, 'The federal budget, yearly spending bills, the national debt and inflation.', ['Taxes', 'Taxation']],
  ['Education', 'Schools, colleges, teachers, tuition and student aid.'],
  ['Emergency Management', 'Disasters, fires, emergency planning and homeland security.'],
  ['Energy', 'Oil, gas, coal, nuclear and renewable power, energy prices and the electric grid.', ['Climate change', 'Environmental Protection']],
  ['Environmental Protection', 'Pollution, climate change, waste and recycling.', ['Energy saving', 'Energy']],
  ['Families', 'Child welfare, marriage, domestic violence and child abuse.', ['Public assistance and aging', 'Social Welfare']],
  [MONEY, 'Banks, credit, mortgages, insurance, investing and currency.', ['Financial crimes', CRIME], ['International banking', TRADE]],
  [TRADE, 'Tariffs, trade deals, customs and foreign investment.', ['Border enforcement', 'Immigration']],
  [AGENCIES, 'How federal agencies run, elections, government workers, ethics and the mail.', ['Agency budgets', BUDGET]],
  ['Health', 'Medicare, Medicaid, health insurance, drugs, hospitals and disease.', ['Illegal drugs', CRIME]],
  ['Housing and Community Development', 'Home ownership, affordable and fair housing, homelessness and city planning.', ['Mortgages', MONEY]],
  ['Immigration', 'Visas, citizenship, asylum, border enforcement and foreign workers.', ['Human smuggling and trafficking', CRIME]],
  [AFFAIRS, 'Diplomacy, foreign aid, human rights, arms control and alliances.', ['Trade deals and tariffs', TRADE]],
  ['Labor and Employment', 'Wages, unions, workplace safety, hiring and unemployment pay.', ['Government workers', AGENCIES]],
  ['Law', 'Lawsuits, the courts, the Constitution and settling disputes.', ['Criminal trials', CRIME]],
  ['Native Americans', 'Tribes, Alaska Natives and Native Hawaiians, with their lands and claims.'],
  [LANDS, 'National parks, public land, fishing, oceans and mining.', ['Energy production', 'Energy']],
  ['Science, Technology, Communications', 'Space, research, the internet, phones and the news media.', ['Science education', 'Education']],
  ['Social Sciences and History', 'History and the study of society.'],
  ['Social Welfare', 'Social Security, public assistance, volunteering and charities.', ['Medicare and Medicaid', 'Health']],
  ['Sports and Recreation', 'Amateur and professional sports, and outdoor recreation.', ['Parks', LANDS]],
  ['Taxation', 'Income, business, property and payroll taxes, and how they are collected.', ['State and local budgets', BUDGET]],
  ['Transportation and Public Works', 'Roads, rail, aviation, shipping, the Coast Guard and travel.', ['Canals and river projects', 'Water Resources Development']],
  ['Water Resources Development', 'Water supply, dams, floods, storm protection and wetlands.', ['Water quality', 'Environmental Protection']],
];

export const slugOf = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export const TOPICS: readonly Topic[] = AREAS.map(([name, covers, ...elsewhere]) => ({ name, slug: slugOf(name), covers, elsewhere }));
const BY_NAME = new Map(TOPICS.map((t) => [t.name, t]));
/** Nothing for a label outside the 32, so a page never links to a topic that isn’t there. */
export const topicNamed = (name?: string): Topic | undefined => BY_NAME.get(name ?? '');

/** A meeting with a topic's bills on its agenda. A long agenda can hold bills on many topics. */
export interface TopicMeeting { hearing: Hearing; own: number; all: number; }

export interface TopicFacts {
  topic: Topic;
  bills: Bill[];
  /** Bills and joint resolutions, the only kinds that can become law. */
  passedHouse: number;
  passedSenate: number;
  laws: number;
  /** Newest step first, only bills that a full chamber or the president acted on. */
  moved: Bill[];
  meetings: TopicMeeting[];
  votes: Vote[];
  /** The bills that the most groups reported lobbying on. */
  lobbied: Bill[];
}

const MOVED = new Set<Standing['group']>(['law', 'president', 'both', 'one', 'stopped']);

export function topicFacts(view: View, topic: Topic, own: readonly Bill[]): TopicFacts {
  const bills = [...own];
  const standing = (b: Bill): Standing => view.standings.get(b.id)!;
  // A committee can vote a bill down, but then no full chamber ever acted on it.
  const didMove = (b: Bill): boolean => MOVED.has(standing(b).group) && standing(b).steps[0]!.state !== 'stopped';
  const newest = (a: Bill, b: Bill): number => standing(b).since.localeCompare(standing(a).since) || a.id.localeCompare(b.id);
  const lawful = bills.filter((b) => canBeLaw(b.id));
  const passed = (chamber: string): number => lawful.filter((b) => standing(b).steps.some((s) => s.name === chamber && s.state === 'done')).length;
  const ids = new Set(bills.map((b) => b.id));
  const hearings = new Map(bills.flatMap((b) => view.hearingsOf.get(b.id) ?? []).map((h) => [h.id, h]));
  return {
    topic, bills, passedHouse: passed('House'), passedSenate: passed('Senate'),
    laws: lawful.filter((b) => standing(b).group === 'law').length,
    moved: lawful.filter(didMove).sort(newest),
    meetings: [...hearings.values()].filter((h) => h.date <= view.records.asOf)
      .map((hearing) => ({ hearing, own: hearing.billIds.filter((id) => ids.has(id)).length, all: hearing.billIds.length }))
      .sort((a, b) => b.hearing.date.localeCompare(a.hearing.date) || a.hearing.id.localeCompare(b.hearing.id)),
    votes: bills.flatMap((b) => view.votesOf.get(b.id) ?? []).sort((a, b) => b.date.localeCompare(a.date) || a.chamber.localeCompare(b.chamber) || b.number - a.number),
    lobbied: bills.filter((b) => b.lobbying.groups > 0).sort((a, b) => b.lobbying.groups - a.lobbying.groups || billLabel(a).localeCompare(billLabel(b))),
  };
}

/** Every topic, with or without bills, so each has a page from the first day of a Congress. */
export function allTopics(view: View): TopicFacts[] {
  const own = new Map<string, Bill[]>(TOPICS.map((t) => [t.name, []]));
  for (const bill of view.records.bills) own.get(bill.policyArea ?? '')?.push(bill);
  return TOPICS.map((t) => topicFacts(view, t, own.get(t.name)!));
}
