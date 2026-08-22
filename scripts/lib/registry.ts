import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';
import {
  parseContract,
  type Source,
  type SourceContract,
  type SourceRegistry,
  sourceRegistrySchema,
} from '../../packages/core/src/index.ts';

/** Repository root, resolved from this file rather than the working directory. */
export const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

export function loadRegistry(): SourceRegistry {
  const raw = readFileSync(join(REPO_ROOT, 'sources.yaml'), 'utf8');
  return sourceRegistrySchema.parse(parseYaml(raw));
}

export function findSource(registry: SourceRegistry, id: string): Source {
  const source = registry.sources.find((entry) => entry.id === id);
  if (source === undefined) {
    const known = registry.sources.map((entry) => entry.id).join(', ');
    throw new Error(`Unknown source "${id}". Declared sources: ${known}`);
  }
  return source;
}

/**
 * Loads a source's extraction contract.
 *
 * @returns The contract, or null when none has been written yet. A missing
 *   contract is a real state during development — a collector exists before
 *   anyone has seen enough of its output to describe a healthy run — so it is
 *   reported rather than thrown, and collection continues unchecked with a
 *   warning instead of failing.
 */
export function loadContract(sourceId: string): SourceContract | null {
  const path = join(REPO_ROOT, 'contracts', `${sourceId}.yaml`);
  if (!existsSync(path)) return null;
  return parseContract(readFileSync(path, 'utf8'));
}

/** Builds a source's search URL for a topic. */
export function searchUrlFor(source: Source, topic: string): string {
  return source.search_url.replace('{query}', encodeURIComponent(topic));
}

/** Filesystem-safe slug for a topic, used as a fixture filename. */
export function topicSlug(topic: string): string {
  return topic
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}
