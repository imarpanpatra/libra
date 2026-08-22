import { z } from 'zod';
import { parse as parseYaml } from 'yaml';

/**
 * Extraction contracts.
 *
 * A contract is the promise a collector makes about its output: which fields
 * exist, what they hold, and how often they are allowed to be missing. The
 * oracle checks reality against the contract, and the difference between the
 * two is what gets written into a heal prompt.
 *
 * Contracts live in `contracts/<source-id>.yaml` so they are reviewable in a
 * pull request, not buried in code.
 */

/** Value shapes the oracle knows how to check. */
export const FIELD_TYPES = ['string', 'url', 'integer', 'number', 'string[]'] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

/**
 * `maxUniformity` is the share of rows allowed to hold the single most common
 * value before the field is treated as a template constant rather than
 * extracted data. Set it to 1 to opt a field out — legitimate for a source
 * where every item genuinely carries the same value, such as Project
 * Gutenberg, where everything is public domain. Opting out is deliberate and
 * visible in review; that is the point of putting it in the contract.
 */
export const fieldContractSchema = z
  .object({
    type: z.enum(FIELD_TYPES),
    /** Minimum share of rows that must hold a non-empty value. */
    minFillRate: z.number().min(0).max(1).default(0.9),
    maxUniformity: z.number().min(0).max(1).default(0.9),
    /** Minimum string length, for `string` and `url` fields. */
    minLength: z.number().int().min(0).default(1),
    /** Inclusive numeric bounds, for `integer` and `number` fields. */
    min: z.number().optional(),
    max: z.number().optional(),
    /** `url` fields must resolve to this registrable host, or a subdomain. */
    sameHostAs: z.string().optional(),
    /**
     * Regular expression every non-empty value must match.
     *
     * Catches the failure a type check cannot see: a value that is a perfectly
     * valid URL, on the right host, and still wrong. An arXiv collector once
     * returned `https://arxiv.org/abs/arXiv:2608.16361` — well formed, right
     * site, and a 404 for every row.
     */
    matches: z.string().optional(),
    /**
     * Share of rows allowed to fail a per-row check before the finding is
     * escalated from a warning to an error.
     *
     * Real sites have odd rows. Five malformed summaries in three hundred is
     * noise, and treating it as breakage would trigger a heal that costs money
     * and fifteen minutes to fix nothing. Defects below this rate are still
     * reported — they are never hidden — just not treated as a broken scraper.
     */
    maxViolationRate: z.number().min(0).max(1).default(0.02),
    /** A failure here fails the whole run rather than merely warning. */
    critical: z.boolean().default(true),
  })
  .strict();

export type FieldContract = z.infer<typeof fieldContractSchema>;

export const sourceContractSchema = z
  .object({
    /** Must match a source id in `sources.yaml`. */
    source: z.string().min(1),
    /** A healthy run returns at least this many rows. Below it, something broke. */
    minRows: z.number().int().min(1).default(1),
    fields: z.record(fieldContractSchema).refine((f) => Object.keys(f).length > 0, {
      message: 'a contract with no fields checks nothing',
    }),
  })
  .strict();

export type SourceContract = z.infer<typeof sourceContractSchema>;

/**
 * Parses a contract from YAML text.
 *
 * @throws {z.ZodError} when the document does not describe a valid contract.
 *   Failing loudly at load time is intentional: a malformed contract that
 *   silently checked nothing would let a broken collector pass.
 */
export function parseContract(yamlText: string): SourceContract {
  return sourceContractSchema.parse(parseYaml(yamlText));
}
