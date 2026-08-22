import { useCallback, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Hero, type HeroStat } from './components/Hero.tsx';
import type { LadderStep } from './components/HeroLadder.tsx';
import { Wordmark } from './components/Brand.tsx';
import { LadderView } from './components/LadderView.tsx';
import { ReliabilityConsole } from './components/ReliabilityConsole.tsx';
import { ClimbSearch } from './components/ClimbSearch.tsx';
import { HomeSections } from './components/HomeSections.tsx';
import { SourcesView } from './components/SourcesView.tsx';
import { ThemeToggle } from './components/ThemeToggle.tsx';
import { useLadder, useQueryParam, useReliability, useSources, useTopics } from './lib/api.ts';
import { DURATION, EASE, spring, useMotionSafe } from './lib/motion.ts';

/**
 * `home` explains the product; `climb` answers a question.
 *
 * They were one page, which meant a first-time visitor and a returning one got
 * the same thing: a landing page they had to scroll past, or an answer buried
 * under an argument. Searching now moves between them, so each page has one
 * job. The wordmark returns home; the nav does not list it, because a logo that
 * goes home is a convention and a fourth tab is a decision.
 */
type Tab = 'home' | 'climb' | 'reliability' | 'sources';

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'climb', label: 'Climb' },
  { id: 'reliability', label: 'Reliability' },
  { id: 'sources', label: 'Sources' },
];

function Loading({ label }: { label: string }): JSX.Element {
  const { enabled } = useMotionSafe();
  return (
    <div className="py-24 text-center">
      <motion.span
        aria-hidden="true"
        className="mx-auto mb-4 block h-6 w-6 rounded-full border-2"
        style={{ borderColor: 'var(--line-strong)', borderTopColor: 'var(--accent)' }}
        animate={enabled ? { rotate: 360 } : undefined}
        transition={{ duration: 0.9, repeat: Infinity, ease: 'linear' }}
      />
      <p className="text-[13px]" style={{ color: 'var(--ink-faint)' }}>
        {label}
      </p>
    </div>
  );
}

function Failed({ message }: { message: string }): JSX.Element {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: DURATION.base, ease: EASE }}
      className="rounded-2xl border p-6 text-[13.5px] leading-relaxed"
      style={{
        borderColor: 'var(--bad-edge)',
        background: 'var(--bad-wash)',
        color: 'var(--ink-soft)',
      }}
    >
      <p className="mb-1 font-semibold" style={{ color: 'var(--bad)' }}>
        That did not load.
      </p>
      <p>{message}</p>
      {/* Only true on a developer's machine. On the deployed site the API is
          part of the same deployment, so the advice would send a visitor
          looking for a terminal that isn't theirs. Vite strips this branch
          from the production bundle. */}
      {import.meta.env.DEV && (
        <p className="mt-2" style={{ color: 'var(--ink-faint)' }}>
          The API runs separately from this page. Start it with{' '}
          <code className="font-mono">npm run dev</code> in the repository root.
        </p>
      )}
    </motion.div>
  );
}

/**
 * The line above the header.
 *
 * The loudest slot on the page, so it says what Libra is rather than
 * advertising one of its features. Someone arriving cold needs the shape of
 * the thing first: one concept in, a graded climb out. What each rung is
 * licensed for is the reason to trust the climb, and it is stated on every
 * rung a few hundred pixels below — it does not need the banner too.
 */
function Notice(): JSX.Element {
  return (
    <div
      className="px-5 py-2 text-center text-[12.5px]"
      style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}
    >
      <span className="font-semibold">Every topic, from school desk to research desk.</span>{' '}
      {/* The second clause explains the first. On a phone it costs three
          lines, so it waits for a wider screen. */}
      <span className="hidden opacity-85 sm:inline">
        One concept in, five rungs of openly licensed material out &mdash; the plain-language
        explainer up to the paper the field is built on.
      </span>
    </div>
  );
}

