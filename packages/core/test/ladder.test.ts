import { describe, expect, it } from 'vitest';
import { buildLadder, recencyScore, relevance } from '../src/ladder/build.ts';
import { classifyRung, latestAuthorDeathYear } from '../src/ladder/classify.ts';
import {
  inferFormat,
  parseMinutes,
  parseYear,
  stripTrailingByline,
  toResource,
} from '../src/ladder/normalise.ts';
import type { Provenance, Resource, Rung } from '../src/model/types.ts';

const provenance: Provenance = {
  collectorId: 'c_abc123',
  snapshotId: 'j_xyz789',
  topic: 'fourier transform',
  sourceUrl: 'https://openstax.org/search?q=fourier',
  collectedAt: '2026-08-22T10:00:00.000Z',
  templateVersion: 'production',
};

const DEFINITIONS = [
  { id: 'school' as Rung, label: 'School', blurb: 'a' },
  { id: 'undergraduate' as Rung, label: 'Undergraduate', blurb: 'b' },
  { id: 'university' as Rung, label: 'University', blurb: 'c' },
  { id: 'survey' as Rung, label: 'Survey', blurb: 'd' },
  { id: 'seminal' as Rung, label: 'Seminal', blurb: 'e' },
];

function resource(overrides: Partial<Resource> & Pick<Resource, 'id' | 'rung'>): Resource {
  return {
    sourceId: 'openstax',
    title: 'The Fourier transform',
    url: `https://openstax.org/${overrides.id}`,
    format: 'textbook',
    summary: 'An introduction to the Fourier transform.',
    authors: [],
    year: 2020,
    estimatedMinutes: null,
    licence: {
      kind: 'spdx',
      spdx: 'CC-BY-4.0',
      raw: 'CC BY 4.0',
      label: 'Creative Commons Attribution 4.0',
      redistributable: true,
      commercialUse: true,
      itemLevel: true,
    },
    provenance,
    ...overrides,
  };
}

describe('toResource', () => {
  it('maps a row whose scraper chose different field names', () => {
    const result = toResource(
      {
        course_title: 'Signals and Systems',
        course_url: 'https://ocw.mit.edu/courses/6-003',
        description: 'Fourier analysis of signals.',
        instructors: 'Alan Oppenheim, Dennis Freeman',
        license_text: 'CC BY-NC-SA 4.0',
        term: 'Fall 2011',
      },
      {
        sourceId: 'mit-ocw',
        rung: 'university',
        provenance,
        defaultFormat: 'course',
        licenceIsItemLevel: true,
      },
    );
    expect(result?.title).toBe('Signals and Systems');
    expect(result?.authors).toEqual(['Alan Oppenheim', 'Dennis Freeman']);
    expect(result?.year).toBe(2011);
    expect(result?.licence.spdx).toBe('CC-BY-NC-SA-4.0');
  });

  it('drops a row with no usable title or URL rather than half-building it', () => {
    const options = {
      sourceId: 'openstax',
      rung: 'undergraduate' as Rung,
      provenance,
      defaultFormat: 'textbook' as const,
      licenceIsItemLevel: true,
    };
    expect(toResource({ url: 'https://openstax.org/x' }, options)).toBeNull();
    expect(toResource({ title: 'Untitled' }, options)).toBeNull();
  });

  it('rejects a malformed URL at the schema gate', () => {
    const result = toResource(
      { title: 'Chapter 3', url: 'not a url' },
      {
        sourceId: 'openstax',
        rung: 'undergraduate',
        provenance,
        defaultFormat: 'textbook',
        licenceIsItemLevel: true,
      },
    );
    expect(result).toBeNull();
  });

  it('gives an unstated licence no reuse claim', () => {
    const result = toResource(
      { title: 'Chapter 3', url: 'https://openstax.org/c3' },
      {
        sourceId: 'openstax',
        rung: 'undergraduate',
        provenance,
        defaultFormat: 'textbook',
        licenceIsItemLevel: true,
      },
    );
    expect(result?.licence.kind).toBe('unknown');
    expect(result?.licence.redistributable).toBe(false);
  });

  it('derives a stable id from the URL so re-runs update instead of duplicating', () => {
    const options = {
      sourceId: 'openstax',
      rung: 'undergraduate' as Rung,
      provenance,
      defaultFormat: 'textbook' as const,
      licenceIsItemLevel: true,
    };
    const first = toResource({ title: 'A', url: 'https://openstax.org/c3' }, options);
    const second = toResource({ title: 'A renamed', url: 'https://openstax.org/c3' }, options);
    expect(first?.id).toBe(second?.id);
  });
});

