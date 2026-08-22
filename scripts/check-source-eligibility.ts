#!/usr/bin/env node
/**
 * Fails the build if any source in `sources.yaml` is not provably eligible
 * under the hackathon rules.
 *
 * The rules say: public data only, no government sites, nothing behind a login
 * or a paywall, no personal data. Those are easy to honour on the day you read
 * them and easy to forget at 2am when you are adding one more source. So they
 * are checked by CI rather than remembered, and a source with a missing or
 * hand-waved justification fails the build exactly like a failing test.
 *
 * Usage: npm run lint:sources
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';
import { sourceRegistrySchema } from '../packages/core/src/model/types.ts';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

interface Violation {
  sourceId: string;
  problem: string;
}

/**
 * Domain suffixes and operator words that indicate a government body.
 *
 * The domain check is a backstop, not the primary test: `.org` tells you
 * nothing, so the real decision is recorded in each source's `operator` field
 * and reviewed by a human. This catches the case where someone adds a source
 * and copies a neighbouring eligibility block without re-reading it.
 */
const GOVERNMENT_DOMAIN = /\.(gov|mil)(\.[a-z]{2})?$|\.gov\.[a-z]{2}$|\.nic\.in$|\.gov\.in$/i;

const GOVERNMENT_OPERATOR =
  /\b(government|ministry|department of|federal|national institutes?|state of|municipal|council of)\b/i;

function hostOf(url: string): string {
  return new URL(url).hostname.toLowerCase();
}

function checkRegistry(): Violation[] {
  const raw = readFileSync(join(REPO_ROOT, 'sources.yaml'), 'utf8');
  const registry = sourceRegistrySchema.parse(parseYaml(raw));
  const violations: Violation[] = [];
  const seen = new Set<string>();

  for (const source of registry.sources) {
    const add = (problem: string): void => {
      violations.push({ sourceId: source.id, problem });
    };

    if (seen.has(source.id)) add('duplicate source id');
    seen.add(source.id);

    // The schema already forces the five booleans to their required values, so
    // reaching here means they are correct. What it cannot judge is whether
    // the declaration matches reality — that is what follows.
    if (GOVERNMENT_DOMAIN.test(hostOf(source.homepage))) {
      add(`homepage ${source.homepage} is on a government domain but declares government: false`);
    }
    if (GOVERNMENT_OPERATOR.test(source.operator)) {
      add(`operator "${source.operator}" reads as a government body but declares government: false`);
    }
    if (!source.homepage.startsWith('https://')) {
      add('homepage must be https');
    }
    if (!source.search_url.startsWith(new URL(source.homepage).origin)) {
      add(`search_url is not on the declared homepage origin (${source.homepage})`);
    }
    if (!source.eligibility.robots_reviewed) {
      add('robots.txt has not been reviewed for this source');
    }
    // A justification that merely restates the booleans is not a justification:
    // it has to name who runs the site, because "not a government site" is a
    // claim about an operator, and the operator is the thing being judged.
    //
    // `individual` joined the list when the controlled test fixture arrived. One
    // person is a real operator category the original vocabulary missed, and the
    // alternative was wording that justification to catch `private` -- a word
    // meant here for private universities. Widening the list in the open beats a
    // source that passes on a technicality.
    if (!/\b(non-?profit|private|foundation|university|archive|independent|wikimedia|individual)\b/i.test(
      source.eligibility.justification,
    )) {
      add('justification does not identify who operates the site');
    }
  }

  for (const excluded of registry.excluded) {
    if (seen.has(excluded.id)) {
      violations.push({ sourceId: excluded.id, problem: 'listed as both active and excluded' });
    }
  }

  return violations;
}

function main(): void {
  let violations: Violation[];
  try {
    violations = checkRegistry();
  } catch (error) {
    console.error('sources.yaml did not parse as a valid registry:\n');
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
    return;
  }

  if (violations.length === 0) {
    console.log('All sources are eligible: public, non-government, no login, no paywall.');
    return;
  }

  console.error(`${violations.length} source eligibility violation(s):\n`);
  for (const violation of violations) {
    console.error(`  ${violation.sourceId}: ${violation.problem}`);
  }
  console.error('\nFix sources.yaml, or remove the source. The rules are not negotiable.');
  process.exitCode = 1;
}

main();
