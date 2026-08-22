import { motion } from 'motion/react';
import { ResourceCard } from './ResourceCard.tsx';
import { TopicChips } from './TopicChips.tsx';
import {
  DURATION,
  EASE,
  markerIn,
  riseIn,
  slideInLeft,
  staggerParent,
  useMotionSafe,
} from '../lib/motion.ts';
import type { Ladder, LadderRung } from '../lib/types.ts';

/**
 * The climb.
 *
 * Rendered as one continuous vertical spine with five markers rather than five
 * separate sections, because the whole idea is that these are steps of a single
 * journey and not five parallel search results.
 *
 * The spine draws downward on load and each marker lands as it arrives, which
 * is the one piece of motion here doing real work: it makes the direction of
 * the ladder legible before anyone reads a word of it.
 *
 * Empty rungs are drawn, not hidden. A gap in the climb is information — it
 * says nobody has published an accessible explainer for this topic — and
 * collapsing the ladder to only what was found would quietly disguise that.
 */

const RUNG_NUMERAL: Record<string, string> = {
  school: '1',
  undergraduate: '2',
  university: '3',
  survey: '4',
  seminal: '5',
};

/**
 * Five marks, one per rung, filled where material was found.
 *
 * Coverage is the first thing anyone wants from a climb and the slowest thing
 * to get by counting cards, so it is drawn once at the top in the same order
 * the rungs appear below.
 */
function Coverage({ rungs }: { rungs: LadderRung[] }): JSX.Element {
  return (
    <span className="flex items-center gap-1" aria-hidden="true">
      {rungs.map((rung) => (
        <span
          key={rung.rung}
          className="h-1.5 w-6 rounded-full"
          style={{ background: rung.empty ? 'var(--line-strong)' : 'var(--accent)' }}
        />
      ))}
    </span>
  );
}

function RungBlock({
  rung,
  sourceNames,
  isLast,
  index,
}: {
  rung: LadderRung;
  sourceNames: Map<string, string>;
  isLast: boolean;
  index: number;
}): JSX.Element {
  const { enabled, safe } = useMotionSafe();

  return (
    // A motion.li, not a plain one. Variants propagate only through motion
    // components: a plain element anywhere in the chain stops propagation, and
    // every descendant would stay stuck at its `hidden` state — invisible.
    <motion.li className="relative pl-14 sm:pl-16" variants={safe(staggerParent(0.05))}>
      {/* The spine, drawn downward. Stops at the last marker rather than
          trailing off past the end of the climb. */}
      {!isLast && (
        <motion.span
          aria-hidden="true"
          className="absolute top-10 bottom-0 left-[17px] w-0.5 origin-top rounded-full"
          style={{ background: 'var(--line-strong)' }}
          initial={enabled ? { scaleY: 0 } : false}
          animate={{ scaleY: 1 }}
          transition={{ duration: DURATION.slow, ease: EASE, delay: 0.1 + index * 0.12 }}
        />
      )}

      <motion.span
        aria-hidden="true"
        className="absolute top-0 left-0 flex h-9 w-9 items-center justify-center rounded-full text-[13px] font-semibold"
        style={{
          background: rung.empty ? 'var(--ground)' : 'var(--accent)',
          border: rung.empty ? '1.5px dashed var(--line-strong)' : '1.5px solid var(--accent)',
          color: rung.empty ? 'var(--ink-faint)' : 'var(--on-accent)',
          // A ring in the ground colour punches the marker through the spine
          // so the line appears to pass behind it rather than into it.
          boxShadow: '0 0 0 5px var(--ground)',
        }}
        variants={safe(markerIn)}
      >
        {RUNG_NUMERAL[rung.rung] ?? '·'}
      </motion.span>

      <div className="pb-12">
        <motion.div variants={safe(riseIn)} className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h3 className="text-[17px] font-semibold tracking-[-0.015em]">{rung.label}</h3>
          {!rung.empty && (
            <span
              className="rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums"
              style={{ background: 'var(--accent-wash)', color: 'var(--accent-ink)' }}
            >
              {rung.resources.length}
            </span>
          )}
        </motion.div>

        <motion.p
          variants={safe(riseIn)}
          className="mt-1 mb-5 max-w-xl text-[13.5px] leading-relaxed"
          style={{ color: 'var(--ink-soft)' }}
        >
          {rung.blurb}
        </motion.p>

        {rung.empty ? (
          <motion.p
            variants={safe(riseIn)}
            className="max-w-xl rounded-2xl border border-dashed px-5 py-6 text-[13px] leading-relaxed"
            style={{ borderColor: 'var(--line-strong)', color: 'var(--ink-faint)' }}
          >
            Nothing found at this level. Libra collected this topic and no source returned material
            for it, so this is a real gap in what is openly published — not a loading state.
          </motion.p>
        ) : (
          // `grid-cols-[minmax(0,1fr)]`, not a bare `grid`. An auto grid track is
          // sized by its max-content, so one long unbreakable string inside a
          // card — a source URL, say — widens the track, the card and the whole
          // page past the viewport. Capping the track at 1fr with a zero
          // minimum is what keeps the cards inside their column.
          <motion.div
            className="grid grid-cols-[minmax(0,1fr)] gap-3"
            variants={safe(staggerParent(0.06))}
          >
            {rung.resources.map((resource) => (
              <motion.div key={resource.id} className="min-w-0" variants={safe(slideInLeft)}>
                <ResourceCard
                  resource={resource}
                  sourceName={sourceNames.get(resource.sourceId) ?? resource.sourceId}
                />
              </motion.div>
            ))}
          </motion.div>
        )}
      </div>
    </motion.li>
  );
}

