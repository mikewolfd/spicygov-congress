# GovData Atlas Congress

The code for <https://congress.govdataatlas.com>: every bill, recorded vote and committee meeting since
2019, opening on this Congress, in plain language, with a link to each official record.

It is a static site. A build reads the live tables and writes every page as a plain file.

| Records | Catalog |
| --- | --- |
| Bills, actions, votes, lobbying | [GovData Atlas](https://catalog.govdataatlas.com) |
| Meetings, witnesses, documents, recordings | [Congressional Tech](https://github.com/civictechdc/congressional-tech) archive |

## Work on it

Needs the Node version in `.node-version`.

```sh
npm ci
npm test                # the rules, on a few trimmed real records
npm run build           # reads about 1 GB the first time, then only what changed
npm run preview         # serves dist/ on this computer
npm run test:browser    # opens the built pages at a computer and a phone size
npm run bundle          # part of the site in one file, to pass to a reviewer
```

| Where | What |
| --- | --- |
| `src/ddk.ts` | Finds a catalog's current release and reads its tables, checking each file |
| `src/words.ts` | What official terms mean. Pages explain each where it first appears, and `how-we-know/` lists them |
| `src/zips.ts`, `src/data/zips.csv` | The House districts each ZIP code reaches, for this Congress's lines and the next's |
| `src/load.ts`, `src/lobbying.ts` | Turn the tables into the one shape in `src/model.ts` |
| `src/lawmakers.ts` | Who held which seat, how they voted and what they introduced |
| `src/facts.ts` | What the pages say about a record, such as where a bill stands |
| `src/reports.ts` | Finds the reports committees wrote about a bill in its official steps |
| `src/topics.ts` | Congress's 32 topics, what each covers, and the records that belong to each |
| `src/findings.ts` | Picks the votes that stood out, by fixed rules. Each finding rests on its own votes alone, so its page keeps its address in every later build |
| `src/research.ts` | Picks the research reports that really discuss a bill, out of all that mention one |
| `src/pages/` | The pages. `src/client.js` adds search, filters and pickers |
| `src/ask.js` | “Ask AI about this bill”: writes a message from the facts on the page, to paste into an AI app |
| `src/pages/ai.ts` | `llms.txt`, the guide for AI tools, and the CSV tables in `data/` |
| `cloudflare/` | Cloudflare Worker and shared routing/manifest contract for serving the site from content-addressed R2 storage |
| `src/publish-r2.ts`, `src/r2-s3.ts` | Zero-dependency incremental R2 publisher, atomic pointer swap, rollback, and garbage collection |
| `src/budget.ts` | Size checks for GitHub Pages (`1 GB`) or Cloudflare R2 (`10 GB` free-tier ceiling) with per-type and per-Congress breakdowns |

## Publishing

`.github/workflows/site.yml` builds and checks the site every day and after each merge. A failed
check, or a release that looks half empty, leaves the live site as it was.

The repository variable `SITE_HOST` controls staged cutover from GitHub Pages to Cloudflare R2 +
Worker (Pages caps sites at 1 GB and Cloudflare Pages/Workers Static Assets cap deployments at 20,000
files on free / 100,000 on paid; this site already exceeds 88,000 files):

- `pages` (default): publishes to GitHub Pages only when Pages is enabled.
- `both`: publishes to both R2 (after `test:browser` passes) and GitHub Pages for canary checks. A failed
  R2 step shows as an error on the run, and GitHub Pages still updates.
- `r2`: publishes to R2 only and raises the build budget from 1 GB to 10 GB (R2 free-tier storage).

For `both` or `r2`, configure repository secrets `R2_ACCOUNT_ID`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`,
and `R2_SECRET_ACCESS_KEY` (optional variable `R2_PREFIX`), deploy `cloudflare/worker.ts` with
`cloudflare/wrangler.jsonc`, and attach the `congress.govdataatlas.com` custom domain after verifying
the canary. Roll back instantaneously with `npm run publish:r2 -- --rollback <releaseId>`, or
preview garbage collection with `npm run publish:r2 -- --gc --keep 5` (add `--apply` to delete).

GitHub pauses daily runs after 60 days without a commit. The **Actions** tab has the button to turn
them back on.

## Things the records get wrong

Readers see these on `how-we-know/` (`src/pages/how.ts`). Change that page when a rule or a limit changes.

- `testified = false` does not mean that a witness didn't speak. The site never says so.
- `signed_date` is the day a bill became law, even over a veto.
- Lobbying filings name bills in free text, and bill numbers start again with each Congress.
- The House does not state the majority a vote needed. The site works out two-thirds from the question.
- A bill has one topic at most. Meetings and votes have none of their own, so a topic page finds them through its bills.
- A lawmaker's party can change mid-term, so each vote is compared with the party they had that day.
- A missed vote carries no reason. Delegates can't vote on passing bills, so an empty record is not absence.
- A meeting's "Scheduled" status is often never updated after it happens.

## Which Congresses it covers

The build starts at the 116th (`FIRST` in `src/build.ts`), the first with committee meetings on record
for both chambers, and writes one Congress at a time. A week after a new Congress starts, the site
opens on it by itself and the last one joins the earlier ones. `bills/`, `hearings/` and `votes/` show
the newest Congress, and `bills/118/` one by number. A page in `lawmakers/` covers every Congress its
lawmaker served in, so those are written last.

GitHub Pages allows 1 GB (`SITE_HOST=pages` / `both`); Cloudflare R2 mode (`SITE_HOST=r2`) sets the
default ceiling to 10 GB (overridable via `MOST_BYTES` and `WARN_BYTES`). The build prints its size
and breakdown, warns at 85%, and stops above the limit.
