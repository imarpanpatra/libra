import type { Licence } from './types.ts';

/**
 * Licence normalisation.
 *
 * Source pages state licences as prose, and the prose varies: "CC BY-SA 3.0",
 * "Creative Commons Attribution-ShareAlike", "Public domain in the USA",
 * "© 2024 All rights reserved". Libra maps that prose onto SPDX identifiers so
 * the UI can make a reuse claim.
 *
 * The governing rule everywhere below: **when in doubt, refuse.** An unmapped
 * licence resolves to `unknown` with `redistributable: false`, never to a
 * permissive guess. A learner acting on a wrong "you may reuse this" badge is
 * the harm this module is written to avoid.
 */

/** Creative Commons clause set, parsed from the licence code. */
interface CcClauses {
  attribution: boolean;
  nonCommercial: boolean;
  shareAlike: boolean;
  noDerivatives: boolean;
}

const CC_VERSION_FALLBACK = '4.0';

/**
 * A Creative Commons version, as licence prose actually prints it.
 *
 * The decimal is required and the major is confined to the versions that exist,
 * because the alternative is reading a number that is not a version at all.
 * This used to be `/(\d(?:\.\d)?)/` — the first digit anywhere in the string —
 * and PLOS prints its licence as:
 *
 *   "© 2012 Maire et al. This is an open-access article distributed under the
 *    terms of the Creative Commons Attribution License…"
 *
 * which yielded `CC-BY-2`, taken from the `2` of the copyright year. Not merely
 * the wrong version: `CC-BY-2` is not a valid SPDX identifier, and inventing one
 * from a year is exactly the guessing this module exists to refuse. Prose that
 * names no version now falls back to {@link CC_VERSION_FALLBACK}, which is a
 * declared default rather than a number scraped out of a sentence.
 */
const CC_VERSION_IN_PROSE = /\b([1-4]\.\d)\b/;

/** Matches `CC BY-NC-SA 4.0`, `cc-by-sa-3.0`, `CC BY 4.0 International`, etc. */
const CC_CODE = /\bcc[\s-]*((?:by|zero)(?:[\s-]*(?:nc|sa|nd))*)\b[\s-]*(\d(?:\.\d)?)?/i;

/**
 * Creative Commons deed URLs, e.g.
 * `https://creativecommons.org/licenses/by-nc-sa/4.0/`.
 *
 * Pages state their licence as a link at least as often as they state it in
 * words, and arXiv publishes `by/4.0` and `nonexclusive-distrib/1.0` as bare
 * path fragments. Both forms carry the clauses and the version, so both are
 * mapped rather than being written off as unrecognised.
 */
const CC_URL = /(?:creativecommons\.org\/(?:licenses|publicdomain)\/)?\b(by(?:-nc)?(?:-sa|-nd)?)\/(\d(?:\.\d)?)/i;

/** arXiv's own non-CC licence, which permits distribution but not derivatives. */
const ARXIV_NONEXCLUSIVE = /\bnonexclusive-distrib\b/i;

/** The CC0 and public-domain-mark deed URLs. */
const CC_PUBLIC_DOMAIN_URL = /creativecommons\.org\/publicdomain\/(zero|mark)\//i;

const CC0 = /\b(cc[\s-]*0|creative\s+commons\s+zero|public\s+domain\s+dedication)\b/i;

const PUBLIC_DOMAIN =
  /\b(public\s+domain|no\s+known\s+copyright|copyright\s+has\s+expired|out\s+of\s+copyright)\b/i;

const ALL_RIGHTS_RESERVED = /\ball\s+rights\s+reserved\b/i;

/**
 * Long-form Creative Commons names, mapped to their code form before parsing.
 * Ordered longest-first so `attribution-noncommercial-sharealike` is not
 * shortened to `attribution` by an earlier, shorter match.
 */
