import { describe, expect, it } from 'vitest';
import { buildHealPrompt, MAX_HEAL_PROMPT_CHARS } from '../src/oracle/heal-prompt.ts';
import type { Finding, OracleReport } from '../src/oracle/findings.ts';

function finding(overrides: Partial<Finding> & Pick<Finding, 'code'>): Finding {
  return {
    severity: 'error',
    field: 'licence',
    message: 'something broke',
    evidence: {
      observed: '100% identical',
      expected: '<= 90% identical',
      samples: ['CC BY-NC-SA 4.0'],
      affectedRows: 20,
      totalRows: 20,
    },
    ...overrides,
  };
}

function report(findings: Finding[]): OracleReport {
  return {
    source: 'openstax',
    verdict: findings.some((f) => f.severity === 'error') ? 'fail' : 'pass',
    findings,
    stats: { totalRows: 20, fillRates: {}, uniformity: {} },
  };
}

describe('buildHealPrompt', () => {
  it('returns nothing to send for a clean report', () => {
    const prompt = buildHealPrompt(report([]), 'OpenStax');
    expect(prompt.text).toBe('');
    expect(prompt.included).toHaveLength(0);
  });

  it('ignores warnings, because healing costs credits and minutes', () => {
    const prompt = buildHealPrompt(
      report([finding({ code: 'fill_rate_drift', severity: 'warn' })]),
      'OpenStax',
    );
    expect(prompt.included).toHaveLength(0);
  });

  it('names the field, the numbers and a real offending value', () => {
    const prompt = buildHealPrompt(report([finding({ code: 'template_constant' })]), 'OpenStax');
    expect(prompt.text).toContain('OpenStax');
    expect(prompt.text).toContain('"licence"');
    expect(prompt.text).toContain('20/20');
    expect(prompt.text).toContain('CC BY-NC-SA 4.0');
    // The instruction has to point at the cause, not just restate the symptom.
    expect(prompt.text).toContain('page-level constant');
  });

  it('orders by rows affected so the worst breakage is repaired first', () => {
    const prompt = buildHealPrompt(
      report([
        finding({
          code: 'low_fill_rate',
          field: 'summary',
          evidence: { observed: '10%', expected: '90%', samples: [], affectedRows: 2, totalRows: 20 },
        }),
        finding({
          code: 'boilerplate_value',
          field: 'title',
          evidence: { observed: 'x', expected: 'y', samples: [], affectedRows: 18, totalRows: 20 },
        }),
      ]),
      'OpenStax',
    );
    expect(prompt.text.indexOf('"title"')).toBeLessThan(prompt.text.indexOf('"summary"'));
  });

  it('stays inside the CLI character limit and records what it dropped', () => {
    const many = Array.from({ length: 40 }, (_, i) =>
      finding({ code: 'low_fill_rate', field: `field_${i}` }),
    );
    const prompt = buildHealPrompt(report(many), 'OpenStax');
    expect(prompt.text.length).toBeLessThanOrEqual(MAX_HEAL_PROMPT_CHARS);
    expect(prompt.omitted.length).toBeGreaterThan(0);
    expect(prompt.included.length + prompt.omitted.length).toBe(many.length);
  });

  it('still sends a truncated prompt when one finding alone overflows the budget', () => {
    const huge = finding({
      code: 'schema_violation',
      field: 'x'.repeat(400),
      evidence: {
        observed: 'o',
        expected: 'e',
        samples: ['y'.repeat(400), 'z'.repeat(400)],
        affectedRows: 5,
        totalRows: 5,
      },
    });
    const prompt = buildHealPrompt(report([huge]), 'OpenStax');
    // An empty prompt heals nothing, so truncating beats dropping.
    expect(prompt.text.length).toBeGreaterThan(0);
    expect(prompt.text.length).toBeLessThanOrEqual(MAX_HEAL_PROMPT_CHARS);
    expect(prompt.included).toHaveLength(1);
    expect(prompt.omitted).toHaveLength(0);
  });
});
