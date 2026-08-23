import { useCallback, useEffect, useRef, useState } from 'react';
import type { HealReplay, Ladder, Reliability, SourcesResponse } from './types.ts';

/**
 * Data fetching.
 *
 * Small enough to do by hand: three endpoints, no mutations, no cache
 * invalidation. A query library here would be more code than it saves.
 */

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/**
 * Pulls a readable sentence out of an error body.
 *
 * This API answers `{ error: 'a string' }`. The platform in front of it does
 * not: when a function fails to boot, Vercel returns its own
 * `{ error: { code, message } }` — and it only does so because this client
 * sends `Accept: application/json`. Handing that object to `new Error()` is
 * what puts "[object Object]" in front of a user, so both shapes are read.
 */
function messageIn(body: unknown): string | null {
  if (typeof body !== 'object' || body === null) return null;
  const error: unknown = (body as { error?: unknown }).error;
  if (typeof error === 'string' && error !== '') return error;
  if (typeof error === 'object' && error !== null) {
    const nested: unknown = (error as { message?: unknown }).message;
    if (typeof nested === 'string' && nested !== '') return nested;
  }
  return null;
}

async function getJson<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(path, { signal, headers: { Accept: 'application/json' } });
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    throw new ApiError(
      response.status,
      messageIn(body) ?? `Request failed with ${response.status}.`,
    );
  }
  return (await response.json()) as T;
}

export type AsyncState<T> =
  | { status: 'loading' }
  | { status: 'ready'; data: T }
  | { status: 'error'; message: string };

/**
 * Fetches a path, cancelling the previous request when the path changes.
 *
 * The abort matters more than it looks: typing in the search box changes the
 * topic on every keystroke, and without cancellation a slow early response can
 * land after a fast later one and overwrite it.
 */
function useJson<T>(path: string | null): AsyncState<T> {
  const [state, setState] = useState<AsyncState<T>>({ status: 'loading' });

  useEffect(() => {
    if (path === null) return;
    const controller = new AbortController();
    setState({ status: 'loading' });

    getJson<T>(path, controller.signal)
      .then((data) => setState({ status: 'ready', data }))
      .catch((error: unknown) => {
        // An abort is this hook doing its job, not a failure to report.
        if (error instanceof DOMException && error.name === 'AbortError') return;
        setState({
          status: 'error',
          message: error instanceof Error ? error.message : 'Something went wrong.',
        });
      });

    return () => controller.abort();
  }, [path]);

  return state;
}

export function useLadder(topic: string): AsyncState<Ladder> {
  const trimmed = topic.trim();
  return useJson<Ladder>(trimmed === '' ? null : `/api/ladder?topic=${encodeURIComponent(trimmed)}`);
}

export function useReliability(): AsyncState<Reliability> {
  return useJson<Reliability>('/api/reliability');
}

export function useSources(): AsyncState<SourcesResponse> {
  return useJson<SourcesResponse>('/api/sources');
}

export function useTopics(): AsyncState<{ topics: string[] }> {
  return useJson<{ topics: string[] }>('/api/topics');
}

/**
 * Keeps a value in the query string so a ladder can be linked to and shared.
 *
 * Uses `replaceState` while typing so the back button steps out of the page
 * rather than through every keystroke.
 */
export function useQueryParam(key: string, fallback: string): [string, (next: string) => void] {
  const read = useCallback(
    () => new URLSearchParams(window.location.search).get(key) ?? fallback,
    [key, fallback],
  );
  const [value, setValue] = useState(read);

  useEffect(() => {
    const onPop = (): void => setValue(read());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [read]);

  const update = useCallback(
    (next: string) => {
      setValue(next);
      const params = new URLSearchParams(window.location.search);
      if (next.trim() === '') params.delete(key);
      else params.set(key, next);
      const query = params.toString();
      window.history.replaceState(null, '', query === '' ? window.location.pathname : `?${query}`);
    },
    [key],
  );

  return [value, update];
}

/**
 * Fetches on demand rather than on mount.
 *
 * The heal replay runs the oracle over a few hundred rows per source, and the
 * point of the console is that someone presses a button and watches it happen.
 * Loading it at boot would do the work where nobody is looking and turn the
 * button into a reveal of something already finished.
 */
export function useHealReplay(sourceId: string): {
  state: AsyncState<HealReplay> | null;
  /** Milliseconds the recompute took, measured across the request. */
  elapsedMs: number | null;
  run: () => void;
} {
  const [state, setState] = useState<AsyncState<HealReplay> | null>(null);
  const [elapsedMs, setElapsedMs] = useState<number | null>(null);
  // One controller per panel, aborted before each new press and on unmount.
  // A fresh `new AbortController()` passed inline is a signal nothing can ever
  // fire: pressing the button twice left two requests racing to set the same
  // state, so the elapsed time on screen could belong to the request that lost.
  const inFlight = useRef<AbortController | null>(null);

  useEffect(() => () => inFlight.current?.abort(), []);

  const run = useCallback(() => {
    inFlight.current?.abort();
    const controller = new AbortController();
    inFlight.current = controller;

    const started = performance.now();
    setState({ status: 'loading' });
    setElapsedMs(null);
    getJson<HealReplay>(`/api/heals/${encodeURIComponent(sourceId)}`, controller.signal)
      .then((data) => {
        setElapsedMs(Math.round(performance.now() - started));
        setState({ status: 'ready', data });
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') return;
        setState({
          status: 'error',
          message: error instanceof Error ? error.message : 'Something went wrong.',
        });
      });
  }, [sourceId]);

  return { state, elapsedMs, run };
}
