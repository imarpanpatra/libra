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
 * The layout is asymmetric above `lg` rather than a centred stack. A centred
 * column caps how large the headline can be before it turns into four short
 * lines, and it leaves the diagram stranded below the fold on a laptop. Split
 * in two, the sentence gets the width to be set once at a size that carries,
 * and the climb it describes sits beside it instead of after it. Below `lg`
 * everything stacks and centres, because two columns at phone width is just a
 * narrower column.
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
  // other out. What is here instead is a dot grid at very low contrast: it
  // gives the paper a texture at full-page scale without tinting it.
  return (
    <section className="relative overflow-hidden">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage: 'radial-gradient(var(--line-strong) 1px, transparent 1px)',
          backgroundSize: '22px 22px',
          opacity: 0.35,
          maskImage: 'radial-gradient(ellipse 78% 62% at 50% 32%, #000 40%, transparent 100%)',
          WebkitMaskImage: 'radial-gradient(ellipse 78% 62% at 50% 32%, #000 40%, transparent 100%)',
        }}
      />

      <motion.div
        initial="hidden"
        animate="visible"
        variants={safe(staggerParent(0.07))}
        className="relative mx-auto max-w-6xl px-5 pt-10 pb-14 sm:pt-14 sm:pb-16"
      >
        <div className="grid items-center gap-10 lg:grid-cols-[1.02fr_0.98fr] lg:gap-12">
          <div className="text-center lg:text-left">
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
              style={{ fontSize: 'clamp(2.5rem, 6.6vw, 4.6rem)' }}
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
              className="mx-auto mt-5 max-w-xl text-[15px] leading-relaxed sm:text-[16.5px] lg:mx-0"
              style={{ color: 'var(--ink-soft)' }}
            >
              One search, five rungs: the plain-language explainer up to the seminal paper. Every
              rung carries its licence, and the evidence behind it.
            </motion.p>

            <motion.div variants={safe(riseIn)} className="mt-8">
              <SearchField
                value={topic}
                onSubmit={onSubmit}
                inputRef={inputRef}
                autoFocusKey={focusKey}
              />
            </motion.div>

          </div>

          {/* The diagram is the headline's illustration, so it sits beside the
              sentence rather than under it. It keeps its own surface because it
              is data — a climb built from the live ladder — and should not read
              as decoration printed on the page. */}
          <motion.div
            variants={safe(riseIn)}
            className="overflow-hidden rounded-2xl border px-4 py-7 sm:px-8"
            style={{
              background: 'var(--surface)',
              borderColor: 'var(--line)',
              boxShadow: 'var(--shadow-float)',
            }}
          >
            <HeroLadder steps={steps} topic={topic} caption={caption} />
          </motion.div>
        </div>

        {/* Full width under both columns, not tucked beside the search box.
            Sixteen topics wrapped to four cramped rows inside the left column
            while the diagram sat in white space next to them; across the whole
            width they take two. The list also grows with every collector run,
            so the column it lived in was the one thing guaranteed to keep
            getting tighter. */}
        {topics.length > 0 && (
          <motion.div variants={safe(riseIn)} className="mt-10">
            <p className="mb-3 text-[12px]" style={{ color: 'var(--ink-faint)' }}>
              Collected so far
            </p>
            <TopicChips topics={topics} current={topic} onPick={onPickTopic} />
          </motion.div>
        )}

        {/* The counters run the full width under both columns, because they
            describe the whole thing rather than either half. A judge reads
            these as the claims to check, so they are given their own band
            instead of being tucked into a corner of the diagram card. */}
        {stats.length > 0 && (
          <motion.dl
            variants={safe(riseIn)}
            className="mt-12 grid grid-cols-2 gap-px overflow-hidden rounded-2xl border sm:grid-cols-4"
            style={{ background: 'var(--line)', borderColor: 'var(--line)' }}
          >
            {stats.map((stat) => (
              <div key={stat.label} className="px-5 py-5" style={{ background: 'var(--surface)' }}>
                <dt className="sr-only">{stat.label}</dt>
                <dd>
                  <span
                    className="display block tabular-nums"
                    style={{ fontSize: 'clamp(1.65rem, 3.2vw, 2.15rem)', color: 'var(--ink)' }}
                  >
                    {stat.value}
                  </span>
                  <span
                    className="mt-1.5 block text-[11px] leading-tight tracking-[0.08em] uppercase"
                    style={{ color: 'var(--ink-faint)' }}
                  >
                    {stat.label}
                  </span>
                </dd>
              </div>
            ))}
          </motion.dl>
        )}
      </motion.div>
    </section>
  );
}
