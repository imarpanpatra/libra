import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { parse as parseYaml } from 'yaml';
import {
  buildLadder,
  canonicaliseRow,
  classifyRung,
  parseYear,
  toResource,
  type Ladder,
  type OracleReport,
  type Resource,
  type Source,
  type SourceRegistry,
  sourceRegistrySchema,
} from '@libra/core';
import type { Config } from '../config.ts';

/**
 * The read model behind every endpoint.
 *
 * Fixtures are loaded once at boot and held in memory. That is not a
 * performance decision — the whole corpus is a few hundred rows — it is so the
 * API has no database to install, no migration to run, and no service to start
 * before it works. The repository shape below is deliberately narrow so a real
 * store can replace it later without touching the routes.
 */

/** One collector run, as written by `npm run collect`. */
export interface StoredRun {
  runId: string;
  sourceId: string;
  collectorId: string;
  topic: string;
  sourceUrl: string;
  templateVersion: 'production' | 'dev';
  collectedAt: string;
  rowCount: number;
  report: OracleReport | null;
  healPrompt: string | null;
  rows: Array<Record<string, unknown>>;
}

export interface SourceHealth {
  sourceId: string;
  name: string;
  operator: string;
  homepage: string;
  collectorId: string | null;
  rungs: string[];
  /** Rows contributed across every run, not just the most recent one. */
  totalRows: number;
  runCount: number;
  /** Null when the source has never been collected. */
  lastRun: {
    runId: string;
    collectedAt: string;
    rowCount: number;
    verdict: 'pass' | 'fail' | 'unchecked';
    findingCount: number;
    templateVersion: 'production' | 'dev';
  } | null;
}

export class CollectionStore {
  readonly #registry: SourceRegistry;
  readonly #runs: StoredRun[];
  readonly #resources: Resource[];

  private constructor(registry: SourceRegistry, runs: StoredRun[]) {
    this.#registry = registry;
    this.#runs = runs;
    this.#resources = runs.flatMap((run) => toResources(run, registry));
  }

  static load(config: Config): CollectionStore {
    const registryPath = join(config.fixturesDir, '..', 'sources.yaml');
    const registry = sourceRegistrySchema.parse(
      parseYaml(readFileSync(registryPath, 'utf8')) as unknown,
    );
    return new CollectionStore(registry, readFixtures(config.fixturesDir));
  }

  get registry(): SourceRegistry {
    return this.#registry;
  }

