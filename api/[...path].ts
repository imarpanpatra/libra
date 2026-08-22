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

import { existsSync, readdirSync } from 'node:fs';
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

/**
 * Everything the store reads is pulled in by `includeFiles` in vercel.json. If
 * that glob ever stops matching, `CollectionStore.load` throws while this
 * module is still evaluating, and a module-scope throw in a Vercel function is
 * reported as FUNCTION_INVOCATION_FAILED — the same opaque 500 on every route,
 * naming neither the file nor the reason.
 *
 * So the failure is caught and turned into an answer. The endpoint that would
 * have served data instead describes what it found on disk, which is the one
 * fact needed to fix the glob and is not otherwise visible from outside.
 */
function boot(): (request: never, response: never) => void {
  try {
    const store = CollectionStore.load(config);
    console.log(
      `Libra API ready: ${store.registry.sources.length} source(s), ` +
        `${store.topics().length} topic(s) from ${config.fixturesDir}`,
    );
    return createServer(config, store) as never;
  } catch (error) {
    const detail = {
      error: 'The API could not read its data files.',
      reason: error instanceof Error ? error.message : String(error),
      cwd: root,
      present: {
        'sources.yaml': existsSync(join(root, 'sources.yaml')),
        fixtures: existsSync(config.fixturesDir),
        contracts: existsSync(config.contractsDir),
        artifacts: existsSync(config.artifactsDir),
      },
      cwdContains: existsSync(root) ? readdirSync(root).slice(0, 40) : [],
    };
    console.error('Libra API failed to boot', detail);

    return ((_request: never, response: { statusCode: number; setHeader: (k: string, v: string) => void; end: (b: string) => void }) => {
      response.statusCode = 503;
      response.setHeader('Content-Type', 'application/json');
      response.end(JSON.stringify(detail, null, 2));
    }) as never;
  }
}

export default boot();