export function App(): JSX.Element {
  const [tab, setTab] = useState<Tab>('home');
  const [topic, setTopic] = useQueryParam('topic', 'fourier transform');
  const [focusKey, setFocusKey] = useState(0);
  const { enabled } = useMotionSafe();

  const searchRef = useRef<HTMLInputElement | null>(null);
  const resultsRef = useRef<HTMLDivElement | null>(null);

  const ladder = useLadder(topic);
  const reliability = useReliability();
  const sources = useSources();
  const topics = useTopics();

  /** Source ids are what the API returns; people need the names. */
  const sourceNames = useMemo(() => {
    const names = new Map<string, string>();
    if (sources.status === 'ready') {
      for (const source of sources.data.sources) names.set(source.id, source.name);
    }
    return names;
  }, [sources]);

  /**
   * The hero counters, read from the API rather than written down.
   *
   * The government count is derived from the same eligibility records the
   * build gate reads, so it cannot drift from the rule it claims to satisfy —
   * if a government source were ever added, this would say so.
   */
  const stats = useMemo<HeroStat[]>(() => {
    if (sources.status !== 'ready') return [];
    const all = sources.data.sources;
    return [
      { value: String(all.length), label: 'independent sources' },
      {
        value: String(all.filter((source) => source.collectorId !== null).length),
        label: 'custom collectors',
      },
      {
        value: String(all.filter((source) => source.eligibility.government).length),
        label: 'government sources',
      },
      { value: String(sources.data.excluded.length), label: 'ruled ineligible' },
    ];
  }, [sources]);

  /**
   * The hero diagram's five steps.
   *
   * Driven by the ladder when one has loaded, so the drawing shows real
   * coverage for the topic on screen rather than a fixed picture. Before that —
   * and for a topic nobody has collected — the counts stay null and the steps
   * render unlabelled rather than claiming zero. "Nothing found" and "never
   * looked" are different statements, and the diagram must not merge them.
   */
  const heroSteps = useMemo<LadderStep[]>(() => {
    if (ladder.status === 'ready' && ladder.data.collected) {
      return ladder.data.rungs.map((rung) => ({
        id: rung.rung,
        label: rung.label,
        count: rung.resources.length,
        empty: rung.empty,
      }));
    }
    if (sources.status === 'ready') {
      return sources.data.rungs.map((rung) => ({
        id: rung.id,
        label: rung.label,
        count: null,
        empty: false,
      }));
    }
    return [];
  }, [ladder, sources]);

  /** One line saying what the diagram above it is counting. */
  const heroCaption = useMemo(() => {
    if (ladder.status === 'ready' && ladder.data.collected) {
      const filled = ladder.data.rungs.filter((rung) => !rung.empty).length;
      return `Rungs with openly licensed material for “${ladder.data.topic}” — ${filled} of ${ladder.data.rungs.length} found.`;
    }
    return 'Five rungs, from a plain-language explainer up to the seminal paper.';
  }, [ladder]);

  /**
   * Searching is a navigation, not a scroll.
   *
   * Asking a question moves you to the page that answers it. From the climb
   * page that is a no-op on the tab and a scroll to the top; from home it is
   * the whole point of the search box.
   */
  const submitTopic = useCallback(
    (next: string) => {
      setTopic(next);
      setTab('climb');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [setTopic],
  );

  /**
   * Picking a chip in the hero is not.
   *
   * The chips sit directly above the diagram, and clicking one is how someone
   * compares coverage between topics — the gap moving from Undergraduate to
   * School is the thing worth seeing. Scrolling away from it takes the diagram
   * off screen within 400ms, so the rebuild happens where nobody is looking.
   * The results are still one scroll down, where they already were.
   */
  const pickTopic = useCallback(
    (next: string) => {
      setTopic(next);
      setTab('climb');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [setTopic],
  );

  const openTab = useCallback((next: Tab) => {
    setTab(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  return (
    <div className="min-h-screen">
      <Notice />

      <header
        className="sticky top-0 z-30 backdrop-blur-md"
        style={{
          background: 'color-mix(in oklab, var(--ground) 82%, transparent)',
          borderBottom: '1px solid var(--line)',
        }}
      >
        {/* Wraps rather than overflowing. Wordmark plus three tabs needs about
            330px and a 320px phone gives the row 280, so below that the nav
            drops to its own line instead of pushing the page sideways. */}
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 sm:gap-x-4 sm:px-5">
          <button
            type="button"
            onClick={() => openTab('home')}
            className="shrink-0"
            aria-label="Libra home"
          >
            <Wordmark />
          </button>

          <nav className="ml-auto flex gap-0.5" aria-label="Sections">
            {TABS.map((entry) => (
              <button
                key={entry.id}
                type="button"
                onClick={() => openTab(entry.id)}
                aria-current={tab === entry.id ? 'page' : undefined}
                className="relative rounded-full px-2.5 py-1.5 text-[12.5px] font-medium sm:px-3.5 sm:text-[13px]"
                style={{ color: tab === entry.id ? 'var(--accent-ink)' : 'var(--ink-soft)' }}
              >
                {/* One shared element that slides between tabs, rather than
                    three that fade independently. */}
                {tab === entry.id && (
                  <motion.span
                    layoutId={enabled ? 'tab-pill' : undefined}
                    className="absolute inset-0 rounded-full"
                    style={{ background: 'var(--accent-wash)' }}
                    transition={spring}
                  />
                )}
                <span className="relative">{entry.label}</span>
              </button>
            ))}
          </nav>

          <ThemeToggle />

          <button
            type="button"
            onClick={() => {
              openTab('climb');
              setFocusKey((key) => key + 1);
            }}
            className="hidden shrink-0 rounded-full px-4 py-2 text-[13px] font-semibold sm:block"
            style={{ background: 'var(--ink)', color: 'var(--ground)' }}
          >
            Climb a topic
          </button>
        </div>
      </header>

      <AnimatePresence mode="wait">
        <motion.main
          key={tab}
          initial={enabled ? { opacity: 0, y: 8 } : false}
          animate={{ opacity: 1, y: 0 }}
          exit={enabled ? { opacity: 0, y: -6 } : undefined}
          transition={{ duration: DURATION.base, ease: EASE }}
        >
          {tab === 'home' && (
            <>
              <Hero
                topic={topic}
                onSubmit={submitTopic}
                onPickTopic={pickTopic}
                topics={topics.status === 'ready' ? topics.data.topics : []}
                steps={heroSteps}
                caption={heroCaption}
                stats={stats}
                inputRef={searchRef}
                focusKey={focusKey}
              />
              <HomeSections
                sources={sources.status === 'ready' ? sources.data : null}
                runs={reliability.status === 'ready' ? reliability.data.runs : null}
                onOpenReliability={() => openTab('reliability')}
                onOpenSources={() => openTab('sources')}
              />
            </>
          )}

          {tab === 'climb' && (
            <div ref={resultsRef} className="mx-auto max-w-4xl px-5 pt-10 pb-24">
              <ClimbSearch
                topic={topic}
                onSubmit={submitTopic}
                inputRef={searchRef}
                focusKey={focusKey}
              />
              {ladder.status === 'loading' && <Loading label="Building the climb…" />}
              {ladder.status === 'error' && <Failed message={ladder.message} />}
              {ladder.status === 'ready' && (
                <LadderView
                  ladder={ladder.data}
                  sourceNames={sourceNames}
                  onPickTopic={submitTopic}
                />
              )}
            </div>
          )}

          {tab === 'reliability' && (
            <div className="mx-auto max-w-5xl px-5 pt-14 pb-24">
              {reliability.status === 'loading' && <Loading label="Reading collector health…" />}
              {reliability.status === 'error' && <Failed message={reliability.message} />}
              {reliability.status === 'ready' && <ReliabilityConsole data={reliability.data} />}
            </div>
          )}

          {tab === 'sources' && (
            <div className="mx-auto max-w-4xl px-5 pt-14 pb-24">
              {sources.status === 'loading' && <Loading label="Loading the source registry…" />}
              {sources.status === 'error' && <Failed message={sources.message} />}
              {sources.status === 'ready' && <SourcesView data={sources.data} />}
            </div>
          )}
        </motion.main>
      </AnimatePresence>

      <footer
        className="px-5 py-12"
        style={{ background: 'var(--ground-deep)', borderTop: '1px solid var(--line)' }}
      >
        <div className="mx-auto flex max-w-5xl flex-col gap-4 sm:flex-row sm:items-center">
          <Wordmark />
          <p
            className="max-w-xl text-[12.5px] leading-relaxed sm:ml-auto sm:text-right"
            style={{ color: 'var(--ink-faint)' }}
          >
            Libra indexes openly licensed material from independent, non-government sources. It
            stores metadata and links, never the works themselves.
          </p>
        </div>
      </footer>
    </div>
  );
}
