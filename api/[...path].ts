/**
 * Libra's API, as a Vercel function.
 *
 * Vercel serves this and the built client from one origin, so the browser keeps
 * asking for `/api/ladder` exactly as it does behind the Vite dev proxy. No
 * client code changes to deploy, and nothing to keep in sync between the two
 * environments.
 *
 * The filename is a catch-all on purpose. `api/index.ts` would only answer
 * `/api/index`, leaving every real route to be patched back in with a rewrite;
 * `[...path]` makes Vercel route the whole `/api/*` space here natively, and
 * Express does the rest of the matching as it already does locally.
 *
 * Two things here are deliberate and easy to undo by accident.
 *
 * The config is built by hand rather than by `loadConfig()`. That function
 * derives the repository root from `import.meta.url`, which describes where the
 * *source* file sits. This function is bundled, so by the time it runs that
 * path points into the bundle and the three data directories are not below it.
 * Inside a lambda the files named by `includeFiles` are laid out relative to
 * the project root, and that is `process.cwd()`.
 *
 * The app is built once at module scope, not per request. Vercel reuses a warm
 * container across invocations, so the fixtures are read from disk once per
 * container rather than once per request. Building it inside the handler would
 * re-read the whole corpus on every call.
 */

import { join } from 'node:path';
import type { Config } from '../apps/api/src/config.ts';
import { createServer } from '../apps/api/src/server.ts';
import { CollectionStore } from '../apps/api/src/store/collection-store.ts';

const root = process.cwd();

const config: Config = {
  // Nothing listens here — Vercel owns the socket and hands us req/res. The
  // field exists because `Config` describes the local server too.
  port: 0,
  webhookSecret: process.env['LIBRA_WEBHOOK_SECRET'] ?? 'unused-on-vercel',
  fixturesDir: join(root, 'fixtures'),
  contractsDir: join(root, 'contracts'),
  artifactsDir: join(root, 'artifacts'),
};

const store = CollectionStore.load(config);

// Logged once per cold start. If a deploy ever bundles without the data files,
// this line says so in the function log before any request looks broken.
console.log(
  `Libra API ready: ${store.registry.sources.length} source(s), ` +
    `${store.topics().length} topic(s) from ${config.fixturesDir}`,
);

export default createServer(config, store);
