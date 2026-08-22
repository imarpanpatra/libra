import type { SourceContract } from '../contracts/contract.ts';
import { isEmpty, type Row } from './checks.ts';
import type { Finding, OracleReport } from './findings.ts';
import { runOracle } from './index.ts';

/**
 * Deciding whether a proposed heal is good enough to promote.
 *
 * A heal returns a small preview of the repaired template's output alongside
 * the approval gate. That preview is the only evidence available before
 * approving — a heal is written to draft only once accepted, so running the
 * collector beforehand returns the current production template and says
 * nothing about the fix.
 *
 * A preview is a sample, not a run, which shapes what can honestly be
 * concluded from it. Some checks simply cannot be evaluated on three rows:
 * uniformity across a column is meaningless at that size. So each original
 * finding is resolved one of three ways, and "inconclusive" is a real answer
 * rather than a rounding error toward approval.
 */

export type FindingOutcome = 'resolved' | 'remaining' | 'inconclusive';

export interface FindingVerdict {
  finding: Finding;
  outcome: FindingOutcome;
  /** Why this outcome was reached, in one sentence, for the console. */
  rationale: string;
}

export interface HealVerdict {
  /** `promote` only when nothing is still broken and something demonstrably improved. */
  decision: 'promote' | 'reject' | 'inconclusive';
  verdicts: FindingVerdict[];
  /** Problems the preview shows that the original run did not have. */
  regressions: Finding[];
  rowsInspected: number;
  summary: string;
}

/** Checks needing a population to mean anything, rather than a sample. */
const POPULATION_CHECKS = new Set(['template_constant', 'low_fill_rate', 'fill_rate_drift']);

/** Below this, a preview cannot support a population check. */
const MIN_PREVIEW_ROWS_FOR_POPULATION = 5;

function key(finding: Finding): string {
  return `${finding.code}:${finding.field ?? '-'}`;
}

/**
 * Whether a field's preview values differ from the values that were flagged.
 *
 * This is the fallback evidence for a population check that a small preview
 * cannot run. It proves the extraction changed, not that it is now correct —
 * which is exactly how it is reported.
 */
function valuesChanged(rows: readonly Row[], finding: Finding): boolean {
  if (finding.field === null || finding.evidence.samples.length === 0) return false;
  const offending = new Set(finding.evidence.samples.map((sample) => sample.toLowerCase()));

  const previewValues = rows
    .map((row) => row[finding.field as string])
    .filter((value) => !isEmpty(value))
    .map((value) => String(value).replace(/\s+/g, ' ').trim().toLowerCase());

  if (previewValues.length === 0) return false;
  // Samples are truncated for display, so compare by prefix in both directions.
  return previewValues.every(
    (value) =>
      ![...offending].some(
        (sample) => value.startsWith(sample.replace(/…$/, '')) || sample.startsWith(value),
      ),
  );
}

/**
 * Judges a heal against its own preview output.
 *
 * @param previewRows Canonicalised rows from the proposed template.
 * @param contract    The same contract the original run was checked against.
 * @param before      The failing report that triggered the heal.
 */
export function verifyHealPreview(
  previewRows: readonly Row[],
  contract: SourceContract,
  before: OracleReport,
): HealVerdict {
  const originalErrors = before.findings.filter((finding) => finding.severity === 'error');

  if (previewRows.length === 0) {
    return {
      decision: 'inconclusive',
      verdicts: originalErrors.map((finding) => ({
        finding,
        outcome: 'inconclusive' as const,
        rationale: 'The heal returned no preview rows to check.',
      })),
      regressions: [],
      rowsInspected: 0,
      summary: 'The heal returned no preview output, so the fix could not be verified.',
    };
  }

  // minRows is relaxed because a preview is a sample; every other clause of the
  // contract still applies.
  const previewContract: SourceContract = { ...contract, minRows: 1 };
  const after = runOracle(previewRows, previewContract);
  const afterKeys = new Set(after.findings.map(key));

  const verdicts: FindingVerdict[] = originalErrors.map((finding) => {
    const stillPresent = afterKeys.has(key(finding));
    if (stillPresent) {
      return {
        finding,
        outcome: 'remaining' as const,
        rationale: `The preview still fails this check on ${previewRows.length} row(s).`,
      };
    }

    const needsPopulation = POPULATION_CHECKS.has(finding.code);
    const sampleTooSmall = previewRows.length < MIN_PREVIEW_ROWS_FOR_POPULATION;

    if (needsPopulation && sampleTooSmall) {
      return valuesChanged(previewRows, finding)
        ? {
            finding,
            outcome: 'resolved' as const,
            rationale: `Too few preview rows to re-run this check, but '${finding.field ?? 'the field'}' no longer returns the flagged value.`,
          }
        : {
            finding,
            outcome: 'inconclusive' as const,
            rationale: `This check needs at least ${MIN_PREVIEW_ROWS_FOR_POPULATION} rows and the preview has ${previewRows.length}.`,
          };
    }

    return {
      finding,
      outcome: 'resolved' as const,
      rationale: 'The preview passes this check.',
    };
  });

  const beforeKeys = new Set(originalErrors.map(key));
  const regressions = after.findings.filter(
    (finding) => finding.severity === 'error' && !beforeKeys.has(key(finding)),
  );

  const remaining = verdicts.filter((entry) => entry.outcome === 'remaining');
  const resolved = verdicts.filter((entry) => entry.outcome === 'resolved');

  if (remaining.length > 0 || regressions.length > 0) {
    return {
      decision: 'reject',
      verdicts,
      regressions,
      rowsInspected: previewRows.length,
      summary:
        regressions.length > 0
          ? `The proposed template introduces ${regressions.length} new problem(s); production was left untouched.`
          : `The proposed template still fails ${remaining.length} of ${originalErrors.length} check(s); production was left untouched.`,
    };
  }

  // Nothing broken and nothing improved is not a fix — refuse to promote on
  // an absence of evidence.
  if (resolved.length === 0) {
    return {
      decision: 'inconclusive',
      verdicts,
      regressions,
      rowsInspected: previewRows.length,
      summary: 'The preview was too small to demonstrate that anything was fixed.',
    };
  }

  return {
    decision: 'promote',
    verdicts,
    regressions,
    rowsInspected: previewRows.length,
    summary: `The proposed template clears ${resolved.length} of ${originalErrors.length} failing check(s) with no regressions.`,
  };
}
