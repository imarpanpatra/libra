import { useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { LicenceBadge } from './LicenceBadge.tsx';
import { DURATION, EASE, useMotionSafe } from '../lib/motion.ts';
import type { Resource } from '../lib/types.ts';

const FORMAT_LABEL: Record<string, string> = {
  video: 'Video',
  article: 'Article',
  textbook: 'Textbook',
  course: 'Course',
  'lecture-notes': 'Lecture notes',
  'problem-set': 'Problem set',
  paper: 'Paper',
  book: 'Book',
  unknown: 'Resource',
};

function formatMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} hr` : `${hours} hr ${rest} min`;
}

/**
 * One line of evidence.
 *
 * The value wraps rather than truncating. A truncated source URL is not
 * provenance — on a phone it would show `https://en.wikibook…` and prove
 * nothing — and the whole reason this drawer exists is to let someone check the
 * claim. `min-w-0` is what actually keeps a long URL from widening the card:
 * without it the flex item refuses to shrink below its content.
 */
function ProvenanceRow({ term, children }: { term: string; children: ReactNode }): JSX.Element {
  return (
    <div className="flex gap-3">
      <dt className="w-20 shrink-0 sm:w-24" style={{ color: 'var(--ink-faint)' }}>
        {term}
      </dt>
      <dd className="min-w-0 flex-1 break-words">{children}</dd>
    </div>
  );
}

/**
 * One rung entry.
 *
 * Everything on this card is either the resource or the evidence for it. The
 * provenance drawer is collapsed by default but present on every card, because
 * a claim about what you may legally reuse is worth nothing if you cannot see
 * where it came from.
 */
export function ResourceCard({
  resource,
  sourceName,
}: {
  resource: Resource;
  sourceName: string;
}): JSX.Element {
  const [showProvenance, setShowProvenance] = useState(false);
  const [hovered, setHovered] = useState(false);
  const { enabled } = useMotionSafe();

  return (
    <motion.article
      className="group rounded-2xl p-5"
      style={{
        background: 'var(--surface)',
        border: `1px solid ${hovered ? 'var(--accent-edge)' : 'var(--line)'}`,
        boxShadow: hovered ? 'var(--shadow-lift)' : 'var(--shadow-sm)',
      }}
      onHoverStart={() => setHovered(true)}
      onHoverEnd={() => setHovered(false)}
      whileHover={enabled ? { y: -2 } : undefined}
      transition={{ duration: DURATION.quick, ease: EASE }}
    >
      <div
        className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10.5px] font-medium tracking-[0.1em] uppercase"
        style={{ color: 'var(--ink-faint)' }}
      >
        <span className="font-semibold" style={{ color: 'var(--accent-ink)' }}>
          {sourceName}
        </span>
        <span aria-hidden="true">&middot;</span>
        <span>{FORMAT_LABEL[resource.format] ?? 'Resource'}</span>
        {resource.year !== null && (
          <>
            <span aria-hidden="true">&middot;</span>
            <span className="tabular-nums">{resource.year}</span>
          </>
        )}
        {resource.estimatedMinutes !== null && (
          <>
            <span aria-hidden="true">&middot;</span>
            <span>{formatMinutes(resource.estimatedMinutes)}</span>
          </>
        )}
      </div>

      <h4 className="text-[15.5px] leading-snug font-semibold tracking-[-0.01em]">
        <a
          href={resource.url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline hover:underline"
          style={{ color: 'var(--ink)', textUnderlineOffset: '3px' }}
        >
          {resource.title}
          {/* The arrow rides along with the last word so it never wraps to a
              line of its own under a long title. */}
          <motion.span
            aria-hidden="true"
            className="ml-1 inline-block"
            style={{ color: 'var(--accent)' }}
            animate={{ opacity: hovered ? 1 : 0, x: hovered ? 0 : -3 }}
            initial={false}
            transition={{ duration: DURATION.quick, ease: EASE }}
          >
            &#8599;
          </motion.span>
        </a>
      </h4>

      {resource.authors.length > 0 && (
        <p className="mt-1.5 text-[12px]" style={{ color: 'var(--ink-faint)' }}>
          {resource.authors.slice(0, 3).join(', ')}
          {resource.authors.length > 3 && ` and ${resource.authors.length - 3} more`}
        </p>
      )}

      {resource.summary !== '' && (
        <p
          className="mt-2.5 line-clamp-2 max-w-[62ch] text-[13px] leading-relaxed"
          style={{ color: 'var(--ink-soft)' }}
        >
          {resource.summary}
        </p>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <LicenceBadge licence={resource.licence} />
        <motion.button
          type="button"
          whileTap={enabled ? { scale: 0.96 } : undefined}
          onClick={() => setShowProvenance((open) => !open)}
          className="ml-auto rounded-full px-2.5 py-1 text-[11px] font-medium"
          style={{
            color: showProvenance ? 'var(--accent-ink)' : 'var(--ink-faint)',
            background: showProvenance ? 'var(--accent-wash)' : 'transparent',
          }}
          aria-expanded={showProvenance}
        >
          {showProvenance ? 'Hide provenance' : 'Where did this come from?'}
        </motion.button>
      </div>

      <AnimatePresence initial={false}>
        {showProvenance && (
          <motion.div
            key="provenance"
            initial={enabled ? { height: 0, opacity: 0 } : false}
            animate={{ height: 'auto', opacity: 1 }}
            exit={enabled ? { height: 0, opacity: 0 } : undefined}
            transition={{ duration: DURATION.base, ease: EASE }}
            className="overflow-hidden"
          >
            <dl
              className="mt-3 space-y-2 rounded-xl p-3.5 text-[11.5px]"
              style={{ background: 'var(--surface-sunk)', border: '1px solid var(--line)' }}
            >
              <ProvenanceRow term="Scraped from">
                <a
                  href={resource.provenance.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-mono break-all hover:underline"
                  style={{ color: 'var(--accent-ink)' }}
                >
                  {resource.provenance.sourceUrl}
                </a>
              </ProvenanceRow>
              <ProvenanceRow term="Collector">
                <span className="font-mono">{resource.provenance.collectorId}</span>
              </ProvenanceRow>
              <ProvenanceRow term="Template">
                <span className="font-mono">{resource.provenance.templateVersion}</span>
              </ProvenanceRow>
              <ProvenanceRow term="Collected">
                {new Date(resource.provenance.collectedAt).toLocaleString()}
              </ProvenanceRow>
              <ProvenanceRow term="Licence text">
                <span className="italic">
                  {resource.licence.raw.trim() === ''
                    ? 'none found on the page'
                    : `"${resource.licence.raw}"`}
                </span>
              </ProvenanceRow>
            </dl>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.article>
  );
}
