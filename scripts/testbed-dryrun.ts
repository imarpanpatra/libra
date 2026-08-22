/**
 * Openshelf, checked offline.
 *
 * The expensive half of a heal is the Bright Data round trip: a collector run,
 * an AI refactor job, minutes of waiting and credits spent. The half that
 * decides whether the fixture is any good is free — does the contract pass the
 * intact page, does it fail each broken one, and does the failure carry enough
 * evidence to write a repair prompt from.
 *
 * This answers all three against the real HTML on disk, without deploying,
 * creating a collector, or spending a credit. If a break does not fire here it
 * will not fire against the deployed page either, and finding that out now is
 * free instead of costing a run.
 *
 * It also guards the thing that would quietly ruin the fixture: the three pages
 * are hand-written HTML, so nothing stops their catalogues drifting apart. A
 * "break" detected because page two lists different books is not a break at
 * all, so the catalogues are compared before any verdict is trusted.
 *
 *   npm run testbed
 *   npm run testbed -- --site ../elsewhere/openshelf
 */

import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';
import {
  buildHealPrompt,
  canonicaliseRow,
  runOracle,
  sourceContractSchema,
  type OracleReport,
  type Row,
} from '@libra/core';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Openshelf is its own repository, checked out beside this one by default. */
function siteRoot(): string {
  const flag = process.argv.indexOf('--site');
  const given = flag === -1 ? null : process.argv[flag + 1];
  return given === undefined || given === null
    ? join(REPO_ROOT, '..', 'openshelf')
    : resolve(given);
}

const EXPECTED_BOOKS = 15;

/**
 * dotAll and a lazy group rather than a `[\s\S]` class.
 *
 * Both match the same thing; only one survives being pasted through a shell
 * that eats backslashes, which cost an afternoon once already.
 */
function inner(chunk: string, className: string): string {
  const match = new RegExp('class="' + className + '[^"]*"[^>]*>(.*?)</', 's').exec(chunk);
  if (match?.[1] === undefined) return '';
  return match[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
}

interface Extracted {
  rows: Record<string, unknown>[];
  titles: string[];
}

/** What a Discovery-only collector would pull off one page, in one load. */
function extract(file: string): Extracted {
  const html = readFileSync(file, 'utf8');
  const cards = html.split('<article class="book">').slice(1);
  if (cards.length !== EXPECTED_BOOKS) {
    throw new Error(
      `${file}: expected ${EXPECTED_BOOKS} books, found ${cards.length}. ` +
        'The markup changed — update EXPECTED_BOOKS or fix the page.',
    );
  }

  const rows = cards.map((card) => ({
    title: inner(card, 'book-title'),
    url: /href="([^"]+)"/.exec(card)?.[1] ?? '',
    author: inner(card, 'book-author'),
    year: inner(card, 'book-year'),
    licence: inner(card, 'book-licence'),
  }));

  return { rows, titles: rows.map((row) => String(row['title'])) };
}

function check(rows: Record<string, unknown>[]): OracleReport {
  return runOracle(
    rows.map((row) => canonicaliseRow(row) as Row),
    contract,
    { observedKeys: [...new Set(rows.flatMap((row) => Object.keys(row)))] },
  );
}

const contract = sourceContractSchema.parse(
  parseYaml(readFileSync(join(REPO_ROOT, 'contracts', 'libra-testbed.yaml'), 'utf8')),
);

const SITE = siteRoot();
const CASES = [
  { label: '/            intact', file: 'index.html', expect: 'pass' },
  { label: '/broken/     renamed', file: 'broken/index.html', expect: 'fail' },
  { label: '/constant/   constant', file: 'constant/index.html', expect: 'fail' },
] as const;

console.log('Openshelf dry run — no deploy, no collector, no credits.');
console.log(`Site: ${SITE}\n`);

let failures = 0;
const catalogues: string[][] = [];

for (const testCase of CASES) {
  const { rows, titles } = extract(join(SITE, testCase.file));
  catalogues.push(titles);

  const report = check(rows);
  const ok = report.verdict === testCase.expect;
  if (!ok) failures += 1;

  const filled = rows.filter((row) => String(row['licence'] ?? '') !== '');
  const distinct = new Set(filled.map((row) => String(row['licence']))).size;

  console.log(
    `${ok ? 'OK ' : 'BAD'}  ${testCase.label}  cards=${rows.length}` +
      `  licence ${filled.length}/${rows.length}  distinct=${distinct}` +
      `  verdict=${report.verdict} (expected ${testCase.expect})`,
  );
  for (const finding of report.findings) {
    console.log(`        - ${finding.code} / ${finding.field ?? '-'}: ${finding.evidence.observed}`);
    if (finding.evidence.samples[0] !== undefined) {
      console.log(`          sample: ${JSON.stringify(finding.evidence.samples[0]).slice(0, 68)}`);
    }
  }
  if (report.verdict === 'fail') {
    console.log(`        heal prompt: ${buildHealPrompt(report, 'openshelf').text.length} chars`);
  }
}

// Drift check. Compared last so the verdicts above are still printed when it
// fires — knowing which page diverged is more useful than an early exit.
const [first, ...rest] = catalogues;
const drifted = rest.some(
  (titles) => first === undefined || titles.join('|') !== first.join('|'),
);
if (drifted) {
  failures += 1;
  console.log('\nBAD  The three pages list different books.');
  console.log('     They must differ only in licence markup, or a "break" means nothing.');
} else {
  console.log(`\nAll three pages list the same ${EXPECTED_BOOKS} books.`);
}

console.log(failures === 0 ? 'All checks behaved as designed.' : `${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
