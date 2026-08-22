/**
 * Failure taxonomy for the Bright Data integration.
 *
 * Every failure mode gets its own type because the caller's correct response
 * differs for each: a rate limit should be waited out, a timeout on a heal
 * should be resumed rather than restarted, and an auth failure should stop the
 * whole run instead of retrying forty times against a wall.
 */

export abstract class BrightDataError extends Error {
  abstract readonly kind: string;
  /** Whether retrying the identical call could plausibly succeed. */
  abstract readonly retryable: boolean;

  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = new.target.name;
  }
}

/** No API key, or the key was rejected. Stop; retrying cannot help. */
export class BrightDataAuthError extends BrightDataError {
  override readonly kind = 'auth';
  override readonly retryable = false;

  constructor(public readonly details: string = '') {
    super(
      'Bright Data is not authenticated. Run `npx -p @brightdata/cli bdata login --device`, ' +
        'or set BRIGHTDATA_API_KEY in .env. Libra also runs without credentials in FIXTURE mode.' +
        (details.trim() === '' ? '' : `
  CLI said: ${details.trim().slice(0, 400)}`),
    );
  }
}

/**
 * The AI-generation concurrency cap (HTTP 429). Scraper creation and healing
 * share one pool, so this is expected under parallel load rather than
 * exceptional — it is the reason collectors are created with a concurrency
 * limit rather than all at once.
 */
export class BrightDataRateLimitError extends BrightDataError {
  override readonly kind = 'rate_limit';
  override readonly retryable = true;

  constructor(public readonly operation: string) {
    super(`Bright Data is at its concurrent AI-job cap while running "${operation}".`);
  }
}

/**
 * A heal was requested while that collector already has one in flight.
 *
 * Scraper Studio allows one refactor job per collector, and a heal that
 * reaches the approval gate keeps holding the slot until it is approved or
 * rejected. So an abandoned heal silently blocks every later one, and the
 * server answers 409 rather than queueing.
 *
 * Retryable, but only after the pending heal is resolved — waiting alone will
 * not clear it. `bdata scraper approve <id> --reject` releases the slot.
 */
export class BrightDataConflictError extends BrightDataError {
  override readonly kind = 'conflict';
  override readonly retryable = true;

  constructor(public readonly collectorId: string) {
    super(
      `Collector ${collectorId} already has a refactor job in progress. ` +
        'A heal waiting at the approval gate holds the slot until it is resolved: ' +
        `run \`bdata scraper approve ${collectorId} --reject\` to release it, then heal again.`,
    );
  }
}

/**
 * The operation was still running when the client stopped waiting.
 *
 * Not the same as failure: scraper creation runs 5-25 minutes and healing up
 * to 15, so a timeout usually means "not finished yet". The collector id is
 * carried so the caller can resume instead of paying to create a duplicate.
 */
export class BrightDataTimeoutError extends BrightDataError {
  override readonly kind = 'timeout';
  override readonly retryable = true;

  constructor(
    public readonly operation: string,
    public readonly seconds: number,
    public readonly collectorId: string | null = null,
  ) {
    super(
      `Bright Data "${operation}" did not finish within ${seconds}s.` +
        (collectorId === null ? '' : ` It may still be running: ${collectorId}`),
    );
  }
}

/** The CLI exited non-zero for a reason with no more specific type. */
export class BrightDataCliError extends BrightDataError {
  override readonly kind = 'cli';
  override readonly retryable = false;

  constructor(
    public readonly command: string,
    public readonly exitCode: number | null,
    public readonly stderr: string,
  ) {
    super(`\`bdata ${command}\` exited ${exitCode ?? 'null'}: ${stderr.trim().slice(0, 400)}`);
  }
}

/** The REST API answered with an error status. */
export class BrightDataApiError extends BrightDataError {
  override readonly kind = 'api';
  override readonly retryable: boolean;

  constructor(
    public readonly status: number,
    public readonly endpoint: string,
    public readonly body: string,
  ) {
    super(`Bright Data ${endpoint} responded ${status}: ${body.slice(0, 300)}`);
    // 5xx is transient. 401/404/422 are the caller's problem to fix.
    this.retryable = status >= 500;
  }
}

/** The CLI succeeded but its output was not the documented shape. */
export class BrightDataProtocolError extends BrightDataError {
  override readonly kind = 'protocol';
  override readonly retryable = false;

  constructor(
    public readonly operation: string,
    public readonly received: string,
  ) {
    super(
      `Bright Data "${operation}" returned an unrecognised payload. ` +
        `This usually means the CLI changed shape. Received: ${received.slice(0, 300)}`,
    );
  }
}

/**
 * Phrases that actually mean "not authenticated".
 *
 * Deliberately specific. An earlier version matched a bare "401" anywhere in
 * stderr, which mislabelled an unrelated heal failure as an auth problem and
 * sent us checking a token that was fine. A substring that common is a
 * coincidence detector, not a diagnosis.
 */
const AUTH_PHRASES = [
  'no api key',
  'invalid api key',
  'unauthorized',
  'authentication failed',
  'status: 401',
  'http 401',
];

/** Phrases that mean the AI-job concurrency cap was hit. */
const RATE_LIMIT_PHRASES = ['concurrent-job cap', 'concurrent job cap', 'rate limit', 'status: 429'];

/** Phrases that mean this collector already has a refactor job in flight. */
const CONFLICT_PHRASES = ['another refactor job', 'status: 409', 'http 409'];

/**
 * Maps a CLI failure onto the most specific error type the evidence supports.
 *
 * Every branch keeps the original stderr. Classification is a guess about
 * cause; throwing the raw text away turns a wrong guess into a dead end, and
 * that is exactly how a mislabelled heal failure cost an afternoon.
 */
export function classifyCliFailure(
  command: string,
  exitCode: number | null,
  stderr: string,
  collectorId = 'the collector',
): BrightDataError {
  const text = stderr.toLowerCase();
  if (AUTH_PHRASES.some((phrase) => text.includes(phrase))) {
    return new BrightDataAuthError(stderr);
  }
  if (CONFLICT_PHRASES.some((phrase) => text.includes(phrase))) {
    return new BrightDataConflictError(collectorId);
  }
  if (RATE_LIMIT_PHRASES.some((phrase) => text.includes(phrase))) {
    return new BrightDataRateLimitError(command);
  }
  return new BrightDataCliError(command, exitCode, stderr);
}
