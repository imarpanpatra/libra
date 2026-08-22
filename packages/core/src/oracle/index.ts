import type { SourceContract } from '../contracts/contract.ts';
import {
  checkBoilerplate,
  checkDrift,
  checkExtractionCollapse,
  checkFillRate,
  checkHost,
  checkPattern,
  checkRowCount,
  checkSchema,
  checkUniformity,
  isEmpty,
  type Row,
} from './checks.ts';
import type { Finding, OracleReport, OracleStats } from './findings.ts';

export * from './findings.ts';
export { type Row, isEmpty } from './checks.ts';

export interface OracleOptions {
  /** Fill rates from the last run that passed, used for drift detection. */
  baseline?: Readonly<Record<string, number>> | null;
  /** Fill-rate drop, in points, tolerated before drift is reported. */
  driftTolerance?: number;
  /**
   * Field names present in the raw scraper output, before canonicalisation.
   *
   * Only used to explain a collapsed run. The oracle checks canonical field
   * names, so when a collector extracts nothing the rows it receives are empty
   * and cannot report what the source actually returned.
   */
  observedKeys?: readonly string[];
}

function computeStats(rows: readonly Row[], contract: SourceContract): OracleStats {
  const fillRates: Record<string, number> = {};
  const uniformity: Record<string, number> = {};

  for (const name of Object.keys(contract.fields)) {
    const values = rows.map((row) => row[name]);
    const filled = values.filter((value) => !isEmpty(value));
    fillRates[name] = rows.length === 0 ? 0 : filled.length / rows.length;

    if (filled.length === 0) {
      uniformity[name] = 0;
      continue;
    }
    const counts = new Map<string, number>();
    for (const value of filled) {
      const key = typeof value === 'string' ? value.trim() : JSON.stringify(value);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    uniformity[name] = Math.max(...counts.values()) / filled.length;
  }

  return { totalRows: rows.length, fillRates, uniformity };
}

/**
 * Runs every check against one collector's output and returns a verdict.
 *
 * The verdict is `fail` when any finding is an error. Warnings are surfaced in
 * the console and recorded, but they do not trigger a heal: healing costs real
 * credits and up to fifteen minutes, so it is reserved for breakage that is
 * certain rather than suspected.
 *
 * A row-count failure short-circuits the remaining checks. When a run returns
 * nothing, per-field statistics are noise — every field is trivially 0% filled
 * — and a heal prompt built from that noise would send the healer chasing
 * fields instead of the reason the page yielded no rows.
 */
export function runOracle(
  rows: readonly Row[],
  contract: SourceContract,
  options: OracleOptions = {},
): OracleReport {
  const stats = computeStats(rows, contract);
  const rowCountFindings = checkRowCount(rows, contract);
  const collapseFindings =
    rowCountFindings.length > 0
      ? []
      : checkExtractionCollapse(rows, contract, options.observedKeys ?? []);

  // Both of these short-circuit for the same reason: when the run is broken
  // wholesale, per-field statistics are noise that would misdirect the repair.
  const findings: Finding[] =
    rowCountFindings.length > 0
      ? rowCountFindings
      : collapseFindings.length > 0
        ? collapseFindings
        : [
          ...checkSchema(rows, contract),
          ...checkFillRate(rows, contract),
          ...checkUniformity(rows, contract),
          ...checkBoilerplate(rows, contract),
          ...checkHost(rows, contract),
          ...checkPattern(rows, contract),
          ...checkDrift(
            stats.fillRates,
            options.baseline ?? null,
            rows.length,
            options.driftTolerance,
          ),
        ];

  return {
    source: contract.source,
    verdict: findings.some((finding) => finding.severity === 'error') ? 'fail' : 'pass',
    findings,
    stats,
  };
}