describe('field parsers', () => {
  it('reads a year out of a term string', () => {
    expect(parseYear('Fall 2011')).toBe(2011);
    expect(parseYear(1965)).toBe(1965);
    expect(parseYear('no date here')).toBeNull();
    expect(parseYear(99)).toBeNull();
  });

  it('reads durations in the shapes pages actually print', () => {
    expect(parseMinutes('45 min')).toBe(45);
    expect(parseMinutes('1h 30m')).toBe(90);
    expect(parseMinutes('2 hours')).toBe(120);
    expect(parseMinutes(12)).toBe(12);
    expect(parseMinutes('a while')).toBeNull();
  });

  it('keeps a catalogue record with a lifespan as one author, not three', () => {
    // Project Gutenberg writes "Pepper, John Henry, 1821-1900" — surname first,
    // one person. Comma-splitting invents two authors and a third called
    // "1821-1900".
    const result = toResource(
      {
        book_title: "The Boy's Playbook of Science",
        book_url: 'https://www.gutenberg.org/ebooks/41839',
        author: 'Pepper, John Henry, 1821-1900',
      },
      {
        sourceId: 'project-gutenberg',
        rung: 'seminal',
        provenance,
        defaultFormat: 'book',
        licenceIsItemLevel: false,
      },
    );
    expect(result?.authors).toEqual(['Pepper, John Henry, 1821-1900']);
    // The URL alias must cover whatever field name the generated scraper chose.
    expect(result?.url).toBe('https://www.gutenberg.org/ebooks/41839');
  });

  it('still splits a genuine multi-author line', () => {
    const result = toResource(
      {
        title: 'Signals and Systems',
        url: 'https://ocw.mit.edu/courses/6-003',
        instructors: 'Alan Oppenheim, Dennis Freeman',
      },
      {
        sourceId: 'mit-ocw',
        rung: 'university',
        provenance,
        defaultFormat: 'course',
        licenceIsItemLevel: true,
      },
    );
    expect(result?.authors).toEqual(['Alan Oppenheim', 'Dennis Freeman']);
  });

  it('strips a byline the catalogue baked into the title', () => {
    // Gutenberg returns "…Goldwing Club by Oliver Optic". Left in, the byline
    // is scored: a search for "optics" matched two children's adventure novels
    // and presented them as undergraduate optics material.
    expect(
      stripTrailingByline('All Adrift; Or, The Goldwing Club by Oliver Optic', [
        'Optic, Oliver, 1822-1897',
      ]),
    ).toBe('All Adrift; Or, The Goldwing Club');
  });

  it('strips a byline naming several authors', () => {
    expect(
      stripTrailingByline('An Undivided Union by Oliver Optic and Edward Stratemeyer', [
        'Optic, Oliver, 1822-1897',
        'Stratemeyer, Edward, 1862-1930',
      ]),
    ).toBe('An Undivided Union');
  });

  it('leaves a real title that merely contains the word by', () => {
    expect(stripTrailingByline('Life by the Sea', ['Someone Else'])).toBe('Life by the Sea');
    expect(stripTrailingByline('A Room by the River', [])).toBe('A Room by the River');
  });

  it('falls back to the declared default when the page says nothing useful', () => {
    expect(inferFormat({}, 'course')).toBe('course');
    expect(inferFormat({ type: 'Lecture Notes' }, 'course')).toBe('lecture-notes');
  });
});

