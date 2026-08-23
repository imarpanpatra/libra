import type { Row } from './checks.ts';

/**
 * Does the collector actually answer the question it was asked?
 *
 * Every other check in the oracle inspects one run in isolation, and there is a
 * failure that no amount of single-run inspection can see: a collector that
 * ignores its input and returns the same rows whatever you search for.
 *
 * OpenStax does exactly this. Asked for "fourier transform" it returns its
 * whole book catalogue, alphabetically — Anatomy, Astronomy, Biology,
 * Chemistry. Every field is populated, the licences vary correctly, the URLs
 * are valid and on-site, and the run passes every other check. It is simply
 * answering a different question than the one asked.
 *
 * The only way to catch it is to ask twice and compare, which is why this check
 * lives apart from the rest: it takes two runs, not one.
 */

export interface QuerySensitivity {
  verdict: 'sensitive' | 'ignoring-query' | 'inconclusive';
  /** Share of the first run's items that also appear in the second. */
  overlap: number;
  firstRowCount: number;
  secondRowCount: number;
  /** Items common to both runs, capped for display. */
  sharedExamples: string[];
  summary: string;
}

/**
 * Two runs on unrelated topics sharing more than this proportion of their
 * results are not answering their queries.
 *
 * Not zero, deliberately. Genuinely broad sources return some of the same items
 * for related topics — an arXiv search for "fourier transform" and one for
 * "wavelet transform" legitimately overlap — so a low threshold would flag
 * honest breadth as breakage. Total or near-total overlap on *unrelated*
 * topics is a different thing entirely.
 */
const OVERLAP_LIMIT = 0.8;

/** Below this many rows, an overlap ratio is not evidence of anything. */
const MIN_ROWS = 5;

function identity(row: Row): string {
  // The URL identifies an item across runs far more reliably than a title,
  // which can be re-rendered or truncated differently between requests.
  const url = row['url'];
  if (typeof url === 'string' && url.trim() !== '') return url.trim().toLowerCase();
  const title = row['title'];
  return typeof title === 'string' ? title.trim().toLowerCase() : JSON.stringify(row);
}

/**
 * Compares two runs of the same collector on deliberately unrelated topics.
 *
 * @param first  Canonicalised rows from the first topic.
 * @param second Canonicalised rows from a second, unrelated topic.
 *
 * @returns `ignoring-query` when the two runs are substantially the same set.
 *   `inconclusive` when either run is too small for the ratio to mean
 *   anything — reported honestly rather than defaulting to a pass, because
 *   "we could not tell" and "it is fine" are different answers.
 */
export function checkQuerySensitivity(
  first: readonly Row[],
  second: readonly Row[],
): QuerySensitivity {
  const firstRowCount = first.length;
  const secondRowCount = second.length;

  if (firstRowCount < MIN_ROWS || secondRowCount < MIN_ROWS) {
    return {
      verdict: 'inconclusive',
      overlap: 0,
      firstRowCount,
      secondRowCount,
      sharedExamples: [],
      summary: `Need at least ${MIN_ROWS} rows from each topic to compare; got ${firstRowCount} and ${secondRowCount}.`,
    };
  }

  const firstIds = new Set(first.map(identity));
  const secondIds = new Set(second.map(identity));
  const shared = [...firstIds].filter((id) => secondIds.has(id));
  const overlap = shared.length / firstIds.size;

  if (overlap > OVERLAP_LIMIT) {
    return {
      verdict: 'ignoring-query',
      overlap,
      firstRowCount,
      secondRowCount,
      sharedExamples: shared.slice(0, 3),
      summary:
        `${Math.round(overlap * 100)}% of results are identical across two unrelated topics. ` +
        'The collector is returning the same set regardless of what was searched for, ' +
        'so its output is well-formed and does not answer the query.',
    };
  }

  return {
    verdict: 'sensitive',
    overlap,
    firstRowCount,
    secondRowCount,
    sharedExamples: shared.slice(0, 3),
    summary: `${Math.round(overlap * 100)}% overlap across two unrelated topics; the collector responds to its query.`,
  };
}

/**
 * A repair prompt for a collector that ignores its query.
 *
 * The row-level oracle structurally cannot produce this one. Every finding it
 * raises comes from looking at a single run, and a collector returning the same
 * well-formed catalogue for every question is perfect by every within-run
 * measure: fields populated, values varied, URLs on the right host, row count
 * normal. Only asking twice and comparing shows it, so only this module can say
 * what to fix.
 *
 * The prompt still carries measurements rather than adjectives — the two topics
 * asked, the overlap, and real URLs that came back for both — because that is
 * what tells a healer the input is being ignored rather than the extraction
 * being wrong. The usual cause is an input URL frozen into the recorded flow at
 * build time, so the instruction names that directly.
 *
 * @returns The prompt, or null when the run is sensitive or inconclusive and
 *   there is nothing to repair. Never a prompt for a defect not demonstrated.
 */
export function buildQueryHealPrompt(
  report: QuerySensitivity,
  topics: readonly [string, string],
  limit = 1000,
): string | null {
  if (report.verdict !== 'ignoring-query') return null;

  const [first, second] = topics;
  const examples = report.sharedExamples
    .slice(0, 2)
    .map((url) => `"${url}"`)
    .join(', ');

  const text =
    `This scraper ignores its search query. Asked for "${first}" it returned ` +
    `${report.firstRowCount} results; asked for "${second}" it returned ` +
    `${report.secondRowCount}, and ${Math.round(report.overlap * 100)}% of them are the same ` +
    `items. Both runs returned ${examples}. The search term from the input URL is not reaching ` +
    `the request — it looks fixed at build time. Read the query from the input URL on every run ` +
    `and use it to fetch the results, rather than replaying a recorded URL.`;

  return text.length <= limit ? text : `${text.slice(0, limit - 1)}…`;
}
