#!/usr/bin/env node
/**
 * The evidence-gated heal loop.
 *
 * This is the part of Libra that decides whether a repaired scraper is allowed
 * into production, and the whole design rests on one refusal: it never passes
 * `--auto-approve`.
 *
 *   1. run the production template and check it against the contract
 *   2. if it fails, build a heal prompt from the findings — field names,
 *      measured rates, real offending values — and send it
 *   3. the heal stops at the approval gate and returns a preview of the
 *      proposed template's output
 *   4. check THAT preview against the same contract
 *   5. approve and save only if the previously-failing checks now clear;
 *      otherwise reject and leave production untouched
 *
 * Step 4 is the one that is usually missing. A heal that "succeeded" has only
 * demonstrated that the AI produced a diff, not that the diff is correct — and
 * a confidently wrong scraper promoted to production is worse than the broken
 * one it replaced, because nothing downstream will notice.
 *
 * The preview is the right evidence, and finding that out cost a good heal.
 * The obvious approach is to run the collector at `--version=dev` before
 * approving; that returns the CURRENT PRODUCTION output, because a heal is
 * written to draft only once accepted. The first run of this loop verified a
 * correct fix against production output, saw the original failures unchanged,
 * and rejected it.
 *
 * Usage:
 *   npm run heal -- --source arxiv
 *   npm run heal -- --source arxiv --dry-run
 *   npm run heal -- --source mit-ocw --resume
 *
 * `--resume` picks up a heal that is already sitting at the approval gate,
 * judging the preview saved when it got there. A heal costs up to fifteen
 * minutes; losing one to an interrupted script and paying for it twice is
 * avoidable, so it is avoided.
 */

import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ScraperClient } from '../packages/brightdata/src/index.ts';
import { readArgs } from './lib/args.ts';
import {
  buildHealPrompt,
  canonicaliseRow,
  flattenPageRecords,
  runOracle,
  verifyHealPreview,
  type HealVerdict,
  type OracleReport,
  type SourceContract,
} from '../packages/core/src/index.ts';
import {
  REPO_ROOT,
  findSource,
  loadContract,
  loadRegistry,
  searchUrlFor,
  topicSlug,
} from './lib/registry.ts';

interface Args {
  source: string;
  /** Null when not given, so the failing run can supply it. */
  topic: string | null;
  /**
   * The page to heal against, when it is not the one `search_url` builds.
   *
   * The fixture serves the same catalogue at four paths and only one of them is
   * broken at a time. Without this the loop always healed the root, which is the
   * intact page — so it repaired whatever the healthy page happened to look
   * like and never saw the break at all.
   */
  url: string | null;
  dryRun: boolean;
  resume: boolean;
}

/** One decision, written to `artifacts/` so the console and the demo can show it. */
interface HealJournalEntry {
  sourceId: string;
  collectorId: string;
  startedAt: string;
  finishedAt: string;
  before: OracleReport | null;
  healPrompt: string | null;
  healStatus: string | null;
  previewRows: Array<Record<string, unknown>>;
  verdict: HealVerdict | null;
  decision: 'promoted' | 'rejected' | 'no-heal-needed' | 'dry-run' | 'inconclusive';
  reason: string;
}

type Journal = (entry: Omit<HealJournalEntry, 'finishedAt'>) => void;

function parseArgs(argv: readonly string[]): Args {
  const args = readArgs(argv, ['source', 'topic', 'url'], ['dry-run', 'resume']);
  const source = args.get('source');
  if (source === null) {
    throw new Error(
      'Usage: heal --source <source-id> [--topic "..."] [--url <page>] [--dry-run] [--resume]',
    );
  }
  return {
    source,
    topic: args.get('topic'),
    url: args.get('url'),
    dryRun: args.has('dry-run'),
    resume: args.has('resume'),
  };
}

/**
 * The topic of this source's most recent failing run, or null when none fails.
 *
 * Read from the fixtures on disk rather than asked for, because the operator
 * running a heal knows the source is unhealthy and should not also have to know
 * which of sixteen topics is the unhealthy one.
 */
function failingTopic(sourceId: string): string | null {
  const dir = join(REPO_ROOT, 'fixtures', sourceId);
  if (!existsSync(dir)) return null;

  const failing = readdirSync(dir)
    .filter((file) => file.endsWith('.json'))
    .map(
      (file) =>
        JSON.parse(readFileSync(join(dir, file), 'utf8')) as {
          topic: string;
          collectedAt: string;
          report: { verdict: string } | null;
        },
    )
    .filter((run) => run.report?.verdict === 'fail')
    .sort((a, b) => b.collectedAt.localeCompare(a.collectedAt));

  return failing[0]?.topic ?? null;
}

function summarise(label: string, report: OracleReport): void {
  console.log(`\n  ${label}: ${report.verdict.toUpperCase()} — ${report.stats.totalRows} rows`);
  for (const finding of report.findings) {
    console.log(`    [${finding.severity}] ${finding.code} on '${finding.field ?? 'run'}'`);
    for (const sample of finding.evidence.samples.slice(0, 2)) {
      console.log(`             e.g. ${sample}`);
    }
  }
  if (report.findings.length === 0) console.log('    no findings');
}

