import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Runtime configuration.
 *
 * There is deliberately no "live mode" here. Serving a ladder never calls
 * Bright Data — it reads collector output committed under `fixtures/` — so a
 * flag claiming otherwise would describe behaviour this service does not have.
 * Collection is done by the CLI scripts and the nightly CI job, which read
 * `BRIGHTDATA_API_KEY` themselves.
 *
 * The practical consequence is the good one: `npm run dev` works with no
 * account, and no web request can spend money.
 */

export const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

export interface Config {
  port: number;
  webhookSecret: string;
  fixturesDir: string;
  contractsDir: string;
  /** Raw collector output and heal journals, replayed by the console. */
  artifactsDir: string;
}

export function loadConfig(): Config {
  const port = Number(process.env['PORT'] ?? 8787);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new RangeError(`PORT must be a valid port number, got "${process.env['PORT']}".`);
  }

  return {
    port,
    webhookSecret: process.env['LIBRA_WEBHOOK_SECRET'] ?? 'change-me',
    fixturesDir: join(REPO_ROOT, 'fixtures'),
    contractsDir: join(REPO_ROOT, 'contracts'),
    artifactsDir: join(REPO_ROOT, 'artifacts'),
  };
}
