import { describe, expect, it } from 'vitest';
import { sourceContractSchema, type SourceContract } from '../src/contracts/contract.ts';
import { checkDrift, type Row } from '../src/oracle/checks.ts';
import { runOracle } from '../src/oracle/index.ts';

/** Builds a contract through the schema so field defaults apply, as in production. */
function contract(fields: Record<string, unknown>, minRows = 1): SourceContract {
  return sourceContractSchema.parse({ source: 'test-source', minRows, fields });
}

function rows(count: number, build: (index: number) => Row): Row[] {
  return Array.from({ length: count }, (_, index) => build(index));
}

describe('runOracle', () => {
  it('passes a healthy run with no findings', () => {
    const report = runOracle(
      rows(10, (i) => ({ title: `Chapter ${i}`, url: `https://openstax.org/c/${i}` })),
      contract({
        title: { type: 'string' },
        url: { type: 'url', sameHostAs: 'openstax.org' },
      }),
    );
    expect(report.verdict).toBe('pass');
    expect(report.findings).toHaveLength(0);
  });

  it('fails an empty run and reports nothing else', () => {
    const report = runOracle([], contract({ title: { type: 'string' } }, 3));
    expect(report.verdict).toBe('fail');
    // Per-field statistics on zero rows are noise that would misdirect a heal.
    expect(report.findings).toHaveLength(1);
    expect(report.findings[0]?.code).toBe('empty_result');
  });

  it('short-circuits when the row count is under the floor', () => {
    const report = runOracle(
      rows(2, () => ({ title: '' })),
      contract({ title: { type: 'string' } }, 5),
    );
    expect(report.findings.map((f) => f.code)).toEqual(['empty_result']);
  });

  describe('the silent-failure check', () => {
    it('catches a site-wide licence leaking into every item row', () => {
      // The motivating failure: nothing is null, every row looks healthy, and
      // the licence is the footer's rather than the resource's.
      const report = runOracle(
        rows(20, (i) => ({ title: `Resource ${i}`, licence: 'CC BY-NC-SA 4.0' })),
        contract({
          title: { type: 'string' },
          licence: { type: 'string', maxUniformity: 0.9 },
        }),
      );
      expect(report.verdict).toBe('fail');
      const finding = report.findings.find((f) => f.code === 'template_constant');
      expect(finding?.field).toBe('licence');
      expect(finding?.evidence.samples).toEqual(['CC BY-NC-SA 4.0']);
    });

    it('respects a contract that opts a genuinely single-valued field out', () => {
      // Every Project Gutenberg work really is public domain, so uniformity
      // there is correct data rather than a leaked constant.
      const report = runOracle(
        rows(20, (i) => ({ title: `Book ${i}`, licence: 'Public domain' })),
        contract({
          title: { type: 'string' },
          licence: { type: 'string', maxUniformity: 1 },
        }),
      );
      expect(report.verdict).toBe('pass');
    });

    it('stays quiet on small samples where uniformity means nothing', () => {
      const report = runOracle(
        rows(4, () => ({ licence: 'CC BY 4.0' })),
        contract({ licence: { type: 'string', maxUniformity: 0.5 } }),
      );
      expect(report.findings.filter((f) => f.code === 'template_constant')).toHaveLength(0);
    });
  });

  it('reports a field the collector stopped filling', () => {
    const report = runOracle(
      rows(10, (i) => ({ title: `Item ${i}`, summary: i < 3 ? 'present' : '' })),
      contract({ title: { type: 'string' }, summary: { type: 'string', minFillRate: 0.8 } }),
    );
    const finding = report.findings.find((f) => f.code === 'low_fill_rate');
    expect(finding?.field).toBe('summary');
    expect(finding?.evidence.affectedRows).toBe(7);
  });

  it('reports values that are the wrong shape without counting empty ones twice', () => {
    const report = runOracle(
      rows(6, (i) => ({ year: i === 0 ? 'not a year' : i === 1 ? null : 2020 })),
      contract({ year: { type: 'integer', min: 1400, max: 2100, minFillRate: 0 } }),
    );
    const finding = report.findings.find((f) => f.code === 'schema_violation');
    // The null is a fill-rate concern, not a schema violation.
    expect(finding?.evidence.affectedRows).toBe(1);
  });

  it('reports numbers outside their contract bounds', () => {
    const report = runOracle(
      rows(6, () => ({ year: 3200 })),
      contract({ year: { type: 'integer', min: 1400, max: 2100 } }),
    );
    expect(report.findings.some((f) => f.code === 'schema_violation')).toBe(true);
  });

  it('catches loading and error text captured as content', () => {
    const report = runOracle(
      rows(8, (i) => ({ title: i < 2 ? 'Loading…' : `Real title ${i}` })),
      contract({ title: { type: 'string' } }),
    );
    const finding = report.findings.find((f) => f.code === 'boilerplate_value');
    expect(finding?.evidence.affectedRows).toBe(2);
  });

  it('catches links that left the source site', () => {
    const report = runOracle(
      [
        { url: 'https://ocw.mit.edu/courses/1' },
        { url: 'https://ads.example.com/promo' },
        { url: 'https://open.ocw.mit.edu/courses/2' },
      ],
      contract({ url: { type: 'url', sameHostAs: 'ocw.mit.edu' } }),
    );
    const finding = report.findings.find((f) => f.code === 'foreign_host');
    // The subdomain is on-site; only the advertiser link is foreign.
    expect(finding?.evidence.affectedRows).toBe(1);
  });

  it('does not mistake a lookalike domain for the real one', () => {
    const report = runOracle(
      [{ url: 'https://ocw.mit.edu.evil.example/x' }, { url: 'https://ocw.mit.edu/y' }],
      contract({ url: { type: 'url', sameHostAs: 'ocw.mit.edu' } }),
    );
    expect(report.findings.find((f) => f.code === 'foreign_host')?.evidence.affectedRows).toBe(1);
  });

  describe('extraction collapse', () => {
    const collapseContract = contract({
      title: { type: 'string' },
      url: { type: 'url' },
      licence: { type: 'string' },
    });

    it('reports one systemic failure instead of one finding per empty field', () => {
      // OpenStax returned 33 rows carrying only a product URL. Four separate
      // "find this field again" findings would send the healer hunting four
      // selectors; the real defect is that nothing is read from the cards.
      const report = runOracle(rows(33, () => ({})), collapseContract);
      expect(report.verdict).toBe('fail');
      expect(report.findings).toHaveLength(1);
      expect(report.findings[0]?.code).toBe('extraction_collapse');
    });

    it('names the keys the source actually returned, as the repair clue', () => {
      const report = runOracle(rows(33, () => ({})), collapseContract, {
        observedKeys: ['product_page_url', 'input'],
      });
      expect(report.findings[0]?.evidence.samples).toEqual(['product_page_url', 'input']);
    });

    it('stays silent when even one field carries a value somewhere', () => {
      // A partial failure is a fill-rate problem, not a collapse, and the two
      // want completely different repairs.
      const report = runOracle(
        rows(20, (i) => (i === 0 ? { title: 'One real title' } : {})),
        collapseContract,
      );
      expect(report.findings.some((f) => f.code === 'extraction_collapse')).toBe(false);
      expect(report.findings.some((f) => f.code === 'low_fill_rate')).toBe(true);
    });

    it('defers to the row-count check when there are no rows at all', () => {
      const report = runOracle([], collapseContract);
      expect(report.findings.map((f) => f.code)).toEqual(['empty_result']);
    });
  });

  describe('per-row defect tolerance', () => {
    it('warns rather than fails when a handful of rows are odd', () => {
      // Five malformed summaries in 310 rows is real-site noise. Failing the
      // run would trigger a paid fifteen-minute heal to fix nothing.
      const report = runOracle(
        rows(200, (i) => ({ summary: i < 3 ? 'x' : `A real summary number ${i}` })),
        contract({ summary: { type: 'string', minLength: 20, minFillRate: 0 } }),
      );
      const finding = report.findings.find((f) => f.code === 'schema_violation');
      expect(finding?.severity).toBe('warn');
      expect(report.verdict).toBe('pass');
    });

    it('still reports the defect rather than hiding it', () => {
      const report = runOracle(
        rows(200, (i) => ({ summary: i < 3 ? 'x' : `A real summary number ${i}` })),
        contract({ summary: { type: 'string', minLength: 20, minFillRate: 0 } }),
      );
      expect(report.findings.some((f) => f.code === 'schema_violation')).toBe(true);
    });

    it('escalates to an error once the defect rate clears the tolerance', () => {
      const report = runOracle(
        rows(200, (i) => ({ summary: i < 40 ? 'x' : `A real summary number ${i}` })),
        contract({ summary: { type: 'string', minLength: 20, minFillRate: 0 } }),
      );
      const finding = report.findings.find((f) => f.code === 'schema_violation');
      expect(finding?.severity).toBe('error');
      expect(report.verdict).toBe('fail');
    });

    it('honours a tolerance set explicitly in the contract', () => {
      const report = runOracle(
        rows(100, (i) => ({ summary: i < 10 ? 'x' : `A real summary number ${i}` })),
        contract({
          summary: { type: 'string', minLength: 20, minFillRate: 0, maxViolationRate: 0.2 },
        }),
      );
      expect(report.verdict).toBe('pass');
    });
  });

  it('downgrades a non-critical field to a warning and still passes', () => {
    const report = runOracle(
      rows(10, (i) => ({ title: `Distinct title ${i}`, summary: '' })),
      contract({
        title: { type: 'string' },
        summary: { type: 'string', minFillRate: 0.9, critical: false },
      }),
    );
    expect(report.verdict).toBe('pass');
    expect(report.findings.some((f) => f.severity === 'warn')).toBe(true);
  });
});

describe('checkDrift', () => {
  it('says nothing without a baseline', () => {
    expect(checkDrift({ title: 0.2 }, null, 10)).toHaveLength(0);
  });

  it('reports a field that fell sharply since the last healthy run', () => {
    const findings = checkDrift({ summary: 0.4 }, { summary: 0.95 }, 20);
    expect(findings[0]?.code).toBe('fill_rate_drift');
    expect(findings[0]?.severity).toBe('warn');
  });

  it('ignores a drop inside tolerance', () => {
    expect(checkDrift({ summary: 0.8 }, { summary: 0.95 }, 20)).toHaveLength(0);
  });

  it('skips fields the baseline has never seen', () => {
    expect(checkDrift({ brandNew: 0 }, { summary: 0.95 }, 20)).toHaveLength(0);
  });
});
