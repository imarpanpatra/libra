import type { Rung, Source } from '../model/types.ts';

/**
 * Choosing a rung for a row.
 *
 * Most sources sit on one rung: an OpenStax chapter is undergraduate material
 * whatever it is about. Two do not, and guessing wrong there is the difference
 * between a useful climb and a confusing one:
 *
 * - arXiv carries both `survey` (a review that maps a field) and `seminal`
 *   (the primary result itself). The distinction is legible in the title and
 *   abstract, because review papers announce themselves.
 * - Project Gutenberg carries public-domain textbooks alongside the historical
 *   works a field is built on, and the year separates them well enough.
 *
 * Everything else falls through to the source's declared `primary_rung`.
 */

/** Review papers say so, in the title far more often than not. */
const REVIEW_LANGUAGE =
  /\b(survey|review|tutorial|overview|introduction to|a primer|lecture notes on|state of the art)\b/i;

export interface ClassifyInput {
  title: string;
  summary: string;
  year: number | null;
  /** Author strings as extracted. Gutenberg carries lifespans inside them. */
  authors?: readonly string[];
}

/**
 * Latest author death year that still reads as a historical primary source.
 *
 * A rough line, and deliberately so — it separates Newton and Poincaré from a
 * twentieth-century teaching text, which is all the seminal rung needs.
 */
const HISTORICAL_BEFORE = 1940;

/**
 * Reads an author's death year out of a Gutenberg author string.
 *
 * Gutenberg formats authors as `Poincaré, Henri, 1854-1912`, so the lifespan
 * is right there. This matters because Gutenberg's own date field is the
 * *digitisation* date — 2011, 2013 — and says nothing about when a work was
 * written. Using it to judge whether something is a primary source, as an
 * earlier version of this file did, was simply wrong.
 *
 * @returns The latest death year found across all authors, or null when none
 *   states one. Living or undated authors yield null rather than a guess.
 */
export function latestAuthorDeathYear(authors: readonly string[] = []): number | null {
  let latest: number | null = null;
  for (const author of authors) {
    // `1854-1912`, and `1854-19` where the record is truncated.
    const match = /\b(1[0-9]{3}|20[0-9]{2})\s*-\s*(1[0-9]{3}|20[0-9]{2})\b/.exec(author);
    if (match?.[2] === undefined) continue;
    const death = Number(match[2]);
    if (latest === null || death > latest) latest = death;
  }
  return latest;
}

/**
 * Picks the rung a row belongs on.
 *
 * @param source The source declaration, whose `primary_rung` is the fallback.
 * @returns A rung the source actually declares. A classifier that returned a
 *   rung outside `source.rungs` would put a preprint on the school rung, so
 *   the result is constrained to what the source claims to cover.
 */
export function classifyRung(source: Source, input: ClassifyInput): Rung {
  const proposed = propose(source, input);
  return source.rungs.includes(proposed) ? proposed : source.primary_rung;
}

function propose(source: Source, input: ClassifyInput): Rung {
  switch (source.id) {
    case 'arxiv':
      return REVIEW_LANGUAGE.test(input.title) || REVIEW_LANGUAGE.test(input.summary)
        ? 'survey'
        : 'seminal';
    case 'project-gutenberg': {
      // Judged by when the author died, not by the row's `year`, which is the
      // date Gutenberg digitised the book. A work by someone dead before the
      // war is a historical primary source; everything else in the archive
      // reads as a teaching text. An author with no stated lifespan falls
      // through to undergraduate rather than being guessed onto the seminal
      // rung, where a wrong answer is far more visible.
      const death = latestAuthorDeathYear(input.authors);
      return death !== null && death < HISTORICAL_BEFORE ? 'seminal' : 'undergraduate';
    }
    default:
      return source.primary_rung;
  }
}
