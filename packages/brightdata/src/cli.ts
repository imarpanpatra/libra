import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import {
  BrightDataProtocolError,
  BrightDataTimeoutError,
  classifyCliFailure,
} from './errors.ts';

/**
 * Typed wrapper around the Bright Data CLI.
 *
 * The CLI is invoked by resolving `@brightdata/cli`'s own entry point and
 * running it with the current Node binary, rather than shelling out to `npx`.
 * That avoids a shell entirely — no quoting rules, no injection surface from
 * URLs or heal prompts, and identical behaviour on Windows and POSIX, where
 * `npx` is a `.cmd` shim and a script respectively.
 */

/** `bdata scraper create <url> <description>` caps the description. */
export const MAX_CREATE_DESCRIPTION_CHARS = 500;
/** `bdata scraper heal <collector_id> <prompt>` caps the prompt. */
export const MAX_HEAL_PROMPT_CHARS = 1000;

/** Collector ids are `c_` followed by lowercase alphanumerics. */
export const COLLECTOR_ID = /^c_[a-z0-9]+$/i;

export interface CommandResult {
  stdout: string;
  stderr: string;
  code: number | null;
}

/**
 * Runs one CLI invocation. Injectable so the heal loop can be tested against
 * recorded transcripts instead of a live account.
 */
export type CommandRunner = (args: readonly string[], timeoutMs: number) => Promise<CommandResult>;

const require = createRequire(import.meta.url);

interface CliManifest {
  bin?: string | Record<string, string>;
  main?: string;
}

let cachedCliEntry: string | null = null;

/**
 * Locates the installed CLI's entry script by reading its manifest.
 *
 * Reading `bin` rather than hardcoding a path means a CLI upgrade that moves
 * its entry point does not silently break Libra — and the version judges get
 * from `npm install` is the version that runs.
 */
