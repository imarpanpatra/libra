import { motion } from 'motion/react';
import { PageHeader, SectionLabel } from './PageHeader.tsx';
import { riseIn, staggerParent, useMotionSafe } from '../lib/motion.ts';
import type { SourcesResponse } from '../lib/types.ts';

/**
 * The source registry, including what was deliberately left out.
 *
 * Publishing the exclusions is the point of this page. "We only use public,
 * non-government sources" is a claim; a list naming NCERT, SWAYAM, PubMed and
 * two state universities alongside the reason each was ruled out is evidence.
 * The same list is enforced in CI, so this page and the build agree or the
 * build fails.
 */
export function SourcesView({ data }: { data: SourcesResponse }): JSX.Element {
  const { safe } = useMotionSafe();

  return (
    <section>
      <PageHeader eyebrow="Registry" title="Where the material comes from">
        Every source has to be public, operated by someone who is not a government body, readable
        without an account, and free of a paywall. Each one records who runs it and why it
        qualifies. A source missing that justification fails the build.
      </PageHeader>

      <SectionLabel>In use</SectionLabel>
      <motion.div
        className="mb-14 grid gap-3"
        initial="hidden"
        animate="visible"
        variants={safe(staggerParent(0.06))}
      >
        {data.sources.map((source) => (
          <motion.article
            key={source.id}
            variants={safe(riseIn)}
            className="rounded-2xl p-5"
            style={{
              background: 'var(--surface)',
              border: '1px solid var(--line)',
              boxShadow: 'var(--shadow-sm)',
            }}
          >
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <h3 className="text-[15.5px] font-semibold tracking-[-0.01em]">
                <a
                  href={source.homepage}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:underline"
                  style={{ textUnderlineOffset: '3px' }}
                >
                  {source.name}
                </a>
              </h3>
              <span className="text-[12px]" style={{ color: 'var(--ink-faint)' }}>
                {source.operator}
              </span>
              <span className="ml-auto flex flex-wrap gap-1">
                {source.rungs.map((rung) => (
                  <span
                    key={rung}
                    className="rounded-full px-2 py-0.5 text-[10px] font-medium tracking-[0.08em] uppercase"
                    style={{ background: 'var(--accent-wash)', color: 'var(--accent-ink)' }}
                  >
                    {rung}
                  </span>
                ))}
              </span>
            </div>

            <p
              className="mt-2.5 max-w-[70ch] text-[13px] leading-relaxed"
              style={{ color: 'var(--ink-soft)' }}
            >
              {source.eligibility.justification}
            </p>

            {source.collectorId !== null && (
              <p
                className="mt-3 inline-block rounded-md px-2 py-1 font-mono text-[11px]"
                style={{ background: 'var(--surface-sunk)', color: 'var(--ink-faint)' }}
              >
                {source.collectorId}
              </p>
            )}
          </motion.article>
        ))}
      </motion.div>

      <SectionLabel>Deliberately excluded</SectionLabel>
      <ul className="grid gap-2 sm:grid-cols-2">
        {data.excluded.map((entry) => (
          <li
            key={entry.id}
            className="rounded-xl border-l-2 py-2.5 pr-3 pl-3.5 text-[13px]"
            style={{ borderColor: 'var(--line-strong)', background: 'var(--surface-sunk)' }}
          >
            <span className="font-mono text-[12px] font-medium">{entry.id}</span>
            <span className="mt-0.5 block leading-relaxed" style={{ color: 'var(--ink-soft)' }}>
              {entry.reason}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
