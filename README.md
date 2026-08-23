# Libra

**Every topic, from school desk to research desk.**

Type one concept and get a *climb*, not a search results page: a school-level
explainer, then an undergraduate chapter, then university course material, then
a survey paper, then the primary source the field is built on. Every rung shows
the licence, and every value links back to the page it was scraped from.

Built for the [Into the Scrape-Verse](https://www.wemakedevs.org/hackathons/scrape-verse)
hackathon on Bright Data Scraper Studio.

## [Try it - Libra](https://libra-sand-two.vercel.app) · [Demo video](https://youtu.be/xNRwmxuTjT4)

![Libra's home page: one search box, and the five-rung climb it returns](assets/home.png)

---

| What the judging asks for | Where it is |
| --- | --- |
| A working create-and-run flow, Collector ID as proof | Eight IDs in [`sources.yaml`](sources.yaml), served at `/api/sources`, shown in the Sources tab. Creation logs in [`artifacts/`](artifacts/) |
| A self-healing demonstration | Reliability tab - four heals, recomputed live from the runs that caused them. Two promoted, two `inconclusive`, and two more refused outright - every verdict the gate can reach, on real evidence |
| The Collector ID wired into something downstream | Collector ID, contract, oracle, fixture, HTTP API, reliability dashboard and the ladder itself |
| Reproducible setup, and the generated code explained | [Below](#run-it-in-thirty-seconds-with-no-account), and [What the agents wrote](#what-the-agents-wrote-and-how-it-was-checked) |
| A demo | [Three-minute walkthrough](https://youtu.be/xNRwmxuTjT4) - the ladder, the failure no null check sees, and a repair the gate refused |

---

## Run it in thirty seconds, with no account

```bash
npm install
npm run dev
```

Open <http://localhost:5173>.

**No Bright Data credentials are required and no sign-up exists anywhere in the
product.** Libra boots from real collector output committed under `fixtures/`,
so you are looking at genuine scraped data, checked by the same oracle that
gates a real collector run. Add a token later if you want to drive the
collectors yourself.

| Command | What it does |
| --- | --- |
| `npm run dev` | API on :8787 and web client on :5173 |
| `npm test` | 90 unit tests, no network |
| `npm run check` | Source-eligibility gate, typecheck, tests |
| `npm run lint:sources` | Fails the build if any source breaks the hackathon rules |
| `npm run collect -- --source arxiv --topic "fourier transform"` | Run a collector and check its output |
| `npm run heal -- --source arxiv` | The evidence-gated heal loop |
| `npm run check:query -- --source openstax` | Ask a collector two unrelated questions and see whether it notices |
| `npm run testbed` | Run the oracle against the break-on-demand fixture below |

---

## The problem this is actually about

Every submission in a scraping hackathon can tell you when a scraper *breaks*.
A field comes back `null`, an alert fires, someone fixes it.

The failures that destroy data pipelines are the ones that **don't** come back
null. The scraper still returns a beautifully shaped row, every field populated,
row count normal and the values are wrong. Nothing alerts, because by every
conventional measure the run is healthy.

Libra was built around catching that, and the sources proved the point on the
very first run. These are all real, none staged:

| Source | What it returned | Why nothing would have caught it |
| --- | --- | --- |
| **arXiv** | `license` = `"view license"` on **50 of 50** rows | 100% fill rate. That string is the anchor text of the licence *link*. |
| **arXiv** | `https://arxiv.org/abs/arXiv:2608.16361` | A valid URL, on the right host, and a 404 on every row. |
| **MIT OCW** | `license` = `"Creative Commons License"` on **20 of 20** | Populated, plausible, and names no clauses or version useless for deciding reuse. |
| **OpenStax** | 33 rows containing only a URL | A client-rendered React app; the collector found the cards and read nothing inside them. |
| **Open Library** | the same 245 records for every topic | Every field populated and varied, every URL on the right host. Only asking twice and comparing shows it. |
| **Openshelf** | a heal that cleared two of three checks | The proposed template returned empty rows, which pass "not page furniture" and "long enough" vacuously. Caught as a regression, not by a check. |
| **PLOS** | `licence` parsed as `CC-BY-2` | Read from the `2` of "© 2012" in the licence sentence. Not the wrong version a version that does not exist. |

Three of those four have a 100% fill rate. A null check sees nothing wrong with
any of them.

### Why licence is the field that matters

Libra tells a student or a teacher whether they may legally reuse something. So
the dangerous failure is not a missing licence, it is a **confidently wrong**
one. A site-wide notice from the page footer gets captured as if it were the
resource's own licence, every row looks healthy, and Libra tells a teacher they
may redistribute something they may not.

That is the failure this project is built to prevent, which is why licence
handling refuses to guess:

- An unmappable licence string resolves to `unknown` with no reuse claim, never
  to a permissive guess.
- A licence read from a site-wide statement rather than the resource itself is
  marked **"check first"** and never earns a reuse badge, even when the licence
  is permissive. Wikibooks is genuinely all CC BY-SA, and it still does not get
  the badge, because that value was never shown to apply to the individual page.
- `nonexclusive-distrib` - arXiv's own licence grants *arXiv* distribution
  rights and the reader none, so it makes no reuse claim.

---

## How it works

```
sources.yaml ──► Scraper Studio collector ──► canonical field names
                                                     │
                                                     ▼
                                        contracts/<source>.yaml
                                                     │
                                                the oracle
                                                     │
                                    pass ────────────┴──────────── fail
                                     │                              │
                                     ▼                              ▼
                              fixtures/ + ladder            heal prompt built
                                                            from the evidence
                                                                    │
                                                                    ▼
                                                       heal → approval gate
                                                                    │
                                                       verify the PREVIEW
                                                                    │
                                                    promote ────────┴──── reject
```

### The oracle

Eight checks in `packages/core/src/oracle/`, run against every collector's
output. The interesting ones are not the null checks:

- **`template_constant`** - one value dominates a column, so it is page
  furniture rather than extracted data. This is what caught `"view license"`
  ×50 and `"Creative Commons License"` ×20.
- **`pattern_mismatch`** - the value is well formed and still wrong. This is
  what caught `arxiv.org/abs/arXiv:2608.16361`: valid URL, correct host, 404.
- **`extraction_collapse`** - rows came back and *every* contracted field is
  empty in all of them. Reported as one systemic failure rather than one
  finding per column, because that changes the repair: four findings each
  saying "find this field again" send the healer hunting four selectors, while
  one saying "you are matching containers and reading nothing out of them"
  points at the actual defect. This is what OpenStax does.
- **`boilerplate_value`** - `Loading…`, `404`, a cookie banner captured as
  content.
- **`foreign_host`** - a listing that started yielding advertiser links.
- Plus row-count, schema/bounds, fill-rate and drift-against-last-healthy-run.

Contracts declare tolerances, and both directions matter. `maxUniformity: 1.0`
opts a field out where uniformity is *correct* every Project Gutenberg work
really is public domain. `maxViolationRate` keeps five odd rows in three hundred
from failing a healthy run, because a needless heal costs real money and fifteen
minutes.

### The heal loop

`scripts/heal-loop.ts`. The design rests on one refusal: **it never passes
`--auto-approve`.**

1. Run production, check against the contract.
2. On failure, build a heal prompt **from the findings** field names, measured
   rates and up to three real offending values, inside the CLI's 1000-character
   budget, errors first and worst-affected first. Never "the scraper is broken".
3. `bdata scraper heal` stops at the approval gate.
4. Check the **proposed template's own preview** against the same contract.
5. Approve and save only if the previously-failing checks clear. Otherwise
   reject, and production is untouched.

Step 4 is the one usually missing. A heal that "succeeded" has demonstrated that
the AI produced a diff, not that the diff is correct.

**This ran for real.** Full transcript in
[`artifacts/heal-loop-arxiv.log`](artifacts/heal-loop-arxiv.log):

```
production: FAIL licence identical in 50/50, url off-pattern in 50/50
  ↓ heal prompt, 716/1000 chars, written from the evidence
  ↓ heal → awaiting_approval
  ↓ preview: [FIXED] template_constant  [FIXED] pattern_mismatch
Decision: APPROVE and save to production → Bright Data reports: done
```

Re-running the collector afterwards: URLs clean, and `licence` now spreads
across `by/4.0` ×18, `nonexclusive-distrib/1.0` ×23, `by-nc-sa/4.0` ×3,
`by-nc-nd/4.0` ×3. The oracle passes it with **no findings**.

---

## Three things we learned the hard way

All three cost real time, and all three are worth reporting upstream.

**1. `--version dev` is silently swallowed.** The CLI registers a program-level
`-v, --version`, and in the space-separated form it wins over the `scraper run`
subcommand's identically-named option: the process prints `0.3.5`, exits 0, and
runs nothing. `--version=dev` binds correctly. Verified against
`@brightdata/cli` 0.3.5, and documented at the call site in
`packages/brightdata/src/cli.ts`.

**2. A healed template cannot be run before it is approved.** Our first design
verified fixes by running `--version=dev` before the approval gate. That returns
the *current production* output, because a heal is written to draft only once
accepted. The loop compared a good fix against unfixed output, saw the original
failures unchanged, and rejected it. The preview returned with the approval gate
is the only pre-decision evidence there is, so that is what the loop now judges.

**3. One refactor job per collector, and an abandoned heal blocks the next
one.** A heal sitting at the approval gate keeps holding the collector's
refactor slot, and a later heal gets `409 Another refactor job is still in
progress` rather than being queued. `bdata scraper approve <id> --reject`
releases it. Encoded as `BrightDataConflictError`, whose message says exactly
that.

This one also exposed a bug of our own worth admitting: the first version of
`classifyCliFailure` matched a bare `401` anywhere in stderr and reported "not
authenticated" for what was actually a 409, then discarded the original text,
so the real cause was unrecoverable. Every branch now keeps the raw stderr.
Classification is a guess about cause; throwing away the evidence turns a wrong
guess into a dead end.

---

## Rules compliance

Every source is declared in [`sources.yaml`](sources.yaml) with a complete
eligibility record, and **`npm run lint:sources` fails the build** if any source
lacks one. The rules are enforced by CI rather than remembered.

- **Public data only.** Catalogue metadata and links. Libra never stores the
  works themselves.
- **No government sites.** Checked on the *operator*, not the domain suffix,
  because `.org` tells you nothing. Public and state-run universities are
  treated as government-adjacent and excluded on purpose LibreTexts, the Open
  Textbook Library and CORE are all openly licensed and all left out for this
  reason. NCERT, SWAYAM, NPTEL and PubMed are excluded outright.
- **No login walls, no paywalls, no personal data.** Author names on published
  scholarship are bibliographic credit, not personal data.
- Sources kept: Wikibooks, OpenStax (Rice), Project Gutenberg, MIT
  OpenCourseWare, arXiv (Cornell), PLOS, Open Library — every operator an
  independent non-profit or a private university.
- **OER Commons is excluded for a reason none of the others share.** It passes
  every rule above, and its search page returns 403 to anything automated. The
  material is public to a reader and the operator has said no to a machine, so
  it was dropped rather than worked around.

The exclusions are served at `/api/sources` and shown in the UI, because "we
only use eligible sources" is a claim and a list of what was rejected is
evidence.

## What the agents wrote, and how it was checked

Two different agents generated code in this project, and only one of them is
usually disclosed.

**Scraper Studio's agent wrote the extraction templates.** Eight collectors, each
built from a prompt rather than hand-written selectors, and three of them
rewritten again by the heal tool. That code is generated, unreviewable from
outside, and changes underneath you when a heal runs.

Libra is, in the end, a set of load-bearing assumptions about that fact:

- Its output is checked against a declared contract on every run, because a
  generated extractor can be confidently wrong in ways no type check sees
  `view license` on 50 of 50 rows being the example that started all of this.
- A heal is never trusted because it completed. The proposed template's own
  preview is run back through the same contract, and only a preview that clears
  the previously-failing checks gets promoted. Bright Data's own documented
  workflow offers `--auto-approve` for this step. This repository never passes
  it.
- What one collector returns is compared against what it returns for a
  different question, because a generated template can pass every per-row check
  and still ignore the query entirely. OpenStax does exactly that.

**Claude Code wrote most of the application code**, as the rules permit and
require to be disclosed: the workspace scaffolding, the Express routes, the
React client, and the first draft of most modules in `packages/core`.

What was not delegated: the architecture, which checks the oracle performs and
why, every contract tolerance, and every judgement about licence semantics 
`nonexclusive-distrib` granting the reader nothing, a site-wide licence never
earning a reuse badge. Those are the decisions that make the project either
honest or worthless, and they are not the kind of thing to accept a suggestion
on.

How the generated code was kept honest:

- **All 90 tests were written to fail first**, against real collector output
  rather than invented fixtures. A test that has never failed has demonstrated
  nothing.
- **The generated code was wrong in ways worth recording.** The first
  `classifyCliFailure` matched a bare `401` anywhere in stderr and reported
  "not authenticated" for what was really a 409, then discarded the original
  text, so the true cause was unrecoverable. Every branch now keeps the raw
  stderr. Likewise, the first heal loop verified fixes by running `--version=dev`
  before approval, which silently returns *production* output; it rejected a
  correct fix, and the loop was rebuilt around the preview instead.
- **The two CLI findings above were not generated.** They came from debugging
  real failures against `@brightdata/cli` 0.3.5, and both are documented at the
  call site in `packages/brightdata/src/cli.ts`.

## Data ethics

Libra stores metadata and links, never content. It collects only openly licensed
or public-domain material, refuses to make a reuse claim it cannot support, and
respects that a licence stated for a site is not a licence stated for a page.

---

## Layout

```
packages/core/        domain model, contracts, oracle, ladder pure, 90 tests
packages/brightdata/  typed Scraper Studio client: CLI wrapper + /dca REST
apps/api/             HTTP API. No auth, by design
apps/web/             React client: the ladder, the reliability console
contracts/            one extraction contract per source
fixtures/             real collector output, what makes the no-credentials boot work
samples/              example structured output
scripts/              collect, heal, source-eligibility gate
artifacts/            run logs and heal journals from the real runs above
```

## Collectors

Seven collectors over real sources, every one built in Scraper Studio. Three
needed healing; all three heals were verified against the preview and promoted.
An eighth, `c_mt4n3xip2odel1hwl4`, reads the controlled fixture described at the
end of this file and is listed separately because it is not part of the corpus.

| Source | Collector ID | State |
| --- | --- | --- |
| arXiv | `c_mt3dzcrp2i2guowbyl` | **healed and promoted.** Oracle passes, and it answers the query it is given |
| MIT OpenCourseWare | `c_mt3dz8zmbpycb37k9` | **healed and promoted.** Licence now names its clauses; summary fill went 20% to 100% |
| OpenStax | `c_mt3dz4rr179tawowyz` | Healed; the fix was **not promoted** - a one-row preview cannot prove a fill rate recovered. Still returns its whole catalogue whatever you ask for |
| Wikibooks | `c_mt3dzggmdeu29ijkh` | Passes. Never needed healing |
| Project Gutenberg | `c_mt3h8jokbpg3nuyi8` | Passes. Classical subjects only, by the nature of the corpus |
| PLOS | `c_mt5omm0a2naz7uek9t` | Passes, and answers its query. The **only** source stating a licence a reader may act on, per article |
| Open Library | `c_mt5null62diow4hqsj` | Passes every row-level check and **ignores its query**. A heal was attempted and did not fix it |

OpenStax is the one worth reading twice. Every field is populated, the oracle
passes it, and it is still wrong, the query never reaches the results. No
per-row check can see that, because every row is individually fine. It takes
`npm run check:query`, which asks one collector two unrelated questions and
compares the answers.

Going live:

```bash
npx -p @brightdata/cli bdata login --device
cp .env.example .env      # set BRIGHTDATA_API_KEY
npm run collect -- --source arxiv --topic "quantum entanglement"
```

Scraper generation takes 5–25 minutes and Bright Data caps concurrent AI jobs at
three; the CLI backs off and retries on the 429.

---

## A break you can trigger on demand

The five failures above are the real evidence: they happened on third-party
sites, unstaged, and nobody could arrange them again to order. That is also
their limitation that you cannot watch one happen.

So there is an eighth site, [Openshelf](https://openshelf-l5da.onrender.com),
written for this and saying so in its own first paragraph. Plain HTML, fifteen
openly licensed books, and its own collector — `c_mt4n3xip2odel1hwl4`,
Discovery-only, so a run reads the whole page for one credit. Three URLs,
differing only in their licence markup:

| URL | What changed | Verdict |
| --- | --- | --- |
| `/` | nothing | **pass** - 15/15 filled, 5 distinct licences |
| `/broken/` | `.book-licence` renamed to `.licence-tag` | **fail** - `low_fill_rate`, 0/15 |
| `/constant/` | every card shows the site footer notice | **fail** - `template_constant`, 15/15 filled, 1 distinct |

`/broken/` styles the renamed class identically, so the break is invisible to a
reader and visible only to a collector. `/constant/` is the better one: fill
rate stays at 100%, nothing is null, and any monitor counting empty fields
calls the run healthy. Only uniformity catches it. That is the arXiv
`view license` failure, reproduced deliberately.

```bash
npm run testbed                                                # the files on disk
npm run testbed -- --site https://openshelf-l5da.onrender.com  # what the host serves
```

Both run Libra's real `runOracle` against `contracts/libra-testbed.yaml`, and
both confirm the three pages still list the same fifteen books, a "break"
detected because one page had different content would mean nothing. No
collector, no deploy, no credits.
