import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { loadConfig, type Config } from './config.ts';
import { CollectionStore } from './store/collection-store.ts';
import { buildHealReplay, listHealReplays } from './store/heal-replay.ts';

/**
 * Libra's HTTP API.
 *
 * There is no authentication anywhere in this service, and that is deliberate
 * rather than unfinished: Libra publishes openly licensed material that is
 * already public, so a sign-in wall would add friction and protect nothing.
 * Nothing here writes user data, and no endpoint accepts anything but a topic
 * string.
 *
 * That decision only holds because **no request to this API can spend money.**
 * Searching reads collected results; it never triggers a collector. Running a
 * scraper costs one page load per result, so an unauthenticated endpoint that
 * collected on demand would be a stranger's billing form. Collection is an
 * operator action: the CLI scripts, or the nightly CI job.
 */

const CURRENT_YEAR = new Date().getUTCFullYear();

/** Longest topic accepted. Beyond this it is not a topic, it is a payload. */
const MAX_TOPIC_LENGTH = 120;

export function createServer(config: Config, store: CollectionStore): express.Express {
  const app = express();

  app.use(cors());
  app.use(express.json({ limit: '1mb' }));
  app.disable('x-powered-by');

  app.get('/api/health', (_request, response) => {
    response.json({
      status: 'ok',
      serving: 'fixtures',
      topics: store.topics().length,
      sources: store.registry.sources.length,
    });
  });

  /**
   * The registry, including the exclusions.
   *
   * The excluded list is served rather than hidden because "which sources did
   * you decide not to use, and why" is a fair question, and the answer is part
   * of the product rather than an internal note.
   */
  app.get('/api/sources', (_request, response) => {
    response.json({
      rungs: store.registry.rungs,
      sources: store.registry.sources.map((source) => ({
        id: source.id,
        name: source.name,
        homepage: source.homepage,
        operator: source.operator,
        rungs: source.rungs,
        collectorId: source.scraper.collector_id,
        fixture: source.fixture,
        eligibility: source.eligibility,
      })),
      excluded: store.registry.excluded,
    });
  });

  /**
   * Topics offered to a visitor.
   *
   * Deliberately the climbable set rather than every topic collected: the test
   * fixture's `books` and `books-constant` are page states, not subjects. They
   * stay in `/api/health`'s count and on the reliability console.
   */
  app.get('/api/topics', (_request, response) => {
    response.json({ topics: store.climbableTopics() });
  });

  app.get('/api/ladder', (request, response) => {
    const raw = request.query['topic'];
    if (typeof raw !== 'string' || raw.trim() === '') {
      response.status(400).json({ error: 'Provide a topic, e.g. /api/ladder?topic=fourier transform' });
      return;
    }
    if (raw.length > MAX_TOPIC_LENGTH) {
      response.status(400).json({ error: `Topic must be ${MAX_TOPIC_LENGTH} characters or fewer.` });
      return;
    }
    // `availableTopics` travels with every ladder so a visitor who searches
    // something uncollected is offered a way forward instead of five empty
    // rungs. Collection is never triggered by a web request — see the note on
    // `createServer` — so the client has no way to ask for one.
    response.json({ ...store.ladder(raw, CURRENT_YEAR), availableTopics: store.climbableTopics() });
  });

  /** Collector health for the reliability console. */
  app.get('/api/reliability', (_request, response) => {
    const runs = store.runs();
    response.json({
      sources: store.health(),
      runs: runs.map((run) => ({
        runId: run.runId,
        sourceId: run.sourceId,
        collectorId: run.collectorId,
        topic: run.topic,
        collectedAt: run.collectedAt,
        rowCount: run.rowCount,
        templateVersion: run.templateVersion,
        verdict: run.report?.verdict ?? 'unchecked',
        findings: run.report?.findings ?? [],
        stats: run.report?.stats ?? null,
        healPrompt: run.healPrompt,
      })),
    });
  });

  /**
   * The heal loop, recomputed on demand.
   *
   * A GET rather than a POST even though the console calls it from a button:
   * it mutates nothing, spends nothing, and reaching Bright Data is exactly
   * what it does not do. Every figure in the response is produced by running
   * the same oracle the CLI runs, against the rows the collector really
   * returned before and after its repair.
   */
  app.get('/api/heals', (_request, response) => {
    const ids = store.health().map((source) => source.sourceId);
    response.json({ heals: listHealReplays(config, ids) });
  });

  app.get('/api/heals/:sourceId', (request, response) => {
    const replay = buildHealReplay(config, request.params.sourceId);
    if (replay === null) {
      response
        .status(404)
        .json({ error: `No complete heal trail on disk for "${request.params.sourceId}".` });
      return;
    }
    response.json(replay);
  });

  app.get('/api/runs/:runId', (request, response) => {
    const run = store.run(request.params.runId);
    if (run === null) {
      response.status(404).json({ error: `No run with id "${request.params.runId}".` });
      return;
    }
    response.json(run);
  });

  /**
   * Delivery endpoint for `bdata scraper create --deliver-webhook`.
   *
   * Guarded by a shared secret rather than left open, because an unauthenticated
   * write endpoint is an invitation regardless of how uninteresting the data
   * is. It is a read-only acknowledgement in this build — the store is loaded
   * from fixtures at boot — so it records receipt and returns.
   */
  app.post('/webhooks/collector', (request, response) => {
    const presented = request.header('x-libra-secret');
    if (presented !== config.webhookSecret) {
      response.status(401).json({ error: 'Bad or missing x-libra-secret header.' });
      return;
    }
    const rows = Array.isArray(request.body) ? request.body.length : 0;
    console.log(`Collector delivery received: ${rows} row(s)`);
    response.status(202).json({ accepted: rows });
  });

  app.use((_request, response) => {
    response.status(404).json({ error: 'Not found.' });
  });

  app.use((error: unknown, _request: Request, response: Response, _next: NextFunction) => {
    // Never leak a stack trace to a caller; log it and answer plainly.
    console.error(error);
    response.status(500).json({ error: 'Something failed while serving this request.' });
  });

  return app;
}

function main(): void {
  const config = loadConfig();
  const store = CollectionStore.load(config);
  const app = createServer(config, store);

  app.listen(config.port, () => {
    console.log(`Libra API listening on http://localhost:${config.port}`);
    console.log(`  ${store.registry.sources.length} sources, ${store.topics().length} topic(s) collected`);
    console.log('  Serving committed collector output. No credentials needed, no request can spend credits.');
  });
}

// Only start a server when run directly, so tests can import `createServer`.
if (process.argv[1]?.endsWith('server.ts') === true) main();
