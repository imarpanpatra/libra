import type { Finding, OracleReport } from './findings.ts';

/**
 * Turning findings into a heal prompt.
 *
 * `bdata scraper heal` takes free text describing what broke, capped at 1000
 * characters. The quality of that text decides the quality of the fix, so
 * Libra never sends a generic "the scraper is broken". Every prompt states the
 * field, the symptom, the measured numbers and up to three real offending
 * values, because a healer that can see `Loading…` in the title column knows
 * to wait for content, while one told only "titles are wrong" has to guess.
 *
 * The character budget is spent deliberately: errors before warnings, and
 * within errors, the findings affecting the most rows first.
 */

/** Hard limit imposed by `bdata scraper heal <collector_id> <prompt>`. */
export const MAX_HEAL_PROMPT_CHARS = 1000;

export interface HealPrompt {
  text: string;
  /** Findings that fitted inside the character budget. */
  included: Finding[];
  /** Findings dropped for space. Recorded so the console can show the gap. */
  omitted: Finding[];
}

/**
 * Instruction phrasing per finding code. These read as repair directions
 * rather than descriptions, because the healer acts on them.
 */
function instructionFor(finding: Finding): string {
  const field = finding.field ?? 'output';
  const { observed, expected, samples, affectedRows, totalRows } = finding.evidence;
  const shown = samples.length > 0 ? ` Examples: ${samples.map((s) => `"${s}"`).join(', ')}.` : '';

  switch (finding.code) {
    case 'empty_result':
      return `The run returns ${observed} (expected ${expected}). The selector that locates result items on the listing page no longer matches — re-locate the repeating item container and re-extract every field from it.`;
    case 'extraction_collapse': {
      const keys =
        samples.length === 0 ? '' : ` The only keys it returns are ${samples.join(', ')}.`;
      return `The scraper returns ${totalRows} rows in which every requested field is empty.${keys} It is matching the repeating result containers but reading nothing out of them. The listing is client-rendered, so wait for the result cards to render, then extract each field from within an individual card rather than from the page.`;
    }
    case 'schema_violation':
      return `Field "${field}" holds values of the wrong shape in ${affectedRows}/${totalRows} rows (${expected}).${shown} Select the correct element and coerce the value before output.`;
    case 'low_fill_rate':
      return `Field "${field}" is empty in ${affectedRows}/${totalRows} rows (${observed} filled, expected ${expected}). Find where that value now lives on the page and extract it again.`;
    case 'template_constant':
      // The "if it is a link" clause is not decoration. Both real cases this
      // check has caught were link labels rather than values: arXiv returned
      // "view license" and MIT OpenCourseWare returned "Creative Commons
      // License", and in both the actual licence was the href beside the text.
      return `Field "${field}" returns the identical value in ${affectedRows}/${totalRows} rows, so it is reading a page-level constant rather than the per-item value.${shown} Scope the selector inside the individual item, not the page header or footer. If the value is rendered as a link, take the link target rather than its text, since the text is often a fixed label.`;
    case 'boilerplate_value':
      return `Field "${field}" captured page furniture instead of content in ${affectedRows}/${totalRows} rows.${shown} Wait for the real content to render and select the content node.`;
    case 'foreign_host':
      return `Field "${field}" returns URLs off the source site in ${affectedRows}/${totalRows} rows (${expected}).${shown} Resolve relative links against the page URL and skip outbound links.`;
    case 'pattern_mismatch':
      return `Field "${field}" is well formed but the wrong shape in ${affectedRows}/${totalRows} rows (${expected}).${shown} Build the value from the page's own canonical identifier instead of concatenating a prefix.`;
    case 'fill_rate_drift':
      return `Field "${field}" dropped from ${expected} to ${observed} filled since the last healthy run. Re-check its selector before it fails outright.`;
  }
}

/** Errors first; within a severity, whatever affects the most rows first. */
function byRepairPriority(a: Finding, b: Finding): number {
  if (a.severity !== b.severity) return a.severity === 'error' ? -1 : 1;
  return b.evidence.affectedRows - a.evidence.affectedRows;
}

/**
 * Builds a heal prompt from an oracle report.
 *
 * @param report      A failing report. Passing a clean one yields an empty
 *                    prompt and no included findings, so callers can guard on
 *                    `included.length` rather than on the verdict.
 * @param sourceName  Human name of the source, e.g. "OpenStax".
 * @param maxChars    Character budget. Defaults to the CLI's own limit.
 *
 * @returns A prompt within budget, plus the findings that did and did not fit.
 */
export function buildHealPrompt(
  report: OracleReport,
  sourceName: string,
  maxChars: number = MAX_HEAL_PROMPT_CHARS,
): HealPrompt {
  const actionable = report.findings
    .filter((finding) => finding.severity === 'error')
    .sort(byRepairPriority);

  if (actionable.length === 0) return { text: '', included: [], omitted: [] };

  const header = `The ${sourceName} scraper is producing bad output. Fix the extraction so the checks below pass. `;
  const included: Finding[] = [];
  const omitted: Finding[] = [];
  let text = header;

  for (const finding of actionable) {
    const numbered = `${included.length + 1}) ${instructionFor(finding)} `;
    if (text.length + numbered.length > maxChars) {
      omitted.push(finding);
      continue;
    }
    text += numbered;
    included.push(finding);
  }

  // A single finding whose instruction alone overflows the budget still has to
  // be sent — an empty prompt heals nothing — so it is truncated at a word
  // boundary rather than dropped.
  if (included.length === 0) {
    const first = actionable[0] as Finding;
    const room = maxChars - header.length;
    const instruction = instructionFor(first);
    const cut = instruction.slice(0, room);
    text = header + cut.slice(0, Math.max(cut.lastIndexOf(' '), 0)).trim();
    included.push(first);
    omitted.splice(omitted.indexOf(first), 1);
  }

  return { text: text.trimEnd(), included, omitted };
}