  /** Topics that have at least one collected resource, alphabetically. */
  topics(): string[] {
    return [...new Set(this.#runs.map((run) => run.topic))].sort();
  }

  /**
   * Topics worth offering a learner, which is not the same as topics collected.
   *
   * The test fixture is collected under `books` and `books-constant`, and those
   * are page states rather than subjects: `books-constant` is the run where
   * every card shows the site footer notice instead of its own licence. Listed
   * beside `calculus` and `genetics` they read as debris, and the first thing
   * anyone asked on seeing them was what they were.
   *
   * They are not hidden, only unadvertised. Both remain in {@link topics}, in
   * the corpus totals, and in full on the reliability console, which is where a
   * deliberately broken run belongs. A topic is offered here when at least one
   * source that is not a fixture has been collected for it, so this cannot
   * drift from the registry the way a hardcoded exclusion list would.
   */
  climbableTopics(): string[] {
    const fixtures = new Set(
      this.#registry.sources.filter((source) => source.fixture).map((source) => source.id),
    );
    const climbable = this.#runs
      .filter((run) => !fixtures.has(run.sourceId))
      .map((run) => run.topic);
    return [...new Set(climbable)].sort();
  }

  /**
   * Builds the ladder for a topic.
   *
   * Matching is case-insensitive and trimmed, because the topic arrives from a
   * URL a person typed. An unknown topic yields an empty ladder rather than a
   * 404, with `collected: false` so the client can say which kind of empty it
   * is.
   */
  /** Whether any collector has ever been run for this topic. */
  hasCollected(topic: string): boolean {
    const needle = topic.trim().toLowerCase();
    return this.#runs.some((run) => run.topic.toLowerCase() === needle);
  }

  ladder(topic: string, currentYear: number): Ladder & { collected: boolean } {
    const needle = topic.trim().toLowerCase();
    // Matched on the topic the row was actually collected for, not on whether
    // its source happens to have *a* run for this topic. The old test admitted
    // every resource from any source with a matching run, so once arXiv had been
    // asked about genetics, its calculus rows were candidates for the genetics
    // ladder too and only the text filter kept them out. Provenance carries the
    // question each row answered, so the ladder can select on it exactly.
    const matching = this.#resources.filter(
      (resource) => resource.provenance.topic.trim().toLowerCase() === needle,
    );
    return {
      ...buildLadder(
        matching,
        { topic: topic.trim(), definitions: this.#registry.rungs },
        currentYear,
      ),
      // The important part of this response. An empty rung means one of two
      // opposite things — nobody publishes accessible material on this topic,
      // or Libra never looked — and the rungs alone cannot tell them apart.
      // Asserting the first when the truth is the second would be exactly the
      // confident wrongness the reliability console exists to catch.
      collected: this.hasCollected(topic),
    };
  }

  runs(): StoredRun[] {
    return [...this.#runs].sort((a, b) => b.collectedAt.localeCompare(a.collectedAt));
  }

  run(runId: string): StoredRun | null {
    return this.#runs.find((entry) => entry.runId === runId) ?? null;
  }

  /** Per-source health for the reliability console. */
  health(): SourceHealth[] {
    return this.#registry.sources.map((source) => {
      const mine = this.#runs.filter((run) => run.sourceId === source.id);
      const latest = [...mine].sort((a, b) => b.collectedAt.localeCompare(a.collectedAt))[0];

      return {
        sourceId: source.id,
        // Everything this source has contributed, across every run. The console
        // used to print the last run's count under a column headed "Rows",
        // which read as the source's total and was not: Project Gutenberg
        // showed 25 while holding 138 across six topics.
        totalRows: mine.reduce((sum, run) => sum + run.rowCount, 0),
        runCount: mine.length,
        name: source.name,
        operator: source.operator,
        homepage: source.homepage,
        collectorId: source.scraper.collector_id,
        rungs: source.rungs,
        lastRun:
          latest === undefined
            ? null
            : {
                runId: latest.runId,
                collectedAt: latest.collectedAt,
                rowCount: latest.rowCount,
                verdict: latest.report === null ? 'unchecked' : latest.report.verdict,
                findingCount: latest.report?.findings.length ?? 0,
                templateVersion: latest.templateVersion,
              },
      };
    });
  }
}

/** Reads every `fixtures/<source>/<topic>.json` into memory. */
function readFixtures(fixturesDir: string): StoredRun[] {
  if (!existsSync(fixturesDir)) return [];
  const runs: StoredRun[] = [];

  for (const sourceDir of readdirSync(fixturesDir, { withFileTypes: true })) {
    if (!sourceDir.isDirectory()) continue;
    const dir = join(fixturesDir, sourceDir.name);

    for (const file of readdirSync(dir)) {
      if (!file.endsWith('.json')) continue;
      try {
        runs.push(JSON.parse(readFileSync(join(dir, file), 'utf8')) as StoredRun);
      } catch (error) {
        // One malformed fixture must not stop the server: the remaining
        // sources are still serviceable, and a visible warning beats a boot
        // failure that hides which file is at fault.
        console.warn(
          `Skipping unreadable fixture ${sourceDir.name}/${file}: ` +
            (error instanceof Error ? error.message : String(error)),
        );
      }
    }
  }
  return runs;
}

/** Converts a stored run's raw rows into resources. */
function toResources(run: StoredRun, registry: SourceRegistry): Resource[] {
  const source = registry.sources.find((entry) => entry.id === run.sourceId);
  if (source === undefined) return [];

  return run.rows
    .map((row) => buildResource(row, run, source))
    .filter((resource): resource is Resource => resource !== null);
}

function buildResource(
  row: Record<string, unknown>,
  run: StoredRun,
  source: Source,
): Resource | null {
  const canonical = canonicaliseRow(row);
  const authors = canonical['authors'];
  const rung = classifyRung(source, {
    title: String(canonical['title'] ?? ''),
    summary: String(canonical['summary'] ?? ''),
    year: parseYear(canonical['year']),
    // Gutenberg states author lifespans, which is the only reliable signal of
    // when a work is actually from — its date field is the digitisation date.
    authors: Array.isArray(authors) ? authors.map(String) : [],
  });

  return toResource(row, {
    sourceId: source.id,
    rung,
    defaultFormat: source.default_format,
    licenceIsItemLevel: source.licence_item_level,
    provenance: {
      collectorId: run.collectorId,
      snapshotId: null,
      topic: run.topic,
      // The item's own page when the row carries one, otherwise the listing
      // it came from. Read through the canonical alias, since each scraper
      // names this field differently.
      sourceUrl: typeof canonical['url'] === 'string' ? canonical['url'] : run.sourceUrl,
      collectedAt: run.collectedAt,
      templateVersion: run.templateVersion,
    },
  });
}