const CC_LONG_FORMS: ReadonlyArray<readonly [RegExp, string]> = [
  [/attribution[\s-]*no[\s-]*derivat\w*[\s-]*non[\s-]*commercial/i, 'BY-NC-ND'],
  [/attribution[\s-]*non[\s-]*commercial[\s-]*no[\s-]*derivat\w*/i, 'BY-NC-ND'],
  [/attribution[\s-]*non[\s-]*commercial[\s-]*share[\s-]*alike/i, 'BY-NC-SA'],
  [/attribution[\s-]*share[\s-]*alike/i, 'BY-SA'],
  [/attribution[\s-]*non[\s-]*commercial/i, 'BY-NC'],
  [/attribution[\s-]*no[\s-]*derivat\w*/i, 'BY-ND'],
  [/\battribution\b/i, 'BY'],
];

/** Non-CC licences seen on open educational material. */
const NAMED_LICENCES: ReadonlyArray<readonly [RegExp, string, boolean, boolean]> = [
  // pattern, spdx, redistributable, commercialUse
  [/\bgfdl\b|\bgnu\s+free\s+documentation\b/i, 'GFDL-1.3-or-later', true, true],
  [/\bmit\s+licen[cs]e\b/i, 'MIT', true, true],
  [/\bapache\s*2(\.0)?\b/i, 'Apache-2.0', true, true],
  [/\bbsd[\s-]*3[\s-]*clause\b/i, 'BSD-3-Clause', true, true],
  [/\bgpl[\s-]*v?3\b/i, 'GPL-3.0-or-later', true, true],
];

function unknownLicence(raw: string, itemLevel: boolean): Licence {
  return {
    kind: 'unknown',
    spdx: null,
    raw,
    label: raw.trim() === '' ? 'No licence stated' : 'Licence not recognised',
    redistributable: false,
    commercialUse: false,
    itemLevel,
  };
}

function parseCcClauses(code: string): CcClauses {
  const parts = code
    .toLowerCase()
    .split(/[\s-]+/)
    .filter(Boolean);
  return {
    attribution: parts.includes('by'),
    nonCommercial: parts.includes('nc'),
    shareAlike: parts.includes('sa'),
    noDerivatives: parts.includes('nd'),
  };
}

function ccSpdxId(clauses: CcClauses, version: string): string {
  const suffix = [
    clauses.attribution ? 'BY' : null,
    clauses.nonCommercial ? 'NC' : null,
    clauses.noDerivatives ? 'ND' : clauses.shareAlike ? 'SA' : null,
  ]
    .filter((part): part is string => part !== null)
    .join('-');
  return `CC-${suffix}-${version}`;
}

function ccLabel(clauses: CcClauses, version: string): string {
  const words = [
    clauses.attribution ? 'Attribution' : null,
    clauses.nonCommercial ? 'NonCommercial' : null,
    clauses.noDerivatives ? 'NoDerivatives' : null,
    clauses.shareAlike ? 'ShareAlike' : null,
  ].filter((word): word is string => word !== null);
  return `Creative Commons ${words.join('-')} ${version}`;
}

/**
 * Rewrites long-form Creative Commons prose into its code form so a single
 * parser handles both spellings. Returns the input unchanged when it already
 * looks like a code, or when no long form matches.
 */
function toCcCodeForm(text: string): string {
  if (CC_CODE.test(text)) return text;
  for (const [pattern, code] of CC_LONG_FORMS) {
    if (pattern.test(text)) {
      const version = CC_VERSION_IN_PROSE.exec(text)?.[1] ?? CC_VERSION_FALLBACK;
      return `CC ${code} ${version}`;
    }
  }
  return text;
}

/**
 * Maps a licence string as printed on a source page onto a structured
 * {@link Licence}.
 *
 * @param raw        Licence text exactly as extracted. Empty is valid input
 *                   and yields an `unknown` licence.
 * @param itemLevel  True when the string was read from the resource itself,
 *                   false when it was inherited from a site-wide statement.
 *                   The oracle uses this to catch footer licences leaking into
 *                   item records.
 */
