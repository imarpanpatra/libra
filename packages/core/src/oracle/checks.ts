import type { FieldContract, SourceContract } from '../contracts/contract.ts';
import { type Evidence, type Finding, MAX_SAMPLES, sampleOf } from './findings.ts';

/** One extracted record, before it becomes a {@link Resource}. */
export type Row = Record<string, unknown>;

/**
 * Uniformity is meaningless on a handful of rows: three results that happen to
 * share a value say nothing. Below this many non-empty values the check stays
 * silent rather than raising noise a healer cannot act on.
 */
const MIN_ROWS_FOR_UNIFORMITY = 5;

/**
 * Values that mean the page was captured but the content was not: loading
 * states, error pages, consent walls, and the literal strings a broken
 * extractor emits when it stringifies nothing.
 */
const BOILERPLATE = [
  /^(loading|please wait|fetching)\b/i,
  /^(404|403|error)\b/i,
  /\bpage not found\b/i,
  /\baccess denied\b/i,
  /\b(sign|log) in\b/i,
  /\benable javascript\b/i,
  /\bcookie(s)? (policy|notice|consent)\b/i,
  /^(undefined|null|nan|n\/a|-|—)$/i,
  /\blorem ipsum\b/i,
];

export function isEmpty(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === 'string') return value.trim() === '';
  if (Array.isArray(value)) return value.length === 0;
  return false;
}

function evidence(partial: Partial<Evidence> & Pick<Evidence, 'observed' | 'expected'>): Evidence {
  return {
    samples: [],
    affectedRows: 0,
    totalRows: 0,
    ...partial,
  };
}

function pct(value: number): string {
  return `${Math.round(value * 100)}%`;
}

/**
 * Severity for a per-row defect check.
 *
 * A defect rate inside the contract's tolerance is reported as a warning: it
 * is visible in the console and in the run record, but it does not fail the
 * run and so does not trigger a heal. Above the tolerance it is breakage.
 */
function defectSeverity(
  offenders: number,
  total: number,
  field: FieldContract,
): 'error' | 'warn' {
  if (!field.critical) return 'warn';
  if (total === 0) return 'warn';
  return offenders / total > field.maxViolationRate ? 'error' : 'warn';
}

/**
 * Normalises a hostname for comparison: lowercased, `www.` removed, trailing
 * dot removed. Returns null when the URL will not parse, which is itself a
 * finding raised by {@link checkSchema}.
 */
function hostOf(value: string): string | null {
  try {
    return new URL(value).hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
  } catch {
    return null;
  }
}

/** True when `host` is `base` or a subdomain of it. Not a substring match. */
function isSameSite(host: string, base: string): boolean {
  const normalisedBase = base.toLowerCase().replace(/^www\./, '');
  return host === normalisedBase || host.endsWith(`.${normalisedBase}`);
}

function valueMatchesType(value: unknown, field: FieldContract): boolean {
  switch (field.type) {
    case 'string':
      return typeof value === 'string' && value.trim().length >= field.minLength;
    case 'url':
      return typeof value === 'string' && hostOf(value) !== null;
    case 'integer':
      return typeof value === 'number' && Number.isInteger(value) && withinBounds(value, field);
    case 'number':
      return typeof value === 'number' && Number.isFinite(value) && withinBounds(value, field);
    case 'string[]':
      return Array.isArray(value) && value.every((item) => typeof item === 'string');
  }
}

function withinBounds(value: number, field: FieldContract): boolean {
  if (field.min !== undefined && value < field.min) return false;
  if (field.max !== undefined && value > field.max) return false;
  return true;
}

/** A run that returned less than the contract's floor did not merely underperform. */
export function checkRowCount(rows: readonly Row[], contract: SourceContract): Finding[] {
  if (rows.length >= contract.minRows) return [];
  return [
    {
      code: 'empty_result',
      severity: 'error',
      field: null,
      message:
        rows.length === 0
          ? 'The run returned no rows at all.'
          : `The run returned ${rows.length} rows, below the contract floor of ${contract.minRows}.`,
      evidence: evidence({
        observed: `${rows.length} rows`,
        expected: `>= ${contract.minRows} rows`,
        affectedRows: rows.length,
        totalRows: rows.length,
      }),
    },
  ];
}

