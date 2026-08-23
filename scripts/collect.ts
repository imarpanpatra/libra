#!/usr/bin/env node
/**
 * Collect a topic from one source, check the result, and record everything.
 *
 * This is the pipeline the API and the nightly CI job both drive:
 *
 *   run the collector -> canonicalise field names -> check against the
 *   contract -> write a fixture and a run record
 *
 * The fixture it writes is what lets Libra boot with no credentials at all,
 * so a judge can clone the repository and see the real product without a
 * Bright Data account.
 *
 * Usage:
 *   npm run collect -- --source mit-ocw --topic "fourier transform"
 *   npm run collect -- --source mit-ocw --topic "fourier transform" --from artifacts/run-mit-ocw.json
 *   npm run collect -- --source mit-ocw --topic "fourier transform" --version dev
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ScraperClient } from '../packages/brightdata/src/index.ts';
import {
  buildHealPrompt,
  canonicaliseRow,
  flattenPageRecords,
  runOracle,
  type OracleReport,
} from '../packages/core/src/index.ts';
import { readArgs } from './lib/args.ts';
import { REPO_ROOT, findSource, loadContract, loadRegistry, searchUrlFor, topicSlug } from './lib/registry.ts';

interface Args {
  source: string;
  topic: string;
  from: string | null;
  version: 'production' | 'dev';
  /**
   * The page these rows actually came from, when it is not the one
   * `search_url` builds.
   *
   * The test fixture serves the same catalogue at three paths — intact, class
   * renamed, licence constant — so a broken run is collected from `/broken/`
   * while `search_url` still describes the root. Without this the fixture
   * records the root as its provenance, and every card's evidence panel then
   * links a reader to a page that does not contain the value it is explaining.
   * That is exactly the confident wrongness the oracle exists to catch, so it
   * is not acceptable in the fixture that demonstrates the oracle.
   */
  url: string | null;
}

function parseArgs(argv: readonly string[]): Args {
  // Positional order matches the documented flag order, because npm strips the
  // flag names and leaves their values behind in exactly that sequence.
  const args = readArgs(argv, ['source', 'topic', 'from', 'version', 'url']);
  const source = args.get('source');
  const topic = args.get('topic');
  if (source === null || topic === null) {
    throw new Error(
      'Usage: collect --source <source-id> --topic "<topic>" ' +
        '[--from <file>] [--version dev] [--url <page these rows came from>]',
    );
  }
  return {
    source,
    topic,
    from: args.get('from'),
    version: args.get('version') === 'dev' ? 'dev' : 'production',
    url: args.get('url'),
  };
}

/**
 * Unwraps a page record and says so.
 *
 * The unwrapping itself lives in core, because the heal replay reads these
 * same files back and has to reach the same row count. Only the line printed
 * about it belongs to the script.
 */
function flatten(rows: Array<Record<string, unknown>>): Array<Record<string, unknown>> {
  const flattened = flattenPageRecords(rows);
  if (flattened.length !== rows.length) {
    console.log(`  unwrapped ${rows.length} page record(s) into ${flattened.length} rows`);
  }
  return flattened;
}

/** A run record, written next to the fixture so the console can replay it. */
export interface RunRecord {
  runId: string;
  sourceId: string;
  collectorId: string;
  topic: string;
  sourceUrl: string;
  templateVersion: 'production' | 'dev';
  collectedAt: string;
  rowCount: number;
  report: OracleReport | null;
  healPrompt: string | null;
}

function printReport(report: OracleReport): void {
  const symbol = report.verdict === 'pass' ? 'PASS' : 'FAIL';
  console.log(`\n  oracle: ${symbol}  (${report.stats.totalRows} rows)`);
  for (const [field, rate] of Object.entries(report.stats.fillRates)) {
    const uniformity = report.stats.uniformity[field] ?? 0;
    console.log(
      `    ${field.padEnd(10)} filled ${(rate * 100).toFixed(0).padStart(3)}%   ` +
        `most-common value covers ${(uniformity * 100).toFixed(0).padStart(3)}% of rows`,
    );
  }
  if (report.findings.length === 0) {
    console.log('    no findings');
    return;
  }
  console.log('');
  for (const finding of report.findings) {
    console.log(`    [${finding.severity}] ${finding.code}: ${finding.message}`);
    for (const sample of finding.evidence.samples) console.log(`             e.g. ${sample}`);
  }
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const registry = loadRegistry();
  const source = findSource(registry, args.source);
  const contract = loadContract(args.source);
  const sourceUrl = args.url ?? searchUrlFor(source, args.topic);

  if (source.scraper.collector_id === null && args.from === null) {
    throw new Error(
      `Source "${source.id}" has no collector_id in sources.yaml yet. ` +
        'Run `npm run collectors:create -- --source ' + source.id + '` first.',
    );
  }

  let rows: Array<Record<string, unknown>>;
  if (args.from !== null) {
    // Replaying a saved run costs nothing and keeps development off the meter.
    // The URL is printed even though nothing is fetched, because it is what the
    // fixture will claim as provenance and a replay is exactly where that can
    // silently be the wrong page.
    console.log(`Replaying ${args.from}`);
    console.log(`  provenance recorded as ${sourceUrl}`);
    rows = JSON.parse(readFileSync(join(REPO_ROOT, args.from), 'utf8')) as Array<
      Record<string, unknown>
    >;
  } else {
    const collectorId = source.scraper.collector_id as string;
    console.log(`Running ${collectorId} (${args.version}) against ${sourceUrl}`);
    rows = await new ScraperClient().run({
      collectorId,
      urls: [sourceUrl],
      version: args.version,
    });
  }

  rows = flatten(rows);

  const canonical = rows.map(canonicaliseRow);
  const collectedAt = new Date().toISOString();
  const collectorId = source.scraper.collector_id ?? 'c_unknown';

  let report: OracleReport | null = null;
  let healPrompt: string | null = null;
  if (contract === null) {
    console.warn(`\n  no contract at contracts/${source.id}.yaml — output was not checked`);
  } else {
    report = runOracle(canonical, contract, {
      observedKeys: [...new Set(rows.flatMap((row) => Object.keys(row)))],
    });
    printReport(report);
    if (report.verdict === 'fail') {
      const prompt = buildHealPrompt(report, source.name);
      healPrompt = prompt.text;
      console.log(`\n  heal prompt (${prompt.text.length}/1000 chars):\n\n${prompt.text}\n`);
      if (prompt.omitted.length > 0) {
        console.log(`  ${prompt.omitted.length} finding(s) did not fit and will be sent next round`);
      }
    }
  }

  const slug = topicSlug(args.topic);
  const fixtureDir = join(REPO_ROOT, 'fixtures', source.id);
  mkdirSync(fixtureDir, { recursive: true });

  const record: RunRecord = {
    runId: `run_${collectedAt.replace(/[^0-9]/g, '').slice(0, 14)}_${source.id}`,
    sourceId: source.id,
    collectorId,
    topic: args.topic,
    sourceUrl,
    templateVersion: args.version,
    collectedAt,
    rowCount: rows.length,
    report,
    healPrompt,
  };

  writeFileSync(
    join(fixtureDir, `${slug}.json`),
    `${JSON.stringify({ ...record, rows }, null, 2)}\n`,
    'utf8',
  );
  console.log(`  fixture written: fixtures/${source.id}/${slug}.json (${rows.length} rows)`);

  // A failing oracle is a real outcome, not a script error: the run happened,
  // the fixture is on disk, and the heal loop is what acts on it. Exiting
  // non-zero here would break the nightly job that is meant to trigger healing.
  process.exitCode = 0;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