/**
 * Judges a proposed template by its preview and acts on the verdict.
 *
 * Shared by the full loop and `--resume` so both reach a decision the same way;
 * a resumed heal must not be held to a softer standard than a fresh one.
 */
async function decide(input: {
  client: ScraperClient;
  collectorId: string;
  sourceId: string;
  startedAt: string;
  before: OracleReport;
  healPrompt: string | null;
  healStatus: string | null;
  previewRows: Array<Record<string, unknown>>;
  contract: SourceContract;
  journal: Journal;
}): Promise<void> {
  const verdict = verifyHealPreview(
    input.previewRows.map(canonicaliseRow),
    input.contract,
    input.before,
  );

  console.log(
    `\n  Verifying against ${verdict.rowsInspected} preview row(s) from the proposed template:`,
  );
  for (const entry of verdict.verdicts) {
    const mark =
      entry.outcome === 'resolved'
        ? 'FIXED'
        : entry.outcome === 'remaining'
          ? 'STILL BROKEN'
          : 'UNPROVEN';
    console.log(`    [${mark}] ${entry.finding.code} on '${entry.finding.field ?? 'run'}'`);
    console.log(`             ${entry.rationale}`);
  }
  for (const regression of verdict.regressions) {
    console.log(`    [REGRESSION] ${regression.code} on '${regression.field ?? 'run'}'`);
  }

  const promote = verdict.decision === 'promote';
  // The verdict and the action are printed separately, because they are not the
  // same thing and the difference is the argument this project makes. A preview
  // too small to judge is `inconclusive`, not `reject`: the template was never
  // shown to be wrong, only never shown to be right. Printing REJECT for both
  // told an operator a fix had failed when the truth was that nothing had been
  // learned — confident wrongness in the console of the tool built to catch it.
  // Production is left untouched either way, so only the wording was ever at
  // stake, which is exactly why it was easy to get wrong and worth fixing.
  const ACTION = {
    promote: 'APPROVE and save to production',
    reject: 'REJECT and leave production untouched',
    inconclusive: 'DO NOT PROMOTE, and leave production untouched',
  } as const;
  console.log(`\n  Verdict: ${verdict.decision.toUpperCase()}`);
  console.log(`  Action:  ${ACTION[verdict.decision]}`);
  console.log(`  ${verdict.summary}`);

  // The approval itself can fail: a heal left at the gate long enough expires,
  // and Bright Data then rejects the approve call. That is a real outcome, not
  // a crash — production is untouched either way — so it is recorded rather
  // than allowed to take the journal down with it.
  let reported: string;
  try {
    const outcome = await input.client.decide({ collectorId: input.collectorId, accept: promote });
    reported = outcome.status;
    console.log(`  Bright Data reports: ${reported}`);
  } catch (error) {
    reported = 'approval-failed';
    console.log(
      `  The approval call failed: ${error instanceof Error ? error.message : String(error)}`,
    );
    console.log('  Production is unchanged. Re-run the loop to heal again with a fresh session.');
    input.journal({
      sourceId: input.sourceId,
      collectorId: input.collectorId,
      startedAt: input.startedAt,
      before: input.before,
      healPrompt: input.healPrompt,
      healStatus: input.healStatus,
      previewRows: input.previewRows,
      verdict,
      decision: 'inconclusive',
      reason: 'The heal expired before it could be approved; production is unchanged.',
    });
    process.exitCode = 1;
    return;
  }

  input.journal({
    sourceId: input.sourceId,
    collectorId: input.collectorId,
    startedAt: input.startedAt,
    before: input.before,
    healPrompt: input.healPrompt,
    healStatus: input.healStatus,
    previewRows: input.previewRows,
    verdict,
    decision: promote ? 'promoted' : verdict.decision === 'reject' ? 'rejected' : 'inconclusive',
    reason: verdict.summary,
  });

  // A rejection is the loop working correctly, not a script failure — but the
  // collector is still broken, so CI should know.
  process.exitCode = promote ? 0 : 1;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const registry = loadRegistry();
  const source = findSource(registry, args.source);
  const contract = loadContract(args.source);
  const startedAt = new Date().toISOString();

  if (contract === null) {
    throw new Error(
      `No contract at contracts/${source.id}.yaml. Healing without a contract cannot be verified, ` +
        'so the loop refuses to run rather than approving on faith.',
    );
  }
  const collectorId = source.scraper.collector_id;
  if (collectorId === null) throw new Error(`Source "${source.id}" has no collector yet.`);

  // Heal against whatever is actually broken.
  //
  // The default was the literal `fourier transform`, which meant healing a
  // source could collect a topic that is perfectly healthy, report "nothing to
  // heal", and leave the failing run untouched. Simple English Wikipedia hit
  // exactly that: its photosynthesis run was missing six titles while fourier
  // transform passed with no findings, so the loop spent a run to conclude the
  // wrong thing. A heal is a response to a failure, and the failure has a topic.
  const topic = args.topic ?? failingTopic(source.id) ?? 'fourier transform';
  if (args.topic === null && topic !== 'fourier transform') {
    console.log(`  healing against "${topic}", the most recent failing run`);
  }

  const client = new ScraperClient();
  const url = args.url ?? searchUrlFor(source, topic);

  const journal: Journal = (entry) => {
    const path = join(REPO_ROOT, 'artifacts', `heal-journal-${source.id}.json`);
    writeFileSync(
      path,
      `${JSON.stringify({ ...entry, finishedAt: new Date().toISOString() }, null, 2)}\n`,
    );
    console.log(`\n  journal written: artifacts/heal-journal-${source.id}.json`);
  };

  // ---- resume: judge a heal that is already waiting at the gate ----------
  if (args.resume) {
    const healPath = join(REPO_ROOT, 'artifacts', `heal-${source.id}.json`);
    const fixturePath = join(REPO_ROOT, 'fixtures', source.id, `${topicSlug(topic)}.json`);
    if (!existsSync(healPath) || !existsSync(fixturePath)) {
      throw new Error(
        `--resume needs both a pending heal (${healPath}) and the failing run that caused it ` +
          `(${fixturePath}). Run the loop without --resume instead.`,
      );
    }
    const pending = JSON.parse(readFileSync(healPath, 'utf8')) as {
      status: string;
      preview_result?: Array<Record<string, unknown>>;
    };
    const failing = JSON.parse(readFileSync(fixturePath, 'utf8')) as {
      report: OracleReport | null;
    };
    if (failing.report === null) {
      throw new Error('The saved run carries no oracle report to compare the preview against.');
    }

    console.log(`Resuming pending heal for ${collectorId} (status: ${pending.status})`);
    await decide({
      client,
      collectorId,
      sourceId: source.id,
      startedAt,
      before: failing.report,
      healPrompt: null,
      healStatus: pending.status,
      previewRows: pending.preview_result ?? [],
      contract,
      journal,
    });
    return;
  }

  // ---- step 1: is production actually broken? ---------------------------
  console.log(`Running ${collectorId} (production) against ${url}`);
  // Unwrapped before anything counts rows, exactly as `collect` and the heal
  // replay do. Without it a Discovery collector that answers a listing with one
  // page record arrives as a single row, and the loop diagnoses `empty_result`
  // on a page that is perfectly healthy — then writes a prompt telling the AI
  // its item selector no longer matches, which is false, and pays for a repair
  // to a break that does not exist. That happened to the Openshelf fixture: a
  // good page, a fabricated diagnosis, and a regression the gate had to catch.
  const productionRows = flattenPageRecords(
    await client.run({ collectorId, urls: [url], version: 'production' }),
  );
  const before = runOracle(productionRows.map(canonicaliseRow), contract, {
    observedKeys: [...new Set(productionRows.flatMap((row) => Object.keys(row)))],
  });
  summarise('production', before);

  if (before.verdict === 'pass') {
    console.log('\n  Production output is healthy. Nothing to heal.');
    journal({
      sourceId: source.id,
      collectorId,
      startedAt,
      before,
      healPrompt: null,
      healStatus: null,
      previewRows: [],
      verdict: null,
      decision: 'no-heal-needed',
      reason: 'The production template passed every contract check.',
    });
    return;
  }

  // ---- step 2: describe the breakage precisely --------------------------
  const prompt = buildHealPrompt(before, source.name);
  console.log(`\n  heal prompt (${prompt.text.length}/1000 chars):\n\n${prompt.text}\n`);
  if (prompt.omitted.length > 0) {
    console.log(`  ${prompt.omitted.length} finding(s) did not fit the character budget.`);
  }

  if (args.dryRun) {
    console.log('  --dry-run: stopping before calling heal.');
    journal({
      sourceId: source.id,
      collectorId,
      startedAt,
      before,
      healPrompt: prompt.text,
      healStatus: null,
      previewRows: [],
      verdict: null,
      decision: 'dry-run',
      reason: 'Dry run — the prompt was built but not sent.',
    });
    return;
  }

  // ---- step 3: heal, and stop at the gate -------------------------------
  console.log('  Healing (this takes up to 15 minutes)...');
  const outcome = await client.heal({ collectorId, prompt: prompt.text, verifyUrl: url });
  console.log(`  heal status: ${outcome.status}`);
  if (outcome.diffSummary !== null) console.log(`  ${outcome.diffSummary}`);

  if (!outcome.awaitingApproval) {
    journal({
      sourceId: source.id,
      collectorId,
      startedAt,
      before,
      healPrompt: prompt.text,
      healStatus: outcome.status,
      previewRows: outcome.previewRows,
      verdict: null,
      decision: 'rejected',
      reason: `Heal ended in status "${outcome.status}" instead of reaching the approval gate.`,
    });
    process.exitCode = 1;
    return;
  }

  // ---- steps 4-5: judge the preview, then promote or roll back ----------
  await decide({
    client,
    collectorId,
    sourceId: source.id,
    startedAt,
    before,
    healPrompt: prompt.text,
    healStatus: outcome.status,
    previewRows: outcome.previewRows,
    contract,
    journal,
  });
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