/**
 * Rows arrived, and not one of them carries a single contracted field.
 *
 * Reported as one systemic failure rather than as a separate empty-field
 * finding per column, because that is what it is: the collector located the
 * repeating items on the listing and extracted nothing from inside them. The
 * usual cause is a client-rendered page whose markup was read before the
 * content existed.
 *
 * The distinction is not cosmetic — it changes the repair. Four findings that
 * each say "find where this value now lives" send the healer hunting for four
 * selectors. One finding that says "you are matching containers but reading
 * nothing out of them" points at the actual defect.
 */
export function checkExtractionCollapse(
  rows: readonly Row[],
  contract: SourceContract,
  observedKeys: readonly string[] = [],
): Finding[] {
  if (rows.length === 0) return [];
  const fields = Object.keys(contract.fields);
  if (fields.length === 0) return [];

  const anyFilled = fields.some((name) => rows.some((row) => !isEmpty(row[name])));
  if (anyFilled) return [];

  return [
    {
      code: 'extraction_collapse',
      severity: 'error',
      field: null,
      message: `All ${fields.length} contracted fields are empty across all ${rows.length} rows: the collector is matching items but extracting nothing from them.`,
      evidence: evidence({
        observed: `0% filled on every field (${fields.join(', ')})`,
        expected: 'each field populated per the contract',
        // The keys the SOURCE rows carry are the most useful clue for a
        // repair, and they have to be passed in: by the time the oracle sees a
        // collapsed run its rows have been mapped to canonical names and are
        // empty objects, so their own keys say nothing.
        samples: observedKeys.slice(0, MAX_SAMPLES),
        affectedRows: rows.length,
        totalRows: rows.length,
      }),
    },
  ];
}

/**
 * Why a value failed its field contract.
 *
 * `valueMatchesType` folds two different failures into one boolean: a value of
 * the wrong type, and a value of the right type that falls outside the bounds
 * the contract sets. Reporting both as "not a valid string" is wrong in the way
 * that costs a reader trust — MIT publishes a course whose entire description is
 * `*Machine vision.`, and a finding calling that not a valid string, printed
 * directly above the string itself, reads as a checker that cannot be believed.
 *
 * A url that will not parse stays a type failure: "not a valid url" is exactly
 * what it is, however string-shaped it looks.
 */
function violationKind(value: unknown, field: FieldContract): 'type' | 'bounds' {
  switch (field.type) {
    case 'string':
      return typeof value === 'string' ? 'bounds' : 'type';
    case 'integer':
    case 'number':
      return typeof value === 'number' ? 'bounds' : 'type';
    case 'url':
    case 'string[]':
      return 'type';
  }
}

/** What the contract asked of a value that was the right type but out of range. */
function boundsWording(field: FieldContract): { message: string; expected: string } {
  if (field.type === 'string') {
    return {
      message: `shorter than the ${field.minLength} characters the contract requires`,
      expected: `every value at least ${field.minLength} characters`,
    };
  }
  const limits = [
    field.min === undefined ? null : `at least ${field.min}`,
    field.max === undefined ? null : `at most ${field.max}`,
  ].filter((part): part is string => part !== null);
  const range = limits.length === 0 ? 'within the contract range' : limits.join(' and ');
  return { message: `outside the range the contract allows`, expected: `every value ${range}` };
}

/**
 * Values that are present but the wrong shape, out of bounds, or unparseable.
 *
 * Split by reason rather than counted together, because the two lead a healer
 * somewhere different: a wrong type means the selector is reading the wrong
 * element, while a value that is merely too short usually means the page really
 * is that terse and the contract is the thing to argue with.
 */
export function checkSchema(rows: readonly Row[], contract: SourceContract): Finding[] {
  const findings: Finding[] = [];
  for (const [name, field] of Object.entries(contract.fields)) {
    const offenders = rows.filter((row) => !isEmpty(row[name]) && !valueMatchesType(row[name], field));
    if (offenders.length === 0) continue;

    for (const kind of ['type', 'bounds'] as const) {
      const group = offenders.filter((row) => violationKind(row[name], field) === kind);
      if (group.length === 0) continue;

      const bounds = boundsWording(field);
      findings.push({
        code: 'schema_violation',
        severity: defectSeverity(group.length, rows.length, field),
        field: name,
        message:
          kind === 'type'
            ? `${group.length} of ${rows.length} rows hold a '${name}' that is not a valid ${field.type}.`
            : `${group.length} of ${rows.length} rows hold a '${name}' ${bounds.message}.`,
        evidence: evidence({
          observed:
            kind === 'type' ? `${group.length} invalid values` : `${group.length} out-of-range values`,
          expected: kind === 'type' ? `every value a valid ${field.type}` : bounds.expected,
          samples: group.slice(0, MAX_SAMPLES).map((row) => sampleOf(row[name])),
          affectedRows: group.length,
          totalRows: rows.length,
        }),
      });
    }
  }
  return findings;
}

