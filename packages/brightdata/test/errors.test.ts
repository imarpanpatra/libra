import { describe, expect, it } from 'vitest';
import {
  BrightDataAuthError,
  BrightDataCliError,
  BrightDataConflictError,
  BrightDataRateLimitError,
  classifyCliFailure,
} from '../src/errors.ts';

/**
 * These tests exist because this function got it wrong on a real failure.
 *
 * The first version matched a bare "401" anywhere in stderr. A heal failed with
 * `409 Another refactor job is still in progress`, was reported as "Bright Data
 * is not authenticated", and sent us checking a token that was perfectly fine —
 * with the original stderr discarded, so the real cause was unrecoverable.
 */
describe('classifyCliFailure', () => {
  it('recognises a genuine missing-credential failure', () => {
    const error = classifyCliFailure('scraper run', 1, 'Error: No API key found.');
    expect(error).toBeInstanceOf(BrightDataAuthError);
    expect(error.retryable).toBe(false);
  });

  it('does not call a 409 an auth failure', () => {
    const stderr =
      'Failed to start self-healing for collector c_abc: Error: Another refactor job is still in progress\n  Status: 409';
    const error = classifyCliFailure('scraper heal', 1, stderr, 'c_abc');
    expect(error).toBeInstanceOf(BrightDataConflictError);
  });

  it('does not treat a stray 401 in unrelated text as an auth failure', () => {
    // A row count, an id, a byte offset — "401" appears in plenty of output
    // that has nothing to do with credentials.
    const error = classifyCliFailure('scraper run', 1, 'Parsed 401 rows before failing.');
    expect(error).toBeInstanceOf(BrightDataCliError);
  });

  it('recognises the concurrency cap', () => {
    const error = classifyCliFailure('scraper create', 1, 'Hit AI-Flow concurrent-job cap (429).');
    expect(error).toBeInstanceOf(BrightDataRateLimitError);
    expect(error.retryable).toBe(true);
  });

  it('keeps the original stderr on every branch', () => {
    // Classification is a guess about cause. Throwing the evidence away turns a
    // wrong guess into a dead end, which is exactly what happened.
    const stderr = 'Error: No API key found. Extra diagnostic context here.';
    const auth = classifyCliFailure('scraper run', 1, stderr);
    expect(auth.message).toContain('Extra diagnostic context here');

    const cli = classifyCliFailure('scraper run', 7, 'Something entirely unexpected.');
    expect(cli.message).toContain('Something entirely unexpected');
    expect((cli as BrightDataCliError).stderr).toBe('Something entirely unexpected.');
  });

  it('names the collector in a conflict, since the fix is collector-specific', () => {
    const error = classifyCliFailure('scraper heal', 1, 'Status: 409', 'c_mt3dz8zmbpycb37k9');
    expect(error.message).toContain('c_mt3dz8zmbpycb37k9');
    // The message has to carry the escape hatch, or the next person is stuck.
    expect(error.message).toContain('--reject');
  });

  it('falls back to a plain CLI error rather than guessing', () => {
    const error = classifyCliFailure('scraper run', 2, 'Segmentation fault');
    expect(error).toBeInstanceOf(BrightDataCliError);
    expect(error.retryable).toBe(false);
  });
});
