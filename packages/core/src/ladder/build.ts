import { isReuseSafe } from '../model/licence.ts';
import { RUNGS, type Resource, type Rung } from '../model/types.ts';

/**
 * Assembling a ladder.
 *
 * A ladder is not a ranked list of search results — it is one climb, with at
 * most a few options per rung. A learner facing forty results at every level
 * is back where they started, so the ranking here exists to *discard*, not to
 * order a long page.
 */

export interface LadderRung {
  rung: Rung;
  label: string;
  blurb: string;
  resources: Resource[];
  /** True when no source returned anything for this rung. */
  empty: boolean;
}

export interface Ladder {
  topic: string;
  rungs: LadderRung[];
  /** Share of the five rungs that have at least one resource. */
  coverage: number;
  /** Sources that contributed, for the provenance strip in the UI. */
  contributingSources: string[];
}

export interface RungDefinition {
  id: Rung;
  label: string;
  blurb: string;
}

export interface BuildLadderOptions {
  topic: string;
  definitions: readonly RungDefinition[];
  /** Maximum resources shown per rung. */
  perRung?: number;
}

/**
 * Scoring weights.
 *
 * Relevance dominates, because a beautifully licensed resource about the wrong
 * topic is useless. Reuse safety comes next: between two comparable resources,
 * Libra prefers the one a learner may legally keep and share, which is the
 * whole reason licence is extracted at all.
 */
const WEIGHTS = {
  titleRelevance: 5,
  summaryRelevance: 2,
  reuseSafe: 1.5,
  hasSummary: 0.75,
  recency: 0.5,
} as const;

function tokenise(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length > 2);
}

/**
 * Shortest token treated as a stem. Below this, prefix matching does more harm
 * than good — "art" would match "article".
 */
const MIN_STEM_LENGTH = 4;

/**
 * Credit given for an inflected match relative to an exact one.
 *
 * Prefix matching earns partial credit, not full, and the difference decides
 * real rankings. Searching "fourier transform" against MIT's catalogue, "IT and
 * Business Transformation" matches `transform` only by inflection while "Topics
 * in Fourier Analysis" matches `fourier` exactly. Scored equally, the business
 * course wins on other factors and lands on the University rung. Scored as
 * weaker evidence, the Fourier course wins — which is the right answer.
 */
const INFLECTED_MATCH_CREDIT = 0.5;

/**
 * How well one topic token is matched anywhere in `text`.
 *
 * @returns 1 for an exact token match, {@link INFLECTED_MATCH_CREDIT} for a
 *   prefix match on tokens of at least {@link MIN_STEM_LENGTH} characters, and
 *   0 otherwise. Prefix matching exists because exact matching alone drops
 *   "transforms" and "transformation" that a learner genuinely wants; the
 *   partial credit exists because it also lets in things they do not.
 */
function tokenMatchScore(topicToken: string, textTokens: readonly string[]): number {
  if (textTokens.includes(topicToken)) return 1;

  const inflected = textTokens.some((textToken) => {
    const [shorter, longer] =
      topicToken.length <= textToken.length ? [topicToken, textToken] : [textToken, topicToken];
    return shorter.length >= MIN_STEM_LENGTH && longer.startsWith(shorter);
  });
  return inflected ? INFLECTED_MATCH_CREDIT : 0;
}

/** How much of the topic `text` covers, in 0..1. */
export function relevance(topic: string, text: string): number {
  const topicTokens = [...new Set(tokenise(topic))];
  if (topicTokens.length === 0) return 0;
  const textTokens = tokenise(text);
  const score = topicTokens.reduce(
    (total, topicToken) => total + tokenMatchScore(topicToken, textTokens),
    0,
  );
  return score / topicTokens.length;
}

/**
 * Recency, normalised to 0..1 over a twenty-year window.
 *
 * Applied to every rung but it matters most on `survey`, where a ten-year-old
 * review of a moving field is actively misleading. A resource with no stated
 * year scores neutral rather than zero — most textbook chapters do not print
 * one, and punishing them for it would push every rung toward preprints.
 */