/** Fields the collector left empty more often than the contract allows. */
export function checkFillRate(rows: readonly Row[], contract: SourceContract): Finding[] {
  if (rows.length === 0) return [];
  const findings: Finding[] = [];
  for (const [name, field] of Object.entries(contract.fields)) {
    const filled = rows.filter((row) => !isEmpty(row[name])).length;
    const rate = filled / rows.length;
    if (rate >= field.minFillRate) continue;
    findings.push({
      code: 'low_fill_rate',
      severity: field.critical ? 'error' : 'warn',
      field: name,
      message: `'${name}' is empty in ${rows.length - filled} of ${rows.length} rows.`,
      evidence: evidence({
        observed: pct(rate),
        expected: `>= ${pct(field.minFillRate)}`,
        affectedRows: rows.length - filled,
        totalRows: rows.length,
      }),
    });
  }
  return findings;
}

/**
 * The silent-failure check.
 *
 * A field where one value dominates the column is usually not extracted data
 * at all — it is a constant that leaked in from the page template. The
 * motivating case is a licence: a site-wide notice in the footer gets picked
 * up instead of the per-resource licence, every row is populated, nothing is
 * null, and the output is confidently wrong. Nothing else in the pipeline
 * catches that, because by every other measure the run looks healthy.
 */
export function checkUniformity(rows: readonly Row[], contract: SourceContract): Finding[] {
  const findings: Finding[] = [];
  for (const [name, field] of Object.entries(contract.fields)) {
    if (field.maxUniformity >= 1) continue; // opted out in the contract, deliberately

    const values = rows.map((row) => row[name]).filter((value) => !isEmpty(value));
    if (values.length < MIN_ROWS_FOR_UNIFORMITY) continue;

    const counts = new Map<string, number>();
    for (const value of values) {
      const key = typeof value === 'string' ? value.trim() : JSON.stringify(value);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }

    const [topValue, topCount] = [...counts.entries()].reduce((best, entry) =>
      entry[1] > best[1] ? entry : best,
    );
    const share = topCount / values.length;
    if (share <= field.maxUniformity) continue;

    findings.push({
      code: 'template_constant',
      severity: field.critical ? 'error' : 'warn',
      field: name,
      message: `'${name}' holds the same value in ${topCount} of ${values.length} rows, which reads as a template constant rather than extracted data.`,
      evidence: evidence({
        observed: `${pct(share)} identical`,
        expected: `<= ${pct(field.maxUniformity)} identical`,
        samples: [sampleOf(topValue)],
        affectedRows: topCount,
        totalRows: rows.length,
      }),
    });
  }
  return findings;
}

/** Values that are page furniture rather than content. */
export function checkBoilerplate(rows: readonly Row[], contract: SourceContract): Finding[] {
  const findings: Finding[] = [];
  for (const [name, field] of Object.entries(contract.fields)) {
    if (field.type !== 'string' && field.type !== 'url') continue;
    const offenders = rows.filter((row) => {
      const value = row[name];
      return typeof value === 'string' && BOILERPLATE.some((pattern) => pattern.test(value.trim()));
    });
    if (offenders.length === 0) continue;
    findings.push({
      code: 'boilerplate_value',
      severity: defectSeverity(offenders.length, rows.length, field),
      field: name,
      message: `${offenders.length} of ${rows.length} rows captured page furniture in '${name}' instead of content.`,
      evidence: evidence({
        observed: `${offenders.length} boilerplate values`,
        expected: 'no loading, error or consent text',
        samples: offenders.slice(0, MAX_SAMPLES).map((row) => sampleOf(row[name])),
        affectedRows: offenders.length,
        totalRows: rows.length,
      }),
    });
  }
  return findings;
}