function resolveCliEntry(): string {
  if (cachedCliEntry !== null) return cachedCliEntry;

  const manifestPath = require.resolve('@brightdata/cli/package.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as CliManifest;
  const relative =
    typeof manifest.bin === 'string'
      ? manifest.bin
      : (manifest.bin?.['bdata'] ?? manifest.bin?.['brightdata'] ?? manifest.main);

  if (relative === undefined) {
    throw new Error('@brightdata/cli declares no bin or main entry point.');
  }
  cachedCliEntry = join(dirname(manifestPath), relative);
  return cachedCliEntry;
}

export const spawnRunner: CommandRunner = (args, timeoutMs) =>
  new Promise((resolve, reject) => {
    execFile(
      process.execPath,
      [resolveCliEntry(), ...args],
      { timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024, windowsHide: true },
      (error, stdout, stderr) => {
        if (error && (error as NodeJS.ErrnoException).code === 'ETIMEDOUT') {
          reject(new BrightDataTimeoutError(args.slice(0, 2).join(' '), timeoutMs / 1000));
          return;
        }
        resolve({
          stdout,
          stderr,
          code: error ? ((error as NodeJS.ErrnoException & { code?: number }).code ?? 1) : 0,
        });
      },
    );
  });

/**
 * Pulls the JSON payload out of CLI stdout.
 *
 * The CLI prefixes progress lines before the final payload when a run takes
 * minutes, so parsing the whole buffer is not enough. This finds the outermost
 * JSON value and parses that.
 */
export function extractJson(stdout: string, operation: string): unknown {
  const trimmed = stdout.trim();
  if (trimmed === '') throw new BrightDataProtocolError(operation, '(empty stdout)');

  try {
    return JSON.parse(trimmed);
  } catch {
    // Fall through to locating an embedded payload.
  }

  const start = trimmed.search(/[[{]/);
  if (start !== -1) {
    const opener = trimmed[start];
    const closer = opener === '[' ? ']' : '}';
    const end = trimmed.lastIndexOf(closer);
    if (end > start) {
      try {
        return JSON.parse(trimmed.slice(start, end + 1));
      } catch {
        // Fall through to the protocol error below.
      }
    }
  }
  throw new BrightDataProtocolError(operation, trimmed);
}

const createEnvelope = z.object({
  collector_id: z.string().regex(COLLECTOR_ID),
  name: z.string().optional(),
  status: z.string().optional(),
});

const healEnvelope = z.object({
  collector_id: z.string().regex(COLLECTOR_ID),
  status: z.string(),
  next_step: z.string().optional(),
  /**
   * Rows produced by the PROPOSED template, returned with the approval gate.
   *
   * This is the only way to see a healed template's output before deciding on
   * it. A heal is saved to draft only once approved, so running the collector
   * at `--version=dev` beforehand returns the current production output and
   * tells you nothing about the fix. Verified the hard way: a heal whose
   * preview showed corrected values was checked with a dev run, which returned
   * the old broken values, and a good fix was very nearly rejected.
   */
  preview_result: z.array(z.record(z.unknown())).optional(),
  diff_summary: z.string().optional(),
});

export interface CreatedScraper {
  collectorId: string;
  name: string;
  status: string;
}

export interface HealOutcome {
  collectorId: string;
  /** Raw CLI status, e.g. `awaiting_approval`, `done`, `failed`. */
  status: string;
  awaitingApproval: boolean;
  nextStep: string | null;
  /** Output of the proposed template. Empty when the heal returned none. */
  previewRows: Array<Record<string, unknown>>;
  diffSummary: string | null;
}

export interface ScraperClientOptions {
  /** Overrides the stored credential. Used in CI. */
  apiKey?: string | undefined;
  run?: CommandRunner;
}

export class ScraperClient {
  readonly #run: CommandRunner;
  readonly #apiKey: string | undefined;

  constructor(options: ScraperClientOptions = {}) {
    this.#run = options.run ?? spawnRunner;
    this.#apiKey = options.apiKey;
  }

  #withAuth(args: readonly string[]): string[] {
    return this.#apiKey === undefined ? [...args] : ['--api-key', this.#apiKey, ...args];
  }

  async #exec(
    args: readonly string[],
    timeoutSeconds: number,
    operation: string,
    collectorId?: string,
  ): Promise<unknown> {
    // Give the child a grace margin over the CLI's own polling timeout so the
    // CLI reports its structured timeout instead of being killed mid-write.
    const result = await this.#run(this.#withAuth(args), (timeoutSeconds + 30) * 1000);
    if (result.code !== 0) {
      throw classifyCliFailure(operation, result.code, result.stderr, collectorId);
    }
    return extractJson(result.stdout, operation);
  }

  /**
   * Generates a scraper from a natural-language description.
   *
   * Takes 5-25 minutes. `deliverWebhook` wires the collector to POST results
   * straight into Libra's API, which is what makes the Collector ID a live
   * data source rather than something only the CLI can reach.
   *
   * @throws {RangeError} when the description exceeds the CLI's 500-character
   *   limit — checked before spawning, since the alternative is discovering it
   *   after a twenty-minute wait.
   */
  async create(input: {
    url: string;
    description: string;
    name: string;
    deliverWebhook?: string | undefined;
    timeoutSeconds?: number;
  }): Promise<CreatedScraper> {
    if (input.description.length > MAX_CREATE_DESCRIPTION_CHARS) {
      throw new RangeError(
        `Scraper description is ${input.description.length} characters; the CLI accepts ${MAX_CREATE_DESCRIPTION_CHARS}.`,
      );
    }
    const timeoutSeconds = input.timeoutSeconds ?? 1500;
    const args = [
      'scraper',
      'create',
      input.url,
      input.description,
      '--name',
      input.name,
      '--timeout',
      String(timeoutSeconds),
      '--json',
    ];
    if (input.deliverWebhook !== undefined) args.push('--deliver-webhook', input.deliverWebhook);

    const parsed = createEnvelope.safeParse(await this.#exec(args, timeoutSeconds, 'scraper create'));
    if (!parsed.success) {
      throw new BrightDataProtocolError('scraper create', JSON.stringify(parsed.error.issues));
    }
    return {
      collectorId: parsed.data.collector_id,
      name: parsed.data.name ?? input.name,
      status: parsed.data.status ?? 'unknown',
    };
  }

  /**
   * Runs a collector and returns its rows.
   *
   * @param input.sync    Uses the synchronous endpoint, which the server caps
   *   at 25-50 seconds and accepts a single URL. Good for an interactive
   *   request, useless for a batch.
   * @param input.version Pass `dev` to run a healed-but-unapproved template.
   *   This is what lets Libra verify a fix before promoting it.
   */
  async run(input: {
    collectorId: string;
    urls: readonly string[];
    sync?: boolean;
    version?: 'dev' | 'production';
    timeoutSeconds?: number;
  }): Promise<Array<Record<string, unknown>>> {
    if (input.urls.length === 0) throw new RangeError('scraper run needs at least one URL.');
    if (input.sync === true && input.urls.length > 1) {
      throw new RangeError('Sync mode accepts a single URL. Drop --sync for a batch.');
    }

    const timeoutSeconds = input.timeoutSeconds ?? (input.urls.length > 1 ? 3600 : 600);
    const args = ['scraper', 'run', input.collectorId];

    if (input.urls.length === 1) args.push(input.urls[0] as string);
    else args.push('--urls', input.urls.join(','));

    if (input.sync === true) args.push('--sync');

    // `--version=dev`, not `--version dev`.
    //
    // The CLI registers a program-level `-v, --version` that prints its own
    // version number, and in the space-separated form that global option wins
    // over the subcommand's identically-named one: the process prints "0.3.5"
    // and exits 0 without running anything. The equals form binds to the
    // subcommand correctly. Verified against @brightdata/cli 0.3.5.
    //
    // `production` is the default, so it is never passed explicitly.
    if (input.version === 'dev') args.push('--version=dev');
    args.push('--timeout', String(timeoutSeconds), '--json');

    const payload = await this.#exec(args, timeoutSeconds, 'scraper run');
    if (Array.isArray(payload)) return payload as Array<Record<string, unknown>>;
    // A single-row run is sometimes returned unwrapped.
    if (payload !== null && typeof payload === 'object') {
      return [payload as Record<string, unknown>];
    }
    throw new BrightDataProtocolError('scraper run', JSON.stringify(payload));
  }

  /**
   * Asks the AI healer to repair a collector in place.
   *
   * Deliberately does NOT pass `--auto-approve`. Libra approves only after the
   * healed `dev` template has been run and checked by the oracle, so an
   * unverified fix can never reach production.
   */
  async heal(input: {
    collectorId: string;
    prompt: string;
    verifyUrl?: string | undefined;
    timeoutSeconds?: number;
  }): Promise<HealOutcome> {
    if (input.prompt.length > MAX_HEAL_PROMPT_CHARS) {
      throw new RangeError(
        `Heal prompt is ${input.prompt.length} characters; the CLI accepts ${MAX_HEAL_PROMPT_CHARS}.`,
      );
    }
    const timeoutSeconds = input.timeoutSeconds ?? 900;
    const args = ['scraper', 'heal', input.collectorId, input.prompt];
    if (input.verifyUrl !== undefined) args.push('--url', input.verifyUrl);
    args.push('--timeout', String(timeoutSeconds), '--json');

    const parsed = healEnvelope.safeParse(
      await this.#exec(args, timeoutSeconds, 'scraper heal', input.collectorId),
    );
    if (!parsed.success) {
      throw new BrightDataProtocolError('scraper heal', JSON.stringify(parsed.error.issues));
    }
    return {
      collectorId: parsed.data.collector_id,
      status: parsed.data.status,
      awaitingApproval: parsed.data.status === 'awaiting_approval',
      nextStep: parsed.data.next_step ?? null,
      previewRows: parsed.data.preview_result ?? [],
      diffSummary: parsed.data.diff_summary ?? null,
    };
  }

  /**
   * Accepts or rejects a pending heal.
   *
   * @param input.accept `false` rejects the proposed fix and leaves production
   *   on the previous template — the rollback path taken when the healed
   *   template fails its verification run.
   */
  async decide(input: {
    collectorId: string;
    accept: boolean;
    timeoutSeconds?: number;
  }): Promise<{ collectorId: string; status: string }> {
    const timeoutSeconds = input.timeoutSeconds ?? 900;
    const args = ['scraper', 'approve', input.collectorId];
    if (input.accept) args.push('--auto-save');
    else args.push('--reject');
    args.push('--timeout', String(timeoutSeconds), '--json');

    const payload = await this.#exec(args, timeoutSeconds, 'scraper approve', input.collectorId);
    const parsed = healEnvelope.partial().safeParse(payload);
    return {
      collectorId: parsed.success ? (parsed.data.collector_id ?? input.collectorId) : input.collectorId,
      status: parsed.success ? (parsed.data.status ?? 'unknown') : 'unknown',
    };
  }
}
