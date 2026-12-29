/** The terms official records use, in plain words. The page at how-we-know/ lists them all, and src/words-client.js explains each where it first appears. */
export interface Word {
  id: string;
  word: string;
  /** What the records call it: a pattern, matched whatever the case. No groups that capture. */
  find: string;
  means: string;
}

/** Where two could match at the same spot, the first one listed wins. */
export const WORDS: readonly Word[] = [
  // Getting out of a committee
  { id: 'referred', word: 'Referred to a committee', find: 'referred (?:sequentially )?to (?:the )?(?:(?:house|senate) )?(?:sub)?committee', means: 'Sent to the committee that handles the subject. Most bills never get past this step.' },
  { id: 'period', word: 'For a period to be subsequently determined by the Speaker', find: 'for a period to be subsequently determined by the speaker(?:, in each case for consideration of such provisions as fall within the jurisdiction of the committee concerned)?', means: 'Standard wording when a bill goes to more than one committee. Each handles only its own part, and the Speaker can set a deadline.' },
  { id: 'markup', word: 'Markup', find: 'mark-?up(?: session)?', means: 'A committee meeting to debate, change and vote on bills.' },
  { id: 'ordered-reported', word: 'Ordered to be reported', find: 'ordered to be reported', means: 'The committee voted to send the bill to the full chamber. The paperwork follows, sometimes months later.' },
  { id: 'discharged', word: 'Discharged', find: '(?<!subcommittee (?:on|for) [^.]{0,150})discharged', means: 'The bill left the committee without the committee sending it on. It can then go to the full chamber.' },
  { id: 'original-measure', word: 'Original measure', find: 'original measure', means: 'A bill the committee wrote itself, instead of one a member introduced.' },
  { id: 'reported', word: 'Reported', find: '(?<!resolution h\\. ?res\\. ?\\d+ )reported (?:\\((?:amended|supplemental)[^)]*\\)|(?:by|in|to) (?:the )?(?:house|senate|committee|senator)|with(?:out)? (?:an )?amendment)', means: 'A committee finished with the bill and sent it to the full chamber, with any changes it wants.' },
  { id: 'report-number', word: 'H. Rept. or S. Rept.', find: '\\b[hs]\\. ?rept\\.', means: 'The number of a written report on the bill. Most come from the committee that handled it, and explain what the bill does.' },
  { id: 'favorably', word: 'Favorably', find: '(?<!failed to report )\\bfavorably', means: 'With the committee’s advice that the full chamber should pass it.' },
  { id: 'written-report', word: 'With or without written report', find: 'with(?:out)? written report', means: 'Whether the committee published a report on the bill when it sent it on.' },
  { id: 'forwarded', word: 'Forwarded by subcommittee', find: 'forwarded by subcommittee', means: 'A smaller panel finished with the bill and passed it up to the whole committee.' },
  { id: 'motion-to-discharge', word: 'Motion to discharge', find: 'motion to discharge|discharge petition', means: 'An attempt to take a bill away from a committee that hasn’t acted on it.' },
  // Waiting for a vote
  { id: 'union-calendar', word: 'Union Calendar', find: 'union calendar', means: 'The House’s waiting list for bills that affect taxes or spending. A bill on it is ready for the full House, but may never get a vote.' },
  { id: 'house-calendar', word: 'House Calendar', find: 'house calendar', means: 'The House’s waiting list for measures that don’t affect taxes or spending. Being on it doesn’t promise a vote.' },
  { id: 'senate-calendar', word: 'Senate Legislative Calendar', find: 'senate legislative calendar|calendar (?:of|under) general orders|placed on calendar senate', means: 'The list of bills that are ready for the full Senate. Being on it doesn’t promise a vote.' },
  { id: 'at-the-desk', word: 'Held at the desk', find: '(?<!ordered |papers:[^.]{0,150})held at the desk', means: 'The chamber has received the bill but hasn’t sent it to a committee. It can still take it up directly.' },
  { id: 'read-twice', word: 'Read twice', find: 'read twice', means: 'A formality. Every bill counts as read two times before the Senate sends it to a committee.' },
  { id: 'read-first', word: 'Read the first or second time', find: 'read the (?:first|second) time', means: 'Steps that can put a bill straight on the Senate’s calendar, without going to a committee.' },
  { id: 'rule', word: 'Rule for a bill', find: 'provisions of (?:the )?rule|rules committee resolution|\\brule h\\. ?res\\.', means: 'A resolution that sets how the House will debate a bill: for how long, and which changes may be offered. The House votes on it first.' },
  { id: 'motion-to-proceed', word: 'Motion to proceed', find: 'motion to proceed', means: 'A request that the Senate start work on a bill. It can be debated and blocked too.' },
  { id: 'cloture', word: 'Cloture', find: 'cloture', means: 'A Senate vote to end debate. On a bill it normally takes 60 of the 100 senators. On a nominee it takes more than half of those voting.' },
  { id: 'previous-question', word: 'Previous question', find: 'previous question', means: 'A House vote to stop debate and changes, and move on to the decision.' },
  { id: 'committee-of-the-whole', word: 'Committee of the Whole', find: 'committee of the whole(?: house on the state of the union)?', means: 'The full House, meeting under looser rules to debate a bill and vote on changes to it.' },
  { id: 'postponed', word: 'Postponed proceedings', find: 'postponed proceedings|further proceedings[^.]{0,80} postponed', means: 'The House put the recorded vote off until later, often to hold several votes in a row.' },
  { id: 'quorum', word: 'Quorum', find: 'quorum', means: 'The number of members who must be present, which is more than half. Members often say it is missing to get a recorded vote.' },
  { id: 'postponing-rule', word: 'Clause 8 of rule XX', find: 'clause 8(?:,| of) rule xx', means: 'The House rule that lets the Speaker put some votes off until later.' },
  { id: 'unfinished-business', word: 'Unfinished business', find: 'unfinished business', means: 'Something the House has started but not finished. It can come back to it later.' },
  { id: 'privileged-matter', word: 'Privileged matter', find: 'privileged matter', means: 'Something the House can take up ahead of its other business.' },
  { id: 'laid-before-senate', word: 'Laid before the Senate', find: 'laid before (?:the )?senate', means: 'The Senate took it up and began to consider it.' },
  { id: 'general-debate', word: 'General debate', find: 'general debate', means: 'The debate on the bill as a whole, before any changes to it are considered.' },
  // Changing the text
  { id: 'preamble', word: 'Preamble', find: '\\bpreamble', means: 'The opening “whereas” lines of a resolution, which give its reasons.' },
  { id: 'substitute', word: 'Amendment in the nature of a substitute', find: '(?:amendment )?in the nature of a substitute', means: 'A change that replaces the bill’s whole text with a new one.' },
  { id: 'amendment-number', word: 'H.Amdt. or S.Amdt.', find: '\\b[hs]\\. ?amdt\\.', means: 'The number of a proposed change to a bill.' },
  { id: 'recommit', word: 'Motion to recommit', find: 'motion to recommit|moved to recommit', means: 'An attempt to send a bill back to committee. In the House, its opponents usually get one last try just before the final vote.' },
  // How a vote was taken
  { id: 'reconsider', word: 'Motion to reconsider laid on the table', find: 'motion to reconsider (?:is |was )?laid (?:on|upon) the table(?!\\.? objection (?:was )?heard)', means: 'A formality that makes a result final, so the same vote can’t be called again.' },
  { id: 'table', word: 'Motion to table', find: 'motion to (?:lay on the )?table', means: 'A vote to drop something without debating it further. If it passes, that usually ends the matter.' },
  { id: 'suspend-the-rules', word: 'Suspend the rules', find: 'suspen(?:d|sion of) the rules', means: 'A faster way to pass a bill in the House. Debate is limited to 40 minutes, no changes can be offered from the floor, and it needs two-thirds.' },
  { id: 'unanimous-consent', word: 'Unanimous consent, or without objection', find: '(?<!asked (?:for )?)unanimous consent|without objection', means: 'Nobody present objected, so it was agreed to without a vote. There is no record of who supported it.' },
  { id: 'voice-vote', word: 'Voice vote', find: 'voice vote', means: 'Members called out yes or no together. There is no record of how each one voted.' },
  { id: 'yeas-and-nays', word: 'Yeas and nays', find: 'yeas and nays|yea-nay vote|by recorded vote', means: 'A vote that records how each member voted. The number in favor comes first.' },
  { id: 'en-bloc', word: 'En bloc', find: 'en bloc', means: 'As a group. One decision covers every nominee or change on the list.' },
  { id: 'two-thirds', word: '2/3 required', find: '2/3 required', means: 'It needed two-thirds of the members voting, not just more than half.' },
  { id: 'roll-number', word: 'Roll no. or Record Vote Number', find: 'roll no\\.|record vote number', means: 'The number of the recorded vote. Each chamber starts again from 1 every year.' },
  // Between the chambers, and after
  { id: 'engrossed', word: 'Engrossed', find: 'engrossed', means: 'The official copy of the text as one chamber passed it.' },
  { id: 'message', word: 'Message on Senate action', find: 'message on (?:house|senate) action', means: 'One chamber formally told the other what it did.' },
  { id: 'resolving-differences', word: 'Resolving differences', find: 'resolving differences', means: 'The two chambers passed different versions, and are working toward one text.' },
  { id: 'conference-report', word: 'Conference report', find: 'conference report', means: 'One final text that members of both chambers worked out. Each chamber accepts or rejects it as a whole.' },
  { id: 'concur', word: 'Concur', find: 'concur(?:red|s|ring)?\\b', means: 'To accept the other chamber’s changes.' },
  { id: 'cleared', word: 'Cleared for White House', find: 'cleared for (?:the )?white house', means: 'Both chambers agreed to the same text, so it can go to the president.' },
  { id: 'enrolled', word: 'Enrolled', find: 'enrolled', means: 'The final text that both chambers agreed to, as sent to the president.' },
  { id: 'presented', word: 'Presented to the president', find: 'presented to (?:the )?president', means: 'The president now has 10 days, not counting Sundays, to sign or veto it. With no action, it becomes law if Congress is still in session.' },
  { id: 'public-law', word: 'Public Law number', find: 'became public law', means: 'The number a bill gets once it is law. The first part is the Congress, and the second is its place in line: 119-1 was the first law of the 119th.' },
  // Kinds of measure
  { id: 'joint-resolution', word: 'Joint resolution', find: 'joint resolution', means: 'Works like a bill and can become law. It is also how Congress proposes changes to the Constitution, which go to the states and not the president.' },
  { id: 'concurrent-resolution', word: 'Concurrent resolution', find: 'concurrent resolution', means: 'States a view or sets rules for both chambers. It doesn’t go to the president and isn’t a law.' },
  // Where it is printed
  { id: 'congressional-record', word: 'CR', find: '\\bcr [hse]\\d+', means: 'A page of the Congressional Record, Congress’s daily account. In the news, CR usually means a continuing resolution, a stopgap funding bill.' },
  { id: 'introductory-remarks', word: 'Sponsor introductory remarks', find: 'sponsor introductory remarks', means: 'What the sponsor said about the bill when introducing it, printed in the Congressional Record.' },
  { id: 'senate-hearing-number', word: 'S.Hrg.', find: '\\bs\\. ?hrg\\.', means: 'The number of the printed record of a Senate hearing.' },
  // Hearings and lobbying
  { id: 'disclosure-form', word: 'Disclosure form', find: 'disclosure form', means: 'Where House witnesses list federal grants, contracts and foreign payments tied to their topic. Congress calls it “Truth in Testimony”.' },
  { id: 'lobbying-filing', word: 'Lobbying filing', find: 'lobbying filing', means: 'A report that lobbyists must file every three months. It names the client, the issues and often the bills, but rarely which side they took.' },
];

export const PATTERN = WORDS.map((w) => `(${w.find})`).join('|');

/** The words a text uses, in the order they appear. */
export const wordsIn = (text: string): string[] =>
  [...new Set([...text.matchAll(new RegExp(PATTERN, 'gi'))].map((m) => WORDS[m.slice(1).findIndex((group) => group !== undefined)]!.id))];
