#!/usr/bin/env node
/**
 * Ask a collector two unrelated questions and see whether it notices.
 *
 * This is the one check that cannot run inside a normal collection, because it
 * needs two runs to compare. It exists because a collector can pass every
 * single-run check and still be useless: OpenStax returns its entire book
 * catalogue whatever you search for, with every field populated and every
 * licence correct.
 *
 * Usage:
 *   npm run check:query -- --source openstax
 *   npm run check:query -- --source openstax --topics "fourier transform,photosynthesis"
 *   npm run check:query -- --source openstax --from-fixtures
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ScraperClient } from '../packages/brightdata/src/index.ts';
import {
  buildQueryHealPrompt,
  canonicaliseRow,
  checkQuerySensitivity,
  type Row,
} from '../packages/core/src/index.ts';
import { REPO_ROOT, findSource, loadRegistry, searchUrlFor, topicSlug } from './lib/registry.ts';

/**
 * Two topics with no plausible shared results.
 *
 * Chosen to sit in different disciplines on purpose: a pair like "fourier
 * transform" and "wavelet transform" would overlap legitimately, and flagging
 * that as breakage would be the check's own false positive.
 */
const DEFAULT_TOPICS = ['fourier transform', 'photosynthesis'] as const;

interface Args {
  source: string;
  topics: string[];
  fromFixtures: boolean;
}

function parseArgs(argv: readonly string[]): Args {
  const get = (flag: string): string | null => {
    const index = argv.indexOf(flag);
    return index === -1 ? null : (argv[index + 1] ?? null);
  };
  const source = get('--source');
  if (source === null) {
    throw new Error('Usage: check:query --source <source-id> [--topics "a,b"] [--from-fixtures]');
  }
  const topics = (get('--topics') ?? DEFAULT_TOPICS.join(','))
    .split(',')
    .map((topic) => topic.trim())
    .filter((topic) => topic !== '');

  if (topics.length !== 2) throw new Error('Give exactly two topics to compare.');
  return { source, topics, fromFixtures: argv.includes('--from-fixtures') };
}

/** Writes a run to `fixtures/` in the same shape `npm run collect` produces. */
function saveFixture(
  sourceId: string,
  collectorId: string,
  topic: string,
  sourceUrl: string,
  rows: Array<Record<string, unknown>>,
): void {
  const dir = join(REPO_ROOT, 'fixtures', sourceId);
  mkdirSync(dir, { recursive: true });
  const collectedAt = new Date().toISOString();
  const record = {
    runId: `run_${collectedAt.replace(/[^0-9]/g, '').slice(0, 14)}_${sourceId}`,
    sourceId,
    collectorId,
    topic,
    sourceUrl,
    templateVersion: 'production' as const,
    collectedAt,
    rowCount: rows.length,
    // The oracle report belongs to `npm run collect`; this script only proves
    // query sensitivity, so it records the rows and leaves the verdict null
    // rather than writing a report it did not compute.
    report: null,
    healPrompt: null,
    rows,
  };
  writeFileSync(join(dir, `${topicSlug(topic)}.json`), `${JSON.stringify(record, null, 2)}\n`);
  console.log(`  ${topic}: fixture saved`);
}

function readFixtureRows(sourceId: string, topic: string): Row[] | null {
  const path = join(REPO_ROOT, 'fixtures', sourceId, `${topicSlug(topic)}.json`);
  if (!existsSync(path)) return null;
  const run = JSON.parse(readFileSync(path, 'utf8')) as { rows: Array<Record<string, unknown>> };
  return run.rows.map(canonicaliseRow);
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const source = findSource(loadRegistry(), args.source);
  const collectorId = source.scraper.collector_id;
  if (collectorId === null) throw new Error(`Source "${source.id}" has no collector yet.`);

  const client = new ScraperClient();
  const runs: Row[][] = [];

  for (const topic of args.topics) {
    const cached = readFixtureRows(source.id, topic);
    if (cached !== null && (args.fromFixtures || cached.length > 0)) {
      console.log(`  ${topic}: ${cached.length} rows (from fixture)`);
      runs.push(cached);
      continue;
    }
    if (args.fromFixtures) {
      throw new Error(`No fixture for "${topic}"; drop --from-fixtures to collect it live.`);
    }
    const url = searchUrlFor(source, topic);
    console.log(`  ${topic}: running ${collectorId} against ${url}`);
    const rows = await client.run({ collectorId, urls: [url] });
    console.log(`  ${topic}: ${rows.length} rows`);

    // Save what we just paid for. A run costs one page load per result, so
    // discarding these rows would mean buying them again the next time anyone
    // wants this topic on the ladder.
    saveFixture(source.id, collectorId, topic, url, rows);
    runs.push(rows.map(canonicaliseRow));
  }

  const [first, second] = runs as [Row[], Row[]];
  const result = checkQuerySensitivity(first, second);

  const banner =
    result.verdict === 'ignoring-query'
      ? 'IGNORING QUERY'
      : result.verdict === 'sensitive'
        ? 'RESPONDS TO QUERY'
        : 'INCONCLUSIVE';

  console.log(`\n  ${source.name}: ${banner}`);
  console.log(`  ${result.summary}`);
  for (const example of result.sharedExamples) {
    console.log(`    shared across both topics: ${example}`);
  }

  // The repair instruction, printed where the defect is found.
  //
  // This is the one failure the row-level oracle structurally cannot describe:
  // every finding it raises comes from a single run, and a collector returning
  // the same well-formed catalogue for every question is perfect by every
  // within-run measure. So the prompt is built here, by the comparison that can
  // see it, and carries the same evidence the oracle's prompts do — the two
  // topics asked, the overlap, and real URLs that came back for both.
  const healPrompt = buildQueryHealPrompt(result, args.topics as [string, string]);
  if (healPrompt !== null) {
    console.log(`\n  heal prompt (${healPrompt.length}/1000 chars):\n`);
    console.log(healPrompt);
  }

  const path = join(REPO_ROOT, 'artifacts', `query-sensitivity-${source.id}.json`);
  writeFileSync(
    path,
    `${JSON.stringify({ sourceId: source.id, collectorId, topics: args.topics, healPrompt, ...result }, null, 2)}\n`,
  );
  console.log(`\n  written: artifacts/query-sensitivity-${source.id}.json`);

  process.exitCode = result.verdict === 'ignoring-query' ? 1 : 0;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
