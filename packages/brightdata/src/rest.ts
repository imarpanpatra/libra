import { BrightDataApiError, BrightDataAuthError, BrightDataTimeoutError } from './errors.ts';

/**
 * Direct client for the Scraper Studio REST API.
 *
 * The CLI is the right tool for building and healing a scraper; it is the
 * wrong tool for serving a web request, because every invocation pays Node
 * start-up plus process spawn. Once a collector exists, Libra's API talks to
 * `/dca/trigger` and `/dca/dataset` over HTTP instead — the Collector ID used
 * exactly as the production endpoint it is.
 */

const DEFAULT_BASE_URL = 'https://api.brightdata.com';

/** Documented polling cadence for snapshot completion. */
const POLL_INTERVAL_MS = 5_000;

export interface TriggerInput {
  /** Rows matching the collector's input schema, e.g. `[{ url }]`. */
  inputs: ReadonlyArray<Record<string, unknown>>;
  /** Run immediately rather than queueing behind in-flight work. */
  runImmediately?: boolean;
}

export interface RestClientOptions {
  apiKey: string;
  baseUrl?: string;
  /** Injectable for tests. Defaults to global `fetch`. */
  fetchImpl?: typeof fetch;
}

export class ScraperRestClient {
  readonly #apiKey: string;
  readonly #baseUrl: string;
  readonly #fetch: typeof fetch;

  constructor(options: RestClientOptions) {
    if (options.apiKey.trim() === '') throw new BrightDataAuthError();
    this.#apiKey = options.apiKey;
    this.#baseUrl = options.baseUrl ?? DEFAULT_BASE_URL;
    this.#fetch = options.fetchImpl ?? fetch;
  }

  async #request(path: string, init: RequestInit): Promise<Response> {
    const response = await this.#fetch(`${this.#baseUrl}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${this.#apiKey}`,
        'Content-Type': 'application/json',
        ...init.headers,
      },
    });
    if (response.status === 401) throw new BrightDataAuthError();
    if (!response.ok) {
      throw new BrightDataApiError(response.status, path, await response.text());
    }
    return response;
  }

  /**
   * Queues inputs against a collector.
   *
   * @returns The snapshot id (`j_...`) to read results with.
   */
  async trigger(collectorId: string, input: TriggerInput): Promise<string> {
    const query = new URLSearchParams({ collector: collectorId });
    if (input.runImmediately === true) query.set('queue_next', '1');

    const response = await this.#request(`/dca/trigger?${query.toString()}`, {
      method: 'POST',
      body: JSON.stringify(input.inputs),
    });
    const body = (await response.json()) as { collection_id?: string };
    if (typeof body.collection_id !== 'string') {
      throw new BrightDataApiError(200, '/dca/trigger', JSON.stringify(body));
    }
    return body.collection_id;
  }

  /**
   * Reads a snapshot.
   *
   * While a run is in flight the endpoint answers with an object; once it has
   * finished it answers with an array. That shape change is the completion
   * signal, so `null` here means "still building", not "empty result".
   */
  async readSnapshot(snapshotId: string): Promise<Array<Record<string, unknown>> | null> {
    const response = await this.#request(`/dca/dataset?id=${encodeURIComponent(snapshotId)}`, {
      method: 'GET',
    });
    const body: unknown = await response.json();
    return Array.isArray(body) ? (body as Array<Record<string, unknown>>) : null;
  }

  /**
   * Triggers a collector and waits for its rows.
   *
   * @param timeoutMs How long to keep polling. A snapshot that outlives this
   *   is not lost — {@link BrightDataTimeoutError} carries nothing to resume
   *   with, so callers holding the snapshot id should poll it themselves
   *   rather than re-triggering and paying for the run twice.
   */
  async collect(
    collectorId: string,
    input: TriggerInput,
    { timeoutMs = 300_000, signal }: { timeoutMs?: number; signal?: AbortSignal } = {},
  ): Promise<Array<Record<string, unknown>>> {
    const snapshotId = await this.trigger(collectorId, input);
    const deadline = Date.now() + timeoutMs;

    while (Date.now() < deadline) {
      signal?.throwIfAborted();
      const rows = await this.readSnapshot(snapshotId);
      if (rows !== null) return rows;
      await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
    }
    throw new BrightDataTimeoutError(`snapshot ${snapshotId}`, timeoutMs / 1000, collectorId);
  }
}
