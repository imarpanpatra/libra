// The Vercel entrypoint, deliberately one line of plain JavaScript.
//
// Vercel transpiles a function's own file but does not bundle what it imports,
// and it does not ship TypeScript sources into the lambda. An entrypoint that
// imported `../apps/api/src/server.ts` therefore deployed fine and then died on
// every request with ERR_MODULE_NOT_FOUND, because at runtime that path holds
// nothing and Node cannot execute .ts regardless.
//
// So the whole API — its own modules, @libra/core, express — is bundled ahead
// of time by `npm run build:fn` into a single self-contained .mjs, and this
// file just re-exports it. Nothing here needs resolving at runtime except the
// one file below, which `includeFiles` in vercel.json puts next to it.
export { default } from '../apps/api/dist/vercel-app.mjs';