/**
 * URLs that left the source's own site. A listing page that starts yielding
 * advertiser or CDN links is broken in a way that still produces valid URLs,
 * so type checking alone will not notice.
 */
export function checkHost(rows: readonly Row[], contract: SourceContract): Finding[] {
  const findings: Finding[] = [];
  for (const [name, field] of Object.entries(contract.fields)) {
    if (field.type !== 'url' || field.sameHostAs === undefined) continue;
    const expectedHost = field.sameHostAs;
    const offenders = rows.filter((row) => {
      const value = row[name];
      if (typeof value !== 'string') return false;
      const host = hostOf(value);
      return host !== null && !isSameSite(host, expectedHost);
    });
    if (offenders.length === 0) continue;
    findings.push({
      code: 'foreign_host',
      severity: defectSeverity(offenders.length, rows.length, field),
      field: name,
      message: `${offenders.length} of ${rows.length} rows put a '${name}' outside ${expectedHost}.`,
      evidence: evidence({
        observed: `${offenders.length} off-site URLs`,
        expected: `every URL on ${expectedHost}`,
        samples: offenders.slice(0, MAX_SAMPLES).map((row) => sampleOf(row[name])),
        affectedRows: offenders.length,
        totalRows: rows.length,
      }),
    });
  }
  return findings;
}

/**
 * Values that pass their type check but not the shape the contract requires.
 *
 * This is the check that separates "is it a URL" from "is it the right URL".
 * A collector that builds every link with a duplicated identifier produces
 * rows that are valid, on-site, fully populated, and uniformly broken.
 */
export function checkPattern(rows: readonly Row[], contract: SourceContract): Finding[] {
  const findings: Finding[] = [];
  for (const [name, field] of Object.entries(contract.fields)) {
    if (field.matches === undefined) continue;

    let pattern: RegExp;
    try {
      pattern = new RegExp(field.matches);
    } catch {
      // A contract with an invalid regex must fail loudly rather than quietly
      // checking nothing, which would look identical to a healthy field.
      findings.push({
        code: 'pattern_mismatch',
        severity: 'error',
        field: name,
        message: `The contract for '${name}' contains an invalid regular expression.`,
        evidence: evidence({
          observed: field.matches,
          expected: 'a valid regular expression',
          totalRows: rows.length,
        }),
      });
      continue;
    }

    const offenders = rows.filter((row) => {
      const value = row[name];
      return typeof value === 'string' && value.trim() !== '' && !pattern.test(value);
    });
    if (offenders.length === 0) continue;

    findings.push({
      code: 'pattern_mismatch',
      severity: defectSeverity(offenders.length, rows.length, field),
      field: name,
      message: `${offenders.length} of ${rows.length} rows hold a '${name}' that is well formed but the wrong shape.`,
      evidence: evidence({
        observed: `${offenders.length} values off-pattern`,
        expected: `every value matching ${field.matches}`,
        samples: offenders.slice(0, MAX_SAMPLES).map((row) => sampleOf(row[name])),
        affectedRows: offenders.length,
        totalRows: rows.length,
      }),
    });
  }
  return findings;
}

/**
 * Compares this run's fill rates against the last healthy one. A field that
 * silently halves its fill rate is drifting toward failure even while it still
 * clears its contract floor, and catching it here is cheaper than catching it
 * after the page redesign completes.
 *
 * @param baseline Fill rates from the last run the oracle passed, keyed by
 *   field. Absent fields are skipped rather than treated as zero.
 */
export function checkDrift(
  fillRates: Readonly<Record<string, number>>,
  baseline: Readonly<Record<string, number>> | null,
  totalRows: number,
  tolerance = 0.25,
): Finding[] {
  if (baseline === null) return [];
  const findings: Finding[] = [];
  for (const [name, rate] of Object.entries(fillRates)) {
    const previous = baseline[name];
    if (previous === undefined) continue;
    const drop = previous - rate;
    if (drop <= tolerance) continue;
    findings.push({
      code: 'fill_rate_drift',
      severity: 'warn',
      field: name,
      message: `'${name}' fell from ${pct(previous)} to ${pct(rate)} filled since the last healthy run.`,
      evidence: evidence({
        observed: pct(rate),
        expected: `~${pct(previous)}`,
        affectedRows: Math.round(drop * totalRows),
        totalRows,
      }),
    });
  }
  return findings;
}
