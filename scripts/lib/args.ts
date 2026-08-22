/**
 * Argument parsing that survives npm.
 *
 * `npm run collect -- --source X --topic Y` is the documented form and it does
 * not reliably arrive intact. npm treats unknown `--flags` as its own config
 * and strips them, so the script is invoked as:
 *
 *     tsx scripts/collect.ts X Y
 *
 * with the flag names gone and the values left behind as positionals. It is not
 * consistent across npm versions, which is worse than if it never worked: the
 * command that ran yesterday fails today with a usage error, or — far worse —
 * silently falls back to a default and reports on the wrong thing.
 *
 * So three spellings are accepted for every option: `--name value`,
 * `--name=value`, and a bare positional in a declared order. Whatever npm does
 * to the command line, the script gets the same answer.
 */

export interface ParsedArgs {
  /** A named option, however it was spelled. `null` when absent. */
  get(name: string): string | null;
  /** A boolean switch: present or not. */
  has(name: string): boolean;
}

/**
 * @param argv       `process.argv.slice(2)`
 * @param positional Option names, in the order bare values map onto them.
 *                   Only names not already given as flags are filled.
 * @param switches   Names that take no value, so a bare word after one is not
 *                   mistaken for its argument.
 */
export function readArgs(
  argv: readonly string[],
  positional: readonly string[] = [],
  switches: readonly string[] = [],
): ParsedArgs {
  const named = new Map<string, string>();
  const flags = new Set<string>();
  const bare: string[] = [];

  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === undefined) continue;

    if (!token.startsWith('--')) {
      bare.push(token);
      continue;
    }

    const body = token.slice(2);
    const equals = body.indexOf('=');

    if (equals !== -1) {
      named.set(body.slice(0, equals), body.slice(equals + 1));
      continue;
    }

    flags.add(body);
    if (switches.includes(body)) continue;

    // `--name value`, but only when what follows is a value and not the next
    // flag. A switch immediately before a positional must not swallow it.
    const next = argv[index + 1];
    if (next !== undefined && !next.startsWith('--')) {
      named.set(body, next);
      index += 1;
    }
  }

  // Whatever npm left behind, in the order the caller declared.
  let cursor = 0;
  for (const name of positional) {
    if (named.has(name)) continue;
    const value = bare[cursor];
    if (value === undefined) break;
    named.set(name, value);
    cursor += 1;
  }

  return {
    get: (name) => named.get(name) ?? null,
    has: (name) => flags.has(name) || named.has(name),
  };
}
