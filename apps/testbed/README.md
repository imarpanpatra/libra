# Openshelf — the break-it-on-purpose fixture

A single static page. It exists so a Bright Data collector can be pointed at
something that will hold still, broken deliberately, and caught by the same
oracle that watches the five real sources.

It is **not** part of the learning corpus. The five sources in `sources.yaml`
are real, third-party, and were never staged — that is the whole basis of
Libra's reliability claim, and diluting it with a site we control would be a bad
trade. This page is a test rig and says so in its own first paragraph.

## Why one page, and no detail pages

Every field a collector needs — title, author, level, licence, link, year — is
on the listing page. Nothing requires opening a second URL.

That is deliberate. A **Discovery-only** collector reads the whole catalogue in
**one page load, one credit**. The moment a collector has to open a page per
book it costs `1 + N`, which is exactly the mistake that emptied the free tier
on Wikibooks: 310 results, 326 pages billed, three items shown.

Keep it Discovery-only in Scraper Studio. If a run against this page ever bills
more than a couple of pages, something has been configured to follow the links.

## The two breaks worth demonstrating

Both are a one-line edit plus a redeploy, and neither crashes the collector —
which is the point. A scraper that throws is easy. A scraper that keeps
returning rows while quietly returning nothing useful is the failure that gets
past a null check.

**1. Missing field → `low_fill_rate`**

Rename `.book-licence` to anything else in both the CSS and the markup. The
collector still matches all fifteen cards and still returns fifteen rows;
`licence` comes back empty on every one.

**2. Page constant → `template_constant`**

Repoint the licence selector at `.site-licence` in the footer. Every row now
carries the same sentence. Fill rate is 100%, nothing is null, and the value is
worthless — the exact failure arXiv produced for real with `view license`.

The second is the better demo. It reproduces a real bug on demand, and it is the
one a conventional monitor cannot see.

## Deploying it

Static; no build step, no dependencies.

```bash
npx vercel deploy apps/testbed --prod
```

Any static host works. It needs its own URL, separate from the Libra app.

## Wiring it up afterwards

Once the page is live and a collector exists, add it to `sources.yaml`. Name it
for what it is, so nobody reading the registry has to guess:

```yaml
  - id: libra-testbed
    name: Openshelf (test fixture)
    homepage: https://<your-deployment>.vercel.app
    operator: Arpan Patra -- controlled test fixture, not a content source
    rungs: [school, undergraduate, university, survey, seminal]
    search_url: https://<your-deployment>.vercel.app
    primary_rung: undergraduate
    default_format: book
    licence_item_level: true
    scraper:
      type: discovery
      collector_id: c_<from Scraper Studio>
    eligibility:
      public: true
      government: false
      requires_login: false
      paywalled: false
      personal_data: false
      robots_reviewed: true
      justification: >-
        A single-page site published and controlled by the author, used only to
        demonstrate break detection end to end. It is not part of the learning
        corpus and contributes no material to the ladder.
```

`npm run lint:sources` will pass it — public, non-government, no login, no
paywall — and the government check looks for words like `ministry`, `federal`
and `department of`, none of which appear here.