describe('buildLadder', () => {
  it('places each resource on its rung and reports coverage', () => {
    const ladder = buildLadder(
      [
        resource({ id: 'a', rung: 'school' }),
        resource({ id: 'b', rung: 'undergraduate' }),
        resource({ id: 'c', rung: 'university' }),
      ],
      { topic: 'fourier transform', definitions: DEFINITIONS },
      2026,
    );
    expect(ladder.rungs).toHaveLength(5);
    expect(ladder.coverage).toBeCloseTo(3 / 5);
    expect(ladder.rungs.find((r) => r.rung === 'survey')?.empty).toBe(true);
  });

  it('drops a resource collected for a different topic and unrelated in its text', () => {
    const ladder = buildLadder(
      [
        resource({
          id: 'a',
          rung: 'school',
          title: 'Baking sourdough',
          summary: 'Bread.',
          provenance: { ...provenance, topic: 'baking' },
        }),
      ],
      { topic: 'fourier transform', definitions: DEFINITIONS },
      2026,
    );
    expect(ladder.rungs.find((r) => r.rung === 'school')?.empty).toBe(true);
  });

  it('keeps a resource collected for this topic even when its text never says so', () => {
    // The case that cost five topics four rungs each. PLOS states no summary and
    // titles its papers in the language of the finding rather than the field, so
    // requiring the word "genetics" in the text discarded genetics papers
    // collected by asking for genetics.
    const ladder = buildLadder(
      [
        resource({
          id: 'a',
          rung: 'seminal',
          title: 'Genomic regions of current low hybridisation',
          summary: '',
          provenance: { ...provenance, topic: 'genetics' },
        }),
      ],
      { topic: 'genetics', definitions: DEFINITIONS },
      2026,
    );
    expect(ladder.rungs.find((r) => r.rung === 'seminal')?.resources).toHaveLength(1);
  });

  it('prefers a reuse-safe resource between otherwise equal candidates', () => {
    const unsafe = resource({
      id: 'unsafe',
      rung: 'school',
      licence: {
        kind: 'unknown',
        spdx: null,
        raw: '',
        label: 'No licence stated',
        redistributable: false,
        commercialUse: false,
        itemLevel: true,
      },
    });
    const ladder = buildLadder(
      [unsafe, resource({ id: 'safe', rung: 'school' })],
      { topic: 'fourier transform', definitions: DEFINITIONS, perRung: 2 },
      2026,
    );
    expect(ladder.rungs.find((r) => r.rung === 'school')?.resources[0]?.id).toBe('safe');
  });

  it('spreads a rung across sources rather than filling it from one', () => {
    const ladder = buildLadder(
      [
        resource({ id: 'ox1', rung: 'undergraduate', sourceId: 'openstax' }),
        resource({ id: 'ox2', rung: 'undergraduate', sourceId: 'openstax' }),
        resource({ id: 'wb1', rung: 'undergraduate', sourceId: 'wikibooks' }),
      ],
      { topic: 'fourier transform', definitions: DEFINITIONS, perRung: 2 },
      2026,
    );
    const chosen = ladder.rungs.find((r) => r.rung === 'undergraduate')?.resources ?? [];
    expect(new Set(chosen.map((r) => r.sourceId)).size).toBe(2);
  });

  it('backfills from the same source when there is nothing else to show', () => {
    const ladder = buildLadder(
      [
        resource({ id: 'ox1', rung: 'undergraduate', sourceId: 'openstax' }),
        resource({ id: 'ox2', rung: 'undergraduate', sourceId: 'openstax' }),
      ],
      { topic: 'fourier transform', definitions: DEFINITIONS, perRung: 2 },
      2026,
    );
    expect(ladder.rungs.find((r) => r.rung === 'undergraduate')?.resources).toHaveLength(2);
  });

  it('lists contributing sources for the provenance strip', () => {
    const ladder = buildLadder(
      [
        resource({ id: 'a', rung: 'school', sourceId: 'wikibooks' }),
        resource({ id: 'b', rung: 'survey', sourceId: 'arxiv' }),
      ],
      { topic: 'fourier transform', definitions: DEFINITIONS },
      2026,
    );
    expect(ladder.contributingSources).toEqual(['arxiv', 'wikibooks']);
  });
});

