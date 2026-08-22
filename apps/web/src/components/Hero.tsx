import { type MutableRefObject } from 'react';
import { motion } from 'motion/react';
import { HeroLadder, type LadderStep } from './HeroLadder.tsx';
import { SearchField } from './SearchField.tsx';
import { TopicChips } from './TopicChips.tsx';
import { riseIn, staggerParent, useMotionSafe } from '../lib/motion.ts';

export interface HeroStat {
  value: string;
  label: string;
}

/**
 * The top of the page.
 *
 * Libra spent its first version opening straight onto a form field, which told
 * a first-time visitor nothing about what the field was for. The headline is
 * the product's one sentence, the field under it is the product's one action,
 * and the counters at the bottom are the claims a judge would otherwise have to
 * take on faith — all of them read from the live API rather than typed in.
 *
 * The two desks are set in the serif on purpose: they are the two ends of the
 * climb, and letting the typeface change between them says that faster than a
 * caption would.
 */
export function Hero({
  topic,
  onSubmit,
  onPickTopic,
  topics,
  steps,
  caption,
  stats,
  inputRef,
  focusKey,
}: {
  topic: string;
  onSubmit: (topic: string) => void;
  onPickTopic: (topic: string) => void;
  topics: string[];
  steps: LadderStep[];
  caption: string;
  stats: HeroStat[];
  inputRef: MutableRefObject<HTMLInputElement | null>;
  focusKey: number;
}): JSX.Element {
  const { safe } = useMotionSafe();

  // No wash behind the headline. There used to be a radial one in the accent,
  // which worked on a cool ground and turned into a grey-blue smudge the moment
  // the palette went back to warm paper — two opposite tints cancelling each
  // other out. The paper is the background now.
  return (
    <section className="relative overflow-hidden">
      <motion.div
        initial="hidden"
        animate="visible"
        variants={safe(staggerParent(0.07))}
        className="relative mx-auto max-w-4xl px-5 pt-10 pb-14 text-center sm:pt-12 sm:pb-16"
      >
        <motion.p variants={safe(riseIn)}>
          <span
            className="inline-flex items-center gap-2 rounded-full border px-3 py-1 text-[12px] font-medium"
            style={{
              borderColor: 'var(--accent-edge)',
              background: 'var(--surface)',
              color: 'var(--accent-ink)',
            }}
          >
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 rounded-full"
              style={{ background: 'var(--accent)' }}
            />
            Custom collectors, built in Bright Data Scraper Studio
          </span>
        </motion.p>

        <motion.h1
          variants={safe(riseIn)}
          className="display mt-6"
          style={{ fontSize: 'clamp(2.35rem, 6vw, 4rem)' }}
        >
          <span className="block">Every topic,</span>
          <span className="block">
            from <em className="serif-display italic">school desk</em>
          </span>
          <span className="block">
            to <em className="serif-display italic">research desk</em>.
          </span>
        </motion.h1>

        <motion.p
          variants={safe(riseIn)}
          className="mx-auto mt-5 max-w-xl text-[15px] leading-relaxed sm:text-[16px]"
          style={{ color: 'var(--ink-soft)' }}
        >
          One search, five rungs: the plain-language explainer up to the seminal paper. Every rung
          carries its licence, and the evidence behind it.
        </motion.p>

        <motion.div variants={safe(riseIn)} className="mt-8">
          <SearchField
            value={topic}
            onSubmit={onSubmit}
            inputRef={inputRef}
            autoFocusKey={focusKey}
          />
        </motion.div>

        {topics.length > 0 && (
          <motion.div variants={safe(riseIn)} className="mt-5">
            <p className="mb-3 text-[12px]" style={{ color: 'var(--ink-faint)' }}>
              Collected so far
            </p>
            <TopicChips topics={topics} current={topic} onPick={onPickTopic} />
          </motion.div>
        )}

        {/* The diagram and the counters share one card rather than stacking as
            two. They are the same statement — here is the shape of a climb, and
            here is what it was built from — and two floating panels in a row
            would read as a landing page padding itself out. */}
        {stats.length > 0 && (
          <motion.div
            variants={safe(riseIn)}
            className="mx-auto mt-12 max-w-2xl overflow-hidden rounded-2xl border"
            style={{
              background: 'var(--surface)',
              borderColor: 'var(--line)',
              boxShadow: 'var(--shadow-float)',
            }}
          >
            <div className="px-4 pt-7 pb-6 sm:px-8">
              <HeroLadder steps={steps} topic={topic} caption={caption} />
            </div>

            {/* The dividers are a 1px grid gap showing the line colour through,
                rather than per-cell borders: the grid rewraps from four columns
                to two on small screens, and borders keyed to an index would
                draw in the wrong places once it does. */}
            <dl
              className="grid grid-cols-2 gap-px border-t sm:grid-cols-4"
              style={{ background: 'var(--line)', borderColor: 'var(--line)' }}
            >
              {stats.map((stat) => (
                <div
                  key={stat.label}
                  className="px-4 py-4"
                  style={{ background: 'var(--surface)' }}
                >
                  <dt className="sr-only">{stat.label}</dt>
                  <dd>
                    <span
                      className="display block text-[22px] tabular-nums"
                      style={{ color: 'var(--ink)' }}
                    >
                      {stat.value}
                    </span>
                    <span
                      className="mt-1 block text-[11px] leading-tight"
                      style={{ color: 'var(--ink-faint)' }}
                    >
                      {stat.label}
                    </span>
                  </dd>
                </div>
              ))}
            </dl>
          </motion.div>
        )}
      </motion.div>
    </section>
  );
}