export function recencyScore(year: number | null, now: number): number {
  if (year === null) return 0.5;
  const age = now - year;
  if (age <= 0) return 1;
  if (age >= 20) return 0;
  return 1 - age / 20;
}

export function scoreResource(resource: Resource, topic: string, currentYear: number): number {
  return (
    WEIGHTS.titleRelevance * relevance(topic, resource.title) +
    WEIGHTS.summaryRelevance * relevance(topic, resource.summary) +
    WEIGHTS.reuseSafe * (isReuseSafe(resource.licence) ? 1 : 0) +
    WEIGHTS.hasSummary * (resource.summary === '' ? 0 : 1) +
    WEIGHTS.recency * recencyScore(resource.year, currentYear)
  );
}

/**
 * Keeps at most one resource per source within a rung.
 *
 * Without this a rung fills up with five OpenStax chapters from the same book,
 * which is a worse climb than one chapter plus one lecture note plus one
 * video. Applied before truncation so variety survives the cut.
 */
function preferDistinctSources(resources: readonly Resource[], limit: number): Resource[] {
  const chosen: Resource[] = [];
  const usedSources = new Set<string>();

  for (const resource of resources) {
    if (usedSources.has(resource.sourceId)) continue;
    chosen.push(resource);
    usedSources.add(resource.sourceId);
    if (chosen.length === limit) return chosen;
  }
  // Backfill from what was skipped, still in score order.
  for (const resource of resources) {
    if (chosen.includes(resource)) continue;
    chosen.push(resource);
    if (chosen.length === limit) break;
  }
  return chosen;
}

/**
 * Groups resources into the five rungs and ranks each rung independently.
 *
 * @param currentYear Injected rather than read from the clock so the ranking
 *   is deterministic and testable.
 */
export function buildLadder(
  resources: readonly Resource[],
  options: BuildLadderOptions,
  currentYear: number,
): Ladder {
  const perRung = options.perRung ?? 3;
  const needle = options.topic.trim().toLowerCase();
  const byRung = new Map<Rung, Resource[]>(RUNGS.map((rung) => [rung, []]));

  for (const resource of resources) {
    byRung.get(resource.rung)?.push(resource);
  }

  const rungs: LadderRung[] = options.definitions.map((definition) => {
    const candidates = (byRung.get(definition.id) ?? [])
      // Topic overlap is a gate, not a score component. A resource about
      // something else entirely still earns points for a clean licence and a
      // recent year, so filtering on the total would let it through.
      //
      // A resource collected *for* this topic passes without needing to say so
      // in its own text. The collector was asked the question, so the answer is
      // on topic by construction — and requiring the word as well threw away
      // almost everything from the sources that return no summary. Five topics
      // sat at one filled rung out of five for this reason, and a PLOS paper
      // titled "Genomic regions of current low hybridisation" was excluded from
      // the genetics ladder for not containing the word "genetics".
      .filter(
        (resource) =>
          resource.provenance.topic.trim().toLowerCase() === needle ||
          relevance(options.topic, resource.title) > 0 ||
          relevance(options.topic, resource.summary) > 0,
      )
      .map((resource) => ({ resource, score: scoreResource(resource, options.topic, currentYear) }))
      .sort((a, b) => b.score - a.score)
      .map((entry) => entry.resource);

    const selected = preferDistinctSources(candidates, perRung);
    return {
      rung: definition.id,
      label: definition.label,
      blurb: definition.blurb,
      resources: selected,
      empty: selected.length === 0,
    };
  });

  const filled = rungs.filter((rung) => !rung.empty).length;
  const contributingSources = [
    ...new Set(rungs.flatMap((rung) => rung.resources.map((resource) => resource.sourceId))),
  ].sort();

  return {
    topic: options.topic,
    rungs,
    coverage: rungs.length === 0 ? 0 : filled / rungs.length,
    contributingSources,
  };
}