describe('ranking helpers', () => {
  it('scores relevance as the share of topic tokens matched', () => {
    expect(relevance('fourier transform', 'The Fourier transform explained')).toBe(1);
    expect(relevance('fourier transform', 'The Fourier series')).toBe(0.5);
    expect(relevance('fourier transform', 'Baking bread')).toBe(0);
  });

  it('treats an inflected match as weaker evidence than an exact one', () => {
    // Real case from MIT's catalogue. "Business Transformation" matches
    // `transform` only by inflection; "Fourier Analysis" matches `fourier`
    // exactly. Scored equally, the business course reached the ladder.
    const businessCourse = relevance('fourier transform', 'IT and Business Transformation');
    const fourierCourse = relevance('fourier transform', 'Topics in Fourier Analysis');
    expect(businessCourse).toBeLessThan(fourierCourse);
    expect(businessCourse).toBeCloseTo(0.25);
    expect(fourierCourse).toBeCloseTo(0.5);
  });

  it('still finds the inflected forms a learner does want', () => {
    // Partial credit, not zero: an exact `fourier` plus an inflected
    // `transforms` scores 0.75. Below a fully exact match, comfortably above
    // both a single exact token and anything matched only by inflection.
    const inflected = relevance('fourier transform', 'Fourier Transforms and their Applications');
    expect(inflected).toBeCloseTo(0.75);
    expect(inflected).toBeLessThan(relevance('fourier transform', 'The Fourier transform'));
    expect(inflected).toBeGreaterThan(relevance('fourier transform', 'The Fourier series'));
  });

  it('treats an unstated year as neutral rather than old', () => {
    expect(recencyScore(null, 2026)).toBe(0.5);
    expect(recencyScore(2026, 2026)).toBe(1);
    expect(recencyScore(1965, 2026)).toBe(0);
  });
});

describe('rung classification', () => {
  const gutenberg = {
    id: 'project-gutenberg',
    rungs: ['undergraduate', 'seminal'] as Rung[],
    primary_rung: 'seminal' as Rung,
  };

  it('reads a death year out of a Gutenberg author string', () => {
    expect(latestAuthorDeathYear(['Poincaré, Henri, 1854-1912'])).toBe(1912);
    expect(latestAuthorDeathYear(['Pepper, John Henry, 1821-1900'])).toBe(1900);
  });

  it('takes the latest death year when a work has several authors', () => {
    expect(latestAuthorDeathYear(['A, One, 1800-1850', 'B, Two, 1810-1899'])).toBe(1899);
  });

  it('returns null for an author with no stated lifespan', () => {
    expect(latestAuthorDeathYear(['Modern Author'])).toBeNull();
    expect(latestAuthorDeathYear([])).toBeNull();
  });

  it('puts a historical author on the seminal rung', () => {
    const rung = classifyRung(gutenberg as never, {
      title: 'Opticks',
      summary: '',
      // Gutenberg's own date is the digitisation date, and must not decide this.
      year: 2013,
      authors: ['Newton, Isaac, 1642-1727'],
    });
    expect(rung).toBe('seminal');
  });

  it('does not guess seminal when the author has no lifespan', () => {
    const rung = classifyRung(gutenberg as never, {
      title: 'A Modern Primer on Optics',
      summary: '',
      year: 2013,
      authors: ['Someone Contemporary'],
    });
    expect(rung).toBe('undergraduate');
  });

  it('never returns a rung the source does not declare', () => {
    const schoolOnly = { id: 'khan-academy', rungs: ['school'] as Rung[], primary_rung: 'school' as Rung };
    expect(
      classifyRung(schoolOnly as never, { title: 'A survey of x', summary: '', year: null }),
    ).toBe('school');
  });
});
