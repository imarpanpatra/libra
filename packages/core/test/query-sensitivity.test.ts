import { describe, expect, it } from 'vitest';
import { checkQuerySensitivity } from '../src/oracle/query-sensitivity.ts';
import type { Row } from '../src/oracle/checks.ts';

function rows(urls: readonly string[]): Row[] {
  return urls.map((url, i) => ({ url, title: `Item ${i}` }));
}

function distinct(prefix: string, count: number): string[] {
  return Array.from({ length: count }, (_, i) => `https://example.org/${prefix}/${i}`);
}

describe('checkQuerySensitivity', () => {
  it('flags a collector returning the same set for unrelated topics', () => {
    // OpenStax: its whole book catalogue, whatever you search for.
    const catalogue = distinct('book', 33);
    const result = checkQuerySensitivity(rows(catalogue), rows(catalogue));
    expect(result.verdict).toBe('ignoring-query');
    expect(result.overlap).toBe(1);
  });

  it('clears a collector whose results actually differ', () => {
    const result = checkQuerySensitivity(rows(distinct('a', 50)), rows(distinct('b', 50)));
    expect(result.verdict).toBe('sensitive');
    expect(result.overlap).toBe(0);
  });

  it('allows the partial overlap a broad source legitimately produces', () => {
    // Two adjacent topics sharing half their results is honest breadth, not
    // breakage. Flagging it would be this check's own false positive.
    const shared = distinct('shared', 10);
    const result = checkQuerySensitivity(
      rows([...shared, ...distinct('a', 10)]),
      rows([...shared, ...distinct('b', 10)]),
    );
    expect(result.verdict).toBe('sensitive');
    expect(result.overlap).toBeCloseTo(0.5);
  });

  it('refuses to judge a sample too small to mean anything', () => {
    // "We could not tell" and "it is fine" are different answers.
    const result = checkQuerySensitivity(rows(distinct('a', 3)), rows(distinct('a', 3)));
    expect(result.verdict).toBe('inconclusive');
  });

  it('identifies items by URL rather than title', () => {
    // The same page can render a title differently between requests; the URL
    // is what makes an item the same item across two runs.
    const first = [{ url: 'https://example.org/1', title: 'A Book' }];
    const second = [{ url: 'https://example.org/1', title: 'A Book — 2nd edition' }];
    const padding = rows(distinct('pad', 9));
    const result = checkQuerySensitivity([...first, ...padding], [...second, ...padding]);
    expect(result.overlap).toBe(1);
  });

  it('names shared items so a human can see what came back twice', () => {
    const catalogue = distinct('book', 10);
    const result = checkQuerySensitivity(rows(catalogue), rows(catalogue));
    expect(result.sharedExamples).toHaveLength(3);
    expect(result.sharedExamples[0]).toContain('example.org/book/');
  });
});
