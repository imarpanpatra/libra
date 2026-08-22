/**
 * What the oracle can say about a run.
 *
 * Findings are the only currency between checking and healing: the heal prompt
 * is generated from them, the reliability console renders them, and an
 * incident is opened from them. So a finding carries evidence, not just a
 * verdict — "price is wrong" cannot be healed, whereas "price held the same
 * value in 48 of 50 rows, sample `£0.00`" can.
 */

export const FINDING_CODES = [
  /** The run returned fewer rows than the contract's floor. */
  'empty_result',
  /** Rows came back, but every contracted field is empty in all of them. */
  'extraction_collapse',
  /** A value did not match its declared type or bounds. */
  'schema_violation',
  /** Too many rows left the field empty. */
  'low_fill_rate',
  /** One value dominates the column — a template constant, not extracted data. */
  'template_constant',
  /** The value is page furniture: "Loading", "404", a cookie notice. */
  'boilerplate_value',
  /** A URL pointed somewhere the source does not control. */
  'foreign_host',
  /** A value was well formed but did not match the shape the contract requires. */
  'pattern_mismatch',
  /** Fill rate fell sharply against the last healthy run. */
  'fill_rate_drift',
] as const;

export type FindingCode = (typeof FINDING_CODES)[number];

export type Severity = 'error' | 'warn';

/**
 * Numbers and samples backing a finding.
 *
 * `samples` are capped at three. They exist to be pasted into a heal prompt,
 * where the CLI enforces a 1000-character limit, so more would be discarded
 * anyway and fewer would leave the healer guessing.
 */
export interface Evidence {
  observed: string;
  expected: string;
  samples: string[];
  affectedRows: number;
  totalRows: number;
}

export interface Finding {
  code: FindingCode;
  severity: Severity;
  /** Field the finding concerns, or null when it concerns the whole run. */
  field: string | null;
  /** One sentence, written to be read by a human in the console. */
  message: string;
  evidence: Evidence;
}

export interface OracleStats {
  totalRows: number;
  /** Non-empty share per field, keyed by field name. */
  fillRates: Record<string, number>;
  /** Share held by the most common value per field. */
  uniformity: Record<string, number>;
}

export interface OracleReport {
  source: string;
  verdict: 'pass' | 'fail';
  findings: Finding[];
  stats: OracleStats;
}

export const MAX_SAMPLES = 3;

/** Trims a value to something safe to print in a console or a heal prompt. */
export function sampleOf(value: unknown, maxLength = 60): string {
  const text =
    value === null || value === undefined
      ? '(empty)'
      : typeof value === 'string'
        ? value
        : JSON.stringify(value);
  const collapsed = text.replace(/\s+/g, ' ').trim();
  if (collapsed === '') return '(empty)';
  return collapsed.length <= maxLength ? collapsed : `${collapsed.slice(0, maxLength - 1)}…`;
}
