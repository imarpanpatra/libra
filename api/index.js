// The Vercel entrypoint. Plain JavaScript on purpose.
//
// Vercel transpiles a function's own file but does not bundle what it imports,
// and it does not ship TypeScript into the lambda. An entrypoint that imported
// `../apps/api/src/server.ts` deployed fine and then died on every request with
// ERR_MODULE_NOT_FOUND. So the whole API is bundled ahead of time by
// `npm run build:fn` into one self-contained .mjs and this file re-exports it;
// `includeFiles` in vercel.json puts that file, and the data, alongside.
//
// A catch-all filename (`api/[...path].js`) was tried first and routed only one
// segment: `/api/heals` answered and `/api/heals/arxiv` returned Vercel's own
// 404. Hence the explicit rewrite in vercel.json, which sends the whole `/api`
// space here.

import app from '../apps/api/dist/vercel-app.mjs';

/**
 * Restores the path Express should match on.
 *
 * The rewrite carries the original path in `__path` rather than trusting the
 * platform to forward `request.url` unchanged, because that is exactly the
 * behaviour that differs between Vercel's routing versions and it is not worth
 * a deploy cycle to discover which one is live. The capture is unambiguous.
 */
export default function handler(request, response) {
  const url = new URL(request.url ?? '/', 'http://localhost');
  const captured = url.searchParams.get('__path');

  if (captured !== null) {
    url.searchParams.delete('__path');
    const query = url.searchParams.toString();
    request.url = `/api/${captured}${query === '' ? '' : `?${query}`}`;
  }

  return app(request, response);
}