export function normaliseLicence(raw: string, itemLevel: boolean): Licence {
  const text = raw.replace(/\s+/g, ' ').trim();
  if (text === '') return unknownLicence(raw, itemLevel);

  // Order matters. "All rights reserved" is checked first because pages often
  // print it alongside a CC badge for unrelated site furniture, and the
  // restrictive reading is the safe one.
  if (ALL_RIGHTS_RESERVED.test(text)) {
    return {
      kind: 'unknown',
      spdx: null,
      raw,
      label: 'All rights reserved',
      redistributable: false,
      commercialUse: false,
      itemLevel,
    };
  }

  if (CC_PUBLIC_DOMAIN_URL.test(text)) {
    return {
      kind: 'public-domain',
      spdx: null,
      raw,
      label: 'Public domain (Creative Commons deed)',
      redistributable: true,
      commercialUse: true,
      itemLevel,
    };
  }

  // A deed URL or bare `by-nc-sa/4.0` fragment, checked before the prose
  // parser because the slash-separated form has no `cc` prefix to key on.
  const urlMatch = CC_URL.exec(text);
  if (urlMatch?.[1] !== undefined && urlMatch[2] !== undefined) {
    const clauses = parseCcClauses(urlMatch[1].replace(/-/g, ' '));
    const version = urlMatch[2];
    return {
      kind: 'spdx',
      spdx: ccSpdxId(clauses, version),
      raw,
      label: ccLabel(clauses, version),
      redistributable: true,
      commercialUse: !clauses.nonCommercial,
      itemLevel,
    };
  }

  if (ARXIV_NONEXCLUSIVE.test(text)) {
    return {
      kind: 'unknown',
      spdx: null,
      raw,
      label: 'arXiv non-exclusive licence',
      // The author grants arXiv a distribution licence and nothing more; a
      // reader gets no redistribution right, so no reuse claim is made.
      redistributable: false,
      commercialUse: false,
      itemLevel,
    };
  }

  if (CC0.test(text)) {
    return {
      kind: 'spdx',
      spdx: 'CC0-1.0',
      raw,
      label: 'Creative Commons Zero 1.0',
      redistributable: true,
      commercialUse: true,
      itemLevel,
    };
  }

  if (PUBLIC_DOMAIN.test(text)) {
    return {
      kind: 'public-domain',
      spdx: null,
      raw,
      label: 'Public domain',
      redistributable: true,
      commercialUse: true,
      itemLevel,
    };
  }

  const ccMatch = CC_CODE.exec(toCcCodeForm(text));
  if (ccMatch?.[1] !== undefined) {
    const clauses = parseCcClauses(ccMatch[1]);
    // A CC licence without the BY clause has not existed since version 4.0.
    // Reading one means the extraction is wrong, so refuse rather than invent.
    if (!clauses.attribution) return unknownLicence(raw, itemLevel);
    const version = ccMatch[2] ?? CC_VERSION_FALLBACK;
    return {
      kind: 'spdx',
      spdx: ccSpdxId(clauses, version),
      raw,
      label: ccLabel(clauses, version),
      // Every CC licence permits redistribution; ND restricts derivatives, not
      // sharing, and NC restricts the purpose, not the act.
      redistributable: true,
      commercialUse: !clauses.nonCommercial,
      itemLevel,
    };
  }

  for (const [pattern, spdx, redistributable, commercialUse] of NAMED_LICENCES) {
    if (pattern.test(text)) {
      return { kind: 'spdx', spdx, raw, label: spdx, redistributable, commercialUse, itemLevel };
    }
  }

  return unknownLicence(raw, itemLevel);
}

/**
 * Whether Libra will show a "safe to reuse" badge. Deliberately stricter than
 * `redistributable`: a licence inherited from a site footer has not been shown
 * to apply to the individual resource, so it never earns the badge.
 */
export function isReuseSafe(licence: Licence): boolean {
  return licence.redistributable && licence.itemLevel;
}
