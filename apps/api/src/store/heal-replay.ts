import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse as parseYaml } from 'yaml';
import {
  buildHealPrompt,
  canonicaliseRow,
  flattenPageRecords,
  runOracle,
  sourceContractSchema,
  verifyHealPreview,
  MAX_HEAL_PROMPT_CHARS,
  type Finding,
  type FindingVerdict,
  type OracleReport,
  type Row,
  type SourceContract,
} from '@libra/core';
import type { Config } from '../config.ts';

/**
 * Replaying a heal, from the evidence it left behind.
 *
 * Four collectors were repaired during the build, and the interesting part —
 * the failing run, the prompt written from it, the refusal to promote without
 * checking — happened in a terminal and left nothing on screen. This module
 * puts it back on screen.
 *
 * Nothing here is a recording. Every number a caller sees is computed now, by
 * the same `runOracle`, `buildHealPrompt` and `verifyHealPreview` the CLI uses,
 * against the rows Bright Data actually returned before and after the repair.
 * The only step not re-executed is the network round trip, which takes minutes
 * and costs credits — and which is exactly the part nobody needs to watch.
 *
 * That distinction is worth being strict about: if this replayed a stored
 * report it would be a slideshow claiming to be a check, which is the sort of
 * confident wrongness the oracle exists to catch.
 */

/** One stage of the loop, as the console shows it. */
export interface ReplayStage {
  verdict: OracleReport['verdict'];
  findings: Finding[];
  rowCount: number;
  stats: OracleReport['stats'] | null;
}

export interface HealReplay {
  sourceId: string;
  collectorId: string;
  /** Wall-clock the real heal took, in seconds. Recorded, not recomputed. */
  durationSeconds: number | null;
  before: ReplayStage;
  prompt: {
    text: string;
    length: number;
    limit: number;
    /** Findings that did not fit the budget. Shown rather than hidden. */
    omitted: Finding[];
  };
  verification: {
    decision: 'promote' | 'reject' | 'inconclusive';
    verdicts: FindingVerdict[];
    regressions: Finding[];
    rowsInspected: number;
    summary: string;
  };
  after: ReplayStage;
}

/** What the journal file holds. Only the fields this module reads. */
interface HealJournal {
  sourceId: string;
  collectorId: string;
  startedAt?: string;
  finishedAt?: string;
  previewRows?: unknown[];
}

function readJson<T>(path: string): T | null {
  if (!existsSync(path)) return null;
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

function readContract(dir: string, sourceId: string): SourceContract | null {
  const path = join(dir, `${sourceId}.yaml`);
  if (!existsSync(path)) return null;
  return sourceContractSchema.parse(parseYaml(readFileSync(path, 'utf8')));
}

function stage(rows: readonly Row[], contract: SourceContract, raw: readonly unknown[]): ReplayStage {
  // `observedKeys` is what lets the oracle explain a collapsed run: when every
  // canonical field is empty, the field names the collector *did* return are
  // the only evidence of what went wrong.
  const observedKeys = [...new Set(raw.flatMap((row) => Object.keys(row as object)))];
  const report = runOracle(rows, contract, { observedKeys });
  return {
    verdict: report.verdict,
    findings: report.findings,
    rowCount: rows.length,
    stats: report.stats,
  };
}

function seconds(from?: string, to?: string): number | null {
  if (from === undefined || to === undefined) return null;
  const ms = new Date(to).getTime() - new Date(from).getTime();
  return Number.isFinite(ms) && ms > 0 ? Math.round(ms / 1000) : null;
}

/**
 * Rebuilds one heal from disk, or returns null when its evidence is incomplete.
 *
 * A partial replay would be worse than none — a "before" with no "after" reads
 * as a collector that is still broken — so every piece has to be present.
 */
export function buildHealReplay(config: Config, sourceId: string): HealReplay | null {
  const artifacts = join(config.artifactsDir);
  const journal = readJson<HealJournal>(join(artifacts, `heal-journal-${sourceId}.json`));
  const brokenRaw = readJson<unknown[]>(join(artifacts, `run-${sourceId}.json`));
  const healedRaw = readJson<unknown[]>(join(artifacts, `run-${sourceId}-healed.json`));
  const contract = readContract(config.contractsDir, sourceId);

  if (journal === null || brokenRaw === null || healedRaw === null || contract === null) {
    return null;
  }

  // Unwrapped before anything counts rows. A Discovery collector that answers
  // a listing with one page record would otherwise arrive here as a single row
  // and be judged a collapsed run — the collect script unwraps on the way in,
  // so the replay has to unwrap on the way back out or the two disagree.
  const brokenRows = flattenPageRecords(brokenRaw as Array<Record<string, unknown>>);
  const healedRows = flattenPageRecords(healedRaw as Array<Record<string, unknown>>);
  const previewRows = flattenPageRecords(
    (journal.previewRows ?? []) as Array<Record<string, unknown>>,
  );

  const broken = brokenRows.map((row) => canonicaliseRow(row as Row));
  const healed = healedRows.map((row) => canonicaliseRow(row as Row));
  const preview = previewRows.map((row) => canonicaliseRow(row as Row));

  // The unwrapped rows, not the raw file: `observedKeys` is meant to name the
  // fields the collector returned, and a page record's only key is the name of
  // the array it wraps.
  const before = stage(broken, contract, brokenRows);
  const after = stage(healed, contract, healedRows);

  // The prompt is regenerated from the findings just computed, not read back
  // from the journal, so what the console shows is provably what these
  // findings produce today.
  const beforeReport = runOracle(broken, contract, {
    observedKeys: [...new Set(brokenRows.flatMap((row) => Object.keys(row)))],
  });
  const prompt = buildHealPrompt(beforeReport, sourceId, MAX_HEAL_PROMPT_CHARS);
  const verdict = verifyHealPreview(preview, contract, beforeReport);

  return {
    sourceId,
    collectorId: journal.collectorId,
    durationSeconds: seconds(journal.startedAt, journal.finishedAt),
    before,
    prompt: {
      text: prompt.text,
      length: prompt.text.length,
      limit: MAX_HEAL_PROMPT_CHARS,
      omitted: prompt.omitted,
    },
    verification: {
      decision: verdict.decision,
      verdicts: verdict.verdicts,
      regressions: verdict.regressions,
      rowsInspected: verdict.rowsInspected,
      summary: verdict.summary,
    },
    after,
  };
}

/** Every source with a complete heal trail on disk, in a stable order. */
export function listHealReplays(config: Config, sourceIds: readonly string[]): HealReplay[] {
  return sourceIds
    .map((id) => buildHealReplay(config, id))
    .filter((replay): replay is HealReplay => replay !== null);
}
