import type { Licence } from '../lib/types.ts';

/**
 * The reuse claim, stated plainly.
 *
 * Three states, and the distinction between them is the entire reason Libra
 * extracts licences at all:
 *
 *   Safe to reuse  - a licence read from the resource itself that permits
 *                    redistribution.
 *   Check first    - a real licence, but stated site-wide rather than on the
 *                    resource, so it has not been shown to apply to this item.
 *   Not stated     - no recognisable licence. Never dressed up as permissive.
 *
 * The middle state is the one most tools skip, and it is the one that gets a
 * teacher into trouble.
 */
export function LicenceBadge({ licence }: { licence: Licence }): JSX.Element {
  const safe = licence.redistributable && licence.itemLevel;
  const inherited = licence.redistributable && !licence.itemLevel;

  const tone = safe
    ? {
        bg: 'var(--ok-wash)',
        edge: 'var(--ok-edge)',
        fg: 'var(--ok)',
        label: 'Safe to reuse',
        glyph: '✓',
      }
    : inherited
      ? {
          bg: 'var(--warn-wash)',
          edge: 'var(--warn-edge)',
          fg: 'var(--warn)',
          label: 'Check first',
          glyph: '!',
        }
      : {
          bg: 'var(--bad-wash)',
          edge: 'var(--bad-edge)',
          fg: 'var(--bad)',
          label: 'Not stated',
          glyph: '×',
        };

  const detail = safe
    ? `${licence.label}. You may share and republish this, with attribution.`
    : inherited
      ? `${licence.label}, stated for the whole site rather than this page. Confirm it covers this resource before reusing it.`
      : licence.raw.trim() === ''
        ? 'This page states no licence, so treat it as all rights reserved.'
        : `Libra could not map "${licence.raw}" to a known licence, so it makes no reuse claim.`;

  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full border py-1 pr-2.5 pl-2 text-[11px] font-semibold"
      style={{ background: tone.bg, borderColor: tone.edge, color: tone.fg }}
      title={detail}
    >
      <span
        aria-hidden="true"
        className="flex h-3.5 w-3.5 items-center justify-center rounded-full text-[9px] leading-none"
        style={{ background: tone.fg, color: tone.bg }}
      >
        {tone.glyph}
      </span>
      {tone.label}
      {licence.spdx !== null && (
        <span className="font-mono font-normal opacity-70">{licence.spdx}</span>
      )}
      {licence.kind === 'public-domain' && <span className="font-normal opacity-70">public domain</span>}
    </span>
  );
}
