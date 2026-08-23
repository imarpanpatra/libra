import { z } from 'zod';

/**
 * The five rungs of a Libra ladder, ordered from "assumes nothing" to
 * "assumes the field". Order matters: the UI renders the climb in this
 * sequence and `compareRungs` relies on the index.
 */
export const RUNGS = ['school', 'undergraduate', 'university', 'survey', 'seminal'] as const;

export type Rung = (typeof RUNGS)[number];

export const rungSchema = z.enum(RUNGS);

/** Ascending difficulty order. Negative when `a` is the easier rung. */
export function compareRungs(a: Rung, b: Rung): number {
  return RUNGS.indexOf(a) - RUNGS.indexOf(b);
}

/**
 * What a learner is actually getting. Kept deliberately coarse — a finer
 * taxonomy would be guesswork from a listing page, and a wrong badge is
 * worse than an honest broad one.
 */
export const RESOURCE_FORMATS = [
  'video',
  'article',
  'textbook',
  'course',
  'lecture-notes',
  'problem-set',
  'paper',
  'book',
  'unknown',
] as const;

export type ResourceFormat = (typeof RESOURCE_FORMATS)[number];

export const resourceFormatSchema = z.enum(RESOURCE_FORMATS);

/**
 * Where a value came from, carried on every record Libra shows.
 *
 * This is not audit garnish: the UI renders it, because a learner deciding
 * whether they may reuse a resource needs to see the page the licence was
 * read from, and a judge needs to see the Collector ID that produced it.
 */
export const provenanceSchema = z.object({
  /** Bright Data Collector ID (`c_...`) that produced this row. */
  collectorId: z.string().regex(/^c_[a-z0-9]+$/i, 'expected a Bright Data collector id (c_...)'),
  /** Snapshot / collection id (`j_...`) of the specific run, when known. */
  snapshotId: z.string().nullable(),
  /**
   * The topic the collector was asked for.
   *
   * Recorded because it is the only honest answer to "is this resource about
   * what I searched for". The ladder used to decide that by looking for the
   * topic's words in the title, which quietly discarded every row from a source
   * that returns no summary — a PLOS paper called "Genomic regions of current
   * low hybridisation" is unmistakably genetics and contains none of the word.
   * A row is relevant because of the question that produced it, not because of
   * the words it happens to use.
   */
  topic: z.string().min(1),
  /** Exact page the row was extracted from. */
  sourceUrl: z.string().url(),
  /** ISO-8601 instant the run completed. */
  collectedAt: z.string().datetime(),
  /** Scraper template version the row came from: `production` or `dev`. */
  templateVersion: z.enum(['production', 'dev']),
});

export type Provenance = z.infer<typeof provenanceSchema>;

/**
 * A normalised licence.
 *
 * `kind` carries the distinction that a nullable `spdx` alone would blur:
 * a public-domain work has no SPDX identifier but is maximally reusable,
 * whereas an unmappable licence string also has no identifier and must be
 * treated as reuse-forbidden. Collapsing those two into "spdx is null" is
 * exactly how a tool ends up telling someone they may redistribute something
 * they may not — the one failure mode this project exists to prevent.
 */
export const licenceSchema = z.object({
  kind: z.enum(['spdx', 'public-domain', 'unknown']),
  /** SPDX identifier, e.g. `CC-BY-4.0`. Null unless `kind` is `spdx`. */
  spdx: z.string().nullable(),
  /** The licence text exactly as it appeared on the page. */
  raw: z.string(),
  /** Canonical human label, e.g. "Creative Commons Attribution 4.0". */
  label: z.string(),
  /** Whether the licence permits redistribution without further permission. */
  redistributable: z.boolean(),
  /** Whether commercial reuse is permitted. */
  commercialUse: z.boolean(),
  /** True when read from the resource itself, false when inherited from the site. */
  itemLevel: z.boolean(),
});

export type Licence = z.infer<typeof licenceSchema>;

/** One rung-eligible item on a ladder. */
export const resourceSchema = z.object({
  id: z.string().min(1),
  sourceId: z.string().min(1),
  rung: rungSchema,
  title: z.string().min(1),
  url: z.string().url(),
  format: resourceFormatSchema,
  /** One-paragraph description as published. Empty string when absent. */
  summary: z.string(),
  /** Bibliographic credit. Empty for institutional material. */
  authors: z.array(z.string()),
  /** Publication year, when the page states one. */
  year: z.number().int().min(1400).max(2100).nullable(),
  /** Reading/watching time in minutes, when the page states one. */
  estimatedMinutes: z.number().int().positive().nullable(),
  licence: licenceSchema,
  provenance: provenanceSchema,
});

export type Resource = z.infer<typeof resourceSchema>;

/** A source declaration from `sources.yaml`. */
export const eligibilitySchema = z.object({
  public: z.literal(true),
  government: z.literal(false),
  requires_login: z.literal(false),
  paywalled: z.literal(false),
  personal_data: z.literal(false),
  robots_reviewed: z.boolean(),
  justification: z.string().min(40, 'eligibility justification must be a real sentence'),
});

export const sourceSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  homepage: z.string().url(),
  operator: z.string().min(1),
  rungs: z.array(rungSchema).min(1),
  search_url: z.string().includes('{query}', {
    message: 'search_url must contain a {query} placeholder',
  }),
  /**
   * Rung a resource from this source lands on unless a per-source classifier
   * says otherwise. Sources spanning several rungs — arXiv covers both
   * `survey` and `seminal` — declare their fallback here and refine per row.
   */
  primary_rung: rungSchema,
  /** Format assumed when a listing does not state one. */
  default_format: resourceFormatSchema,
  /**
   * Whether the licence is stated per resource or once for the whole site.
   * Wikibooks licenses everything CC BY-SA site-wide, so a licence read there
   * has not been shown to apply to the individual page and never earns a
   * reuse badge. Declared rather than inferred, because getting it wrong means
   * making a reuse claim Libra cannot support.
   */
  licence_item_level: z.boolean(),
  /**
   * True for a source Libra authored to break on purpose.
   *
   * Declared rather than inferred, because the landing page counts the sites it
   * reads and a test fixture is not one of them. Inferring it from the id or
   * from wording in `operator` would be a string match that silently miscounts
   * the moment either is edited.
   */
  fixture: z.boolean().default(false),
  scraper: z.object({
    type: z.enum(['pdp', 'discovery', 'discovery_pdp', 'search', 'sitemap']),
    collector_id: z.string().nullable(),
  }),
  eligibility: eligibilitySchema,
});

export type Source = z.infer<typeof sourceSchema>;

export const rungDefinitionSchema = z.object({
  id: rungSchema,
  label: z.string().min(1),
  blurb: z.string().min(1),
});

export const sourceRegistrySchema = z.object({
  version: z.literal(1),
  rungs: z.array(rungDefinitionSchema).length(RUNGS.length),
  sources: z.array(sourceSchema).min(1),
  excluded: z.array(z.object({ id: z.string(), reason: z.string().min(20) })).default([]),
});

export type SourceRegistry = z.infer<typeof sourceRegistrySchema>;