/**
 * The state for a topic nobody has collected yet.
 *
 * Kept firmly separate from an empty rung, because the two mean opposite
 * things. An empty rung is a finding about the open web; this is an admission
 * about Libra. Rendering five "no material exists" panels for a topic that was
 * never looked up would be exactly the confident wrongness the reliability
 * console exists to catch — committed by the product itself.
 */
function NotCollected({
  topic,
  availableTopics,
  onPick,
}: {
  topic: string;
  availableTopics: string[];
  onPick: (topic: string) => void;
}): JSX.Element {
  const { safe } = useMotionSafe();

  return (
    <motion.section
      initial="hidden"
      animate="visible"
      variants={safe(staggerParent(0.08))}
      className="rounded-3xl border px-6 py-14 text-center sm:px-10"
      style={{
        borderColor: 'var(--line)',
        background: 'var(--surface)',
        boxShadow: 'var(--shadow-md)',
      }}
    >
      <motion.h2
        variants={safe(riseIn)}
        className="display mx-auto max-w-lg text-[26px] sm:text-[32px]"
      >
        Libra has not collected{' '}
        <span className="serif-display italic" style={{ fontWeight: 400 }}>
          {topic}
        </span>{' '}
        yet
      </motion.h2>
      <motion.p
        variants={safe(riseIn)}
        className="mx-auto mt-4 max-w-lg text-[13.5px] leading-relaxed"
        style={{ color: 'var(--ink-soft)' }}
      >
        This is a gap in Libra, not in the open web. Searching never runs a scraper &mdash; that
        would let any visitor spend real money &mdash; so topics are collected deliberately, by an
        operator running <code className="font-mono text-[12.5px]">npm run collect</code>.
      </motion.p>

      {availableTopics.length > 0 && (
        <>
          <motion.p
            variants={safe(riseIn)}
            className="mt-9 text-[11px] tracking-[0.14em] uppercase"
            style={{ color: 'var(--ink-faint)' }}
          >
            Collected so far
          </motion.p>
          <motion.div variants={safe(riseIn)} className="mt-4">
            <TopicChips topics={availableTopics} onPick={onPick} tone="loud" />
          </motion.div>
        </>
      )}
    </motion.section>
  );
}

export function LadderView({
  ladder,
  sourceNames,
  onPickTopic,
}: {
  ladder: Ladder;
  sourceNames: Map<string, string>;
  onPickTopic: (topic: string) => void;
}): JSX.Element {
  const { safe } = useMotionSafe();
  const filled = ladder.rungs.filter((rung) => !rung.empty).length;

  if (!ladder.collected) {
    return (
      <NotCollected
        topic={ladder.topic}
        availableTopics={ladder.availableTopics}
        onPick={onPickTopic}
      />
    );
  }

  return (
    <motion.section
      key={ladder.topic}
      initial="hidden"
      animate="visible"
      variants={safe(staggerParent(0.1, 0.05))}
    >
      <motion.header
        variants={safe(riseIn)}
        className="mb-10 flex flex-wrap items-end justify-between gap-x-6 gap-y-4 border-b pb-6"
        style={{ borderColor: 'var(--line)' }}
      >
        <div>
          <p
            className="text-[11px] font-medium tracking-[0.14em] uppercase"
            style={{ color: 'var(--ink-faint)' }}
          >
            The climb
          </p>
          <h2 className="display mt-2 text-[30px] sm:text-[38px]">
            <span className="serif-display italic" style={{ fontWeight: 400 }}>
              {ladder.topic}
            </span>
          </h2>
        </div>

        <div className="flex flex-col items-start gap-2 sm:items-end">
          <Coverage rungs={ladder.rungs} />
          <p className="text-[12.5px] tabular-nums" style={{ color: 'var(--ink-faint)' }}>
            {filled} of {ladder.rungs.length} rungs found
            {ladder.contributingSources.length > 0 && (
              <> &middot; {ladder.contributingSources.length} sources</>
            )}
          </p>
        </div>
      </motion.header>

      <motion.ol variants={safe(staggerParent(0.12))}>
        {ladder.rungs.map((rung, index) => (
          <RungBlock
            key={rung.rung}
            rung={rung}
            index={index}
            sourceNames={sourceNames}
            isLast={index === ladder.rungs.length - 1}
          />
        ))}
      </motion.ol>
    </motion.section>
  );
}
