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
 *   npm run testbed                                    # the files on disk
 *   npm run testbed -- --site https://openshelf-l5da.onrender.com
 *   npm run testbed -- --site ../elsewhere/openshelf
 *
 * Pointing it at the deployed URL tests something the disk copy cannot: that
 * what the host actually serves still carries the markup the collector reads.
 * A build step, a CDN rewrite or a half-finished deploy can all break that
 * without touching a file in the repository.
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

/**
 * Where to read Openshelf from: its own repository beside this one by default.
 *
 * Three spellings are accepted, and the third is the one that matters. `npm
 * run testbed -- --site URL` looks correct and does not work: npm treats
 * `--site` as one of its own config flags and strips it before the script is
 * called, leaving a bare URL behind. Silently falling back to the local copy
 * then reports on the wrong pages, which is worse than an error. So a bare
 * argument is honoured too, and the site in use is printed on every run.
 */
function siteRoot(): string {
  const args = process.argv.slice(2);

  const flagIndex = args.indexOf('--site');
  const inline = args.find((arg) => arg.startsWith('--site='));
  const bare = args.find((arg) => !arg.startsWith('-'));

  const given =
    flagIndex !== -1 && args[flagIndex + 1] !== undefined
      ? args[flagIndex + 1]
      : inline !== undefined
        ? inline.slice('--site='.length)
        : bare;

  if (given === undefined || given === '') return join(REPO_ROOT, '..', 'openshelf');
  return /^https?:\/\//.test(given) ? given.replace(/\/$/, '') : resolve(given);
}

const isUrl = (site: string): boolean => /^https?:\/\//.test(site);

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

/**
 * Fetches a page the way a Discovery-only collector would: one request, no
 * JavaScript, read whatever the server actually sent.
 */
async function fetchPage(url: string): Promise<string> {
  const response = await fetch(url, { headers: { Accept: 'text/html' } });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return await response.text();
}

/** What a Discovery-only collector would pull off one page, in one load. */
function extract(html: string, where: string): Extracted {
  const cards = html.split('<article class="book">').slice(1);
  if (cards.length !== EXPECTED_BOOKS) {
    throw new Error(
      `${where}: expected ${EXPECTED_BOOKS} books, found ${cards.length}. ` +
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
const REMOTE = isUrl(SITE);

// A directory on disk and a static host name the same page differently: one
// holds an `index.html`, the other resolves the directory to it.
const CASES = [
  { label: '/            intact', file: 'index.html', path: '/', expect: 'pass' },
  { label: '/broken/     renamed', file: 'broken/index.html', path: '/broken/', expect: 'fail' },
  { label: '/constant/   constant', file: 'constant/index.html', path: '/constant/', expect: 'fail' },
] as const;

console.log(
  REMOTE
    ? 'Openshelf check — reads the deployed pages. No collector, no credits.'
    : 'Openshelf dry run — no deploy, no collector, no credits.',
);
console.log(`Site: ${SITE}\n`);

let failures = 0;
const catalogues: string[][] = [];

for (const testCase of CASES) {
  const where = REMOTE ? SITE + testCase.path : join(SITE, testCase.file);
  const html = REMOTE ? await fetchPage(where) : readFileSync(where, 'utf8');
  const { rows, titles } = extract(html, where);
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
