import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, useInView } from 'motion/react';
import { DURATION, EASE, riseIn, spring, staggerParent, useMotionSafe } from '../lib/motion.ts';
import type { RunSummary, SourcesResponse } from '../lib/types.ts';

/**
 * Everything below the hero on the landing page.
 *
 * Three questions a judge asks in order — what do you read, what did you get,
 * and what happens when it breaks — answered in that order, from live data.
 * None of these numbers are typed in: they are summed from the same runs the
 * reliability console shows, so the landing page cannot overstate the work.
 */

function SectionHeading({
  eyebrow,
  title,
  children,
}: {
  eyebrow: string;
  title: string;
  children?: React.ReactNode;
}): JSX.Element {
  const { safe } = useMotionSafe();
  return (
    <motion.div variants={safe(riseIn)} className="mx-auto mb-10 max-w-2xl text-center">
      <p
        className="text-[11px] font-semibold tracking-[0.14em] uppercase"
        style={{ color: 'var(--accent-ink)' }}
      >
        {eyebrow}
      </p>
      <h2 className="display mt-3" style={{ fontSize: 'clamp(1.9rem, 4vw, 2.9rem)' }}>
        {title}
      </h2>
      {children !== undefined && (
        <p
          className="mx-auto mt-4 max-w-xl text-[15px] leading-relaxed"
          style={{ color: 'var(--ink-soft)' }}
        >
          {children}
        </p>
      )}
    </motion.div>
  );
}

/**
 * A segment of an annulus, between two angles measured in degrees clockwise
 * from straight up.
 *
 * The trail is built from several of these because SVG has no conic gradient
 * and a radial one fades outward, which reads as a smudge rather than a beam.
 * The hole in the middle is why the centre can stay transparent: a solid pie
 * slice would sweep across the total four times a minute, so it used to be
 * covered by an opaque disc. Cutting the hole out of the shape itself is the
 * same result without painting over the background.
 */
function wedge(
  cx: number,
  cy: number,
  rInner: number,
  rOuter: number,
  fromDeg: number,
  toDeg: number,
): string {
  const point = (radius: number, deg: number): string => {
    const rad = ((deg - 90) * Math.PI) / 180;
    return `${(cx + radius * Math.cos(rad)).toFixed(2)} ${(cy + radius * Math.sin(rad)).toFixed(2)}`;
  };
  const large = Math.abs(toDeg - fromDeg) > 180 ? 1 : 0;
  return [
    `M ${point(rOuter, fromDeg)}`,
    `A ${rOuter} ${rOuter} 0 ${large} 1 ${point(rOuter, toDeg)}`,
    `L ${point(rInner, toDeg)}`,
    `A ${rInner} ${rInner} 0 ${large} 0 ${point(rInner, fromDeg)}`,
    'Z',
  ].join(' ');
}

interface Plot {
  sourceId: string;
  records: number;
  /** 0 at the centre, 1 at the outer ring. */
  distance: number;
  angle: number;
}

/**
 * The collection radar.
 *
 * A pie chart of row counts would be a chart about Libra. This is a picture of
 * the corpus: one blip per source, placed by how much it has contributed —
 * heavy sources sit near the centre, thin ones out at the edge — and swept by a
 * rotating arm because collection is something that happened over time rather
 * than a static total.
 *
 * Positions are derived, not decorative. Angle is the source's rank around the
 * circle so the layout is stable between renders; radius is rank too, spread
 * evenly from the innermost ring outward, and size carries the row count.
 *
 * Radius is deliberately rank and not share. Share put four of six sources
 * inside the outer quarter — Wikibooks contributes 310 rows and everything else
 * between 15 and 200, so a proportional radius collapses the tail into one
 * band — and it put the largest source at radius zero, underneath the total.
 * Rank spreads them across the rings and keeps the centre clear; the magnitude
 * is still readable, in the size of each blip.
 */
function Radar({ plots, total }: { plots: Plot[]; total: number }): JSX.Element {
  const { safe, enabled } = useMotionSafe();
  const size = 380;
  const centre = size / 2;
  const outer = centre - 20;
  // Nothing is plotted inside this. The total sits in the middle at roughly
  // 2.7rem, so a blip any closer collides with the number rather than reading
  // as "closest to the centre".
  const innermost = 92;

  return (
    <motion.div variants={safe(riseIn)} className="relative mx-auto" style={{ width: size }}>
      <svg viewBox={`0 0 ${size} ${size}`} className="w-full" role="img" aria-label="Collection radar">

        {[1, 0.84, 0.68, 0.52].map((ratio, index) => (
          <motion.circle
            key={ratio}
            cx={centre}
            cy={centre}
            r={outer * ratio}
            fill="none"
            stroke="var(--line-strong)"
            strokeWidth="1"
            initial={enabled ? { r: outer * ratio * 0.84, opacity: 0 } : false}
            whileInView={{ r: outer * ratio, opacity: 1 }}
            viewport={{ once: true, margin: '-60px' }}
            transition={{ duration: DURATION.slow, ease: EASE, delay: index * 0.07 }}
          />
        ))}

        {/* Axes stop short of the middle: a crosshair through the total makes
            the digits harder to read and adds nothing. */}
        <line x1={centre} y1={centre - outer} x2={centre} y2={centre - innermost + 14} stroke="var(--line)" strokeWidth="1" />
        <line x1={centre} y1={centre + innermost - 14} x2={centre} y2={centre + outer} stroke="var(--line)" strokeWidth="1" />
        <line x1={centre - outer} y1={centre} x2={centre - innermost + 14} y2={centre} stroke="var(--line)" strokeWidth="1" />
        <line x1={centre + innermost - 14} y1={centre} x2={centre + outer} y2={centre} stroke="var(--line)" strokeWidth="1" />

        {/* The sweep: a bright leading edge with a trail that fades behind it.
            Built from eight wedges of falling opacity rather than one gradient,
            because the fade has to run *around* the circle and SVG's radial
            gradient only fades outward — which reads as a smudge, not a beam.
            Stops entirely for anyone who asked for reduced motion. */}
        {enabled && (
          <g>
            {/* Rotated by SVG's own transform, not a CSS one.
                `transform-origin: 190px 190px` on an SVG child resolves against
                the rendered box, and this <svg> is scaled to its container by
                `w-full` — so the group orbited an off-centre point instead of
                spinning about the hub. `animateTransform` takes its origin in
                user units, which is unambiguous at any rendered size. */}
            <animateTransform
              attributeName="transform"
              attributeType="XML"
              type="rotate"
              from={`0 ${centre} ${centre}`}
              to={`360 ${centre} ${centre}`}
              dur="6s"
              repeatCount="indefinite"
            />
            {Array.from({ length: 8 }, (_, index) => (
              <path
                key={index}
                d={wedge(centre, centre, innermost - 14, outer, -(index + 1) * 7, -index * 7)}
                fill="var(--accent)"
                opacity={0.16 * (1 - index / 8)}
              />
            ))}
            <line
              x1={centre}
              y1={centre - innermost + 14}
              x2={centre}
              y2={centre - outer}
              stroke="var(--accent)"
              strokeWidth="1.5"
              opacity="0.45"
            />
          </g>
        )}

        {plots.map((plot, index) => {
          const radius = innermost + plot.distance * (outer - innermost);
          const x = centre + radius * Math.cos(plot.angle);
          const y = centre + radius * Math.sin(plot.angle);
          // Area, not radius, tracks the count: doubling the rows should look
          // like twice as much ink, and a linear radius would look like four
          // times. Clamped so a 15-row fixture stays visible and a 310-row
          // source does not become a planet.
          const dot = 3.5 + Math.min(11, Math.sqrt(plot.records) * 0.55);
          return (
            <motion.g
              key={plot.sourceId}
              initial={enabled ? { opacity: 0 } : false}
              whileInView={{ opacity: 1 }}
              viewport={{ once: true, margin: '-60px' }}
              transition={{ duration: DURATION.base, ease: EASE, delay: 0.35 + index * 0.09 }}
            >
              {/* The halo breathes; the blip itself does not. A contact that
                  moved would imply the reading changed, and these are settled
                  counts — only the attention is animated. Staggered so the
                  circle reads as several independent things, not one pulse. */}
              <motion.circle
                cx={x}
                cy={y}
                fill="var(--accent)"
                animate={
                  enabled
                    ? { r: [dot + 3, dot + 10, dot + 3], opacity: [0.2, 0.03, 0.2] }
                    : { r: dot + 5, opacity: 0.13 }
                }
                transition={{
                  duration: 2.8,
                  repeat: Infinity,
                  ease: 'easeInOut',
                  delay: index * 0.42,
                }}
              />
              <circle cx={x} cy={y} r={dot} fill="var(--accent)" />
            </motion.g>
          );
        })}
      </svg>

      {/* Nothing is drawn behind the total: the rings all sit outside it, the
          axes stop short of it, and the sweep is an annulus with a hole where
          the number goes. The middle is genuinely empty rather than covered. */}
      <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
        <div>
          <span className="display block tabular-nums" style={{ fontSize: 'clamp(2rem, 5vw, 2.7rem)' }}>
            {total.toLocaleString()}
          </span>
          <span
            className="mt-1 block text-[10.5px] font-semibold tracking-[0.14em] uppercase"
            style={{ color: 'var(--ink-faint)' }}
          >
            rows extracted
          </span>
        </div>
      </div>
    </motion.div>
  );
}

/**
 * Small numbers as words, because a heading is prose.
 *
 * The heading used to read "Five sites, chosen the hard way" as a literal, and
 * it was wrong within a week of being written — Khan Academy was dropped, OER
 * Commons excluded, PLOS and Open Library added, and the page went on claiming
 * five. A count derived from the registry cannot drift from it.
 */
const NUMBER_WORDS = [
  'No',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
] as const;

function inWords(count: number): string {
  return NUMBER_WORDS[count] ?? String(count);
}

const REPAIR_STEPS = [
  {
    step: '01',
    title: 'Check every run',
    body: 'Eight checks against a written contract. Fill rate, value shape, and whether a whole column has quietly become one repeated string.',
  },
  {
    step: '02',
    title: 'Write the prompt from evidence',
    body: 'Field names, measured rates and real offending values, inside the CLI’s 1000-character budget. Never “the scraper is broken”.',
  },
  {
    step: '03',
    title: 'Judge the preview',
    body: 'The proposed template’s own preview runs back through the same contract. This step is the one usually skipped.',
  },
  {
    step: '04',
    title: 'Promote, or refuse',
    body: 'Only if the failing checks clear and nothing new breaks. Otherwise it is rejected and production is untouched.',
  },
] as const;

/** How long the marker rests on a step before moving to the next. */
const STEP_MS = 2600;

/**
 * The fill stops just short of the move, so the bar reads as completing the
 * step rather than being cut off by the jump to the next one.
 */
const FILL_MS = STEP_MS - 220;

/**
 * The repair loop — running, rather than listed.
 *
 * These four steps are a cycle that executes on every collector run, and four
 * static cards read as a list. So the section runs it: a marker rides the top
 * edge from step to step, the thread through the gaps fills in behind it, and
 * from the last step it travels the whole way back to the first — the return is
 * the part that makes this a loop and not a pipeline, so it is given a slower
 * curve of its own rather than the same spring as a step-to-step move.
 *
 * The marker is one element moved by `layoutId`: it lives inside whichever card
 * is lit and motion animates it from its old box to its new one. There is no
 * positioning arithmetic tied to the grid, so it stays correct at one column or
 * four, and it cannot drift out of step with the cards.
 *
 * Hovering does nothing at all, and that is a correction rather than an
 * omission. Pinning the loop to the hovered card sounded considerate and was
 * the opposite: mousing across the row is the first thing anyone does, so the
 * one gesture guaranteed to happen was the one that stopped the loop. All that
 * was left was a line appearing under the pointer, which reads as a hover
 * effect on cards that are not even clickable.
 *
 * Two rules this had to respect:
 *
 * - **Colour moves by CSS transition, not by motion.** The palette is `oklch()`,
 *   which motion's colour interpolation does not parse — it would snap. Handing
 *   those to CSS also means the reduced-motion block in `index.css` flattens
 *   them for free.
 * - **Nothing here writes `transform` on a card.** The card's entrance is
 *   variant-driven, and both a CSS transform transition and an `animate` prop
 *   would fight motion for that element every frame — an `animate` prop would
 *   additionally stop the parent's variants from reaching it, which is the
 *   invisible-page bug this repo has already had once.
 */
function RepairLoop(): JSX.Element {
  const { safe, enabled } = useMotionSafe();
  const list = useRef<HTMLOListElement>(null);
  const inView = useInView(list, { amount: 0.35 });
  // Direction is carried alongside the index rather than derived from the
  // previous render, because a ref read during render is double-invoked under
  // StrictMode and the wrap would be missed in development.
  const [cursor, setCursor] = useState({ index: 0, returning: false });

  // On screen is the only condition. Nothing burns frames scrolled past, and
  // nothing the visitor does can stall it.
  const cycling = enabled && inView;

  useEffect(() => {
    if (!cycling) return;
    const timer = window.setInterval(() => {
      setCursor((current) => {
        const index = (current.index + 1) % REPAIR_STEPS.length;
        return { index, returning: index < current.index };
      });
    }, STEP_MS);
    return () => window.clearInterval(timer);
  }, [cycling]);

  // −1 is "nothing lit" — the resting state for a visitor who asked for reduced
  // motion, where every step keeps the accent it has always had and no card is
  // singled out.
  const lit = enabled ? cursor.index : -1;

  return (
    <motion.ol
      ref={list}
      variants={safe(staggerParent(0.07))}
      className="grid gap-3 md:grid-cols-4"
    >
      {REPAIR_STEPS.map((entry, index) => {
        const isLit = index === lit;
        const dim = lit !== -1 && !isLit;
        return (
          <motion.li
            key={entry.step}
            variants={safe(riseIn)}
            className="relative rounded-2xl border p-5"
            style={{
              // The whole card changes, not a hairline on its edge. A 2px bar
              // moving once every two and a half seconds is beneath noticing on
              // a row this wide; a card that fills cannot be missed.
              background: isLit ? 'var(--accent-wash)' : 'var(--surface)',
              borderColor: isLit ? 'var(--accent-edge)' : 'var(--line)',
              boxShadow: isLit ? 'var(--shadow-lift)' : 'none',
              transition:
                'background-color 420ms ease, border-color 420ms ease, box-shadow 420ms ease',
            }}
          >
            {/* The marker, inset from the corners so it sits on the straight
                part of the top edge rather than across the radius.

                It carries a fill that runs left to right over the step's dwell.
                That is the difference between motion and a state change: a card
                that recolours every 2.6s is four events a visitor can look away
                and miss, while a bar that is always crossing says the loop is
                running and shows how long a step has left. */}
            {isLit && enabled && (
              <motion.span
                layoutId="repair-marker"
                aria-hidden="true"
                className="absolute -top-px right-4 left-4 h-[3px] overflow-hidden rounded-full"
                style={{ background: 'var(--accent-edge)' }}
                transition={
                  cursor.returning ? { duration: DURATION.slow, ease: EASE } : spring
                }
              >
                {/* Keyed by the step so it remounts and refills each time.
                    Linear, because it is standing in for a clock. */}
                <motion.span
                  key={lit}
                  className="block h-full w-full rounded-full"
                  style={{ background: 'var(--accent)', transformOrigin: 'left' }}
                  initial={{ scaleX: 0 }}
                  animate={{ scaleX: 1 }}
                  transition={{ duration: FILL_MS / 1000, ease: 'linear' }}
                />
              </motion.span>
            )}

            {/* There was a connector here — a short thread in each grid gap,
                level with the marker, meant to make the four cards read as one
                track. It did the opposite. The cards draw no visible line along
                their top edge for it to continue, and the marker is inset from
                the corners, so the threads floated in the gaps with a hole at
                each end and read as rendering debris rather than as a
                connection. The marker moving between cards already says the
                steps are a sequence; the dashes only added something to
                explain. */}

            <span
              className="display block text-[13px] tracking-[0.1em]"
              style={{
                color: dim ? 'var(--ink-faint)' : 'var(--accent)',
                transition: 'color 420ms ease',
              }}
            >
              {entry.step}
            </span>
            <p className="mt-3 text-[14.5px] font-semibold">{entry.title}</p>
            <p className="mt-2 text-[13px] leading-relaxed" style={{ color: 'var(--ink-soft)' }}>
              {entry.body}
            </p>
          </motion.li>
        );
      })}
    </motion.ol>
  );
}

export function HomeSections({
  sources,
  runs,
  onOpenReliability,
  onOpenSources,
}: {
  sources: SourcesResponse | null;
  runs: RunSummary[] | null;
  onOpenReliability: () => void;
  onOpenSources: () => void;
}): JSX.Element | null {
  const { safe } = useMotionSafe();

  const collected = useMemo(() => {
    const byId = new Map<string, number>();
    for (const run of runs ?? []) {
      byId.set(run.sourceId, (byId.get(run.sourceId) ?? 0) + run.rowCount);
    }
    return byId;
  }, [runs]);

  const totalRows = useMemo(
    () => [...collected.values()].reduce((sum, count) => sum + count, 0),
    [collected],
  );

  const plots = useMemo<Plot[]>(() => {
    const entries = [...collected.entries()].sort((a, b) => b[1] - a[1]);
    if (entries.length === 0) return [];
    const last = Math.max(1, entries.length - 1);
    return entries.map(([sourceId, records], index) => ({
      sourceId,
      records,
      // Rank, not share: heaviest contributor on the innermost ring, then one
      // ring outward each. Share collapsed the tail into a single band, because
      // one source contributes half the corpus and the rest are long.
      distance: index / last,
      // Evenly around the circle, in the same rank order, so the blips read as
      // a spiral outward rather than a scatter.
      angle: (index / entries.length) * Math.PI * 2 - Math.PI / 2,
    }));
  }, [collected]);

  if (sources === null) return null;

  const withCollectors = sources.sources.filter((source) => source.collectorId !== null);
  // The test fixture has a collector and is not a site Libra reads, so it is
  // counted out of the heading and shown in the grid with everything else.
  const realSources = withCollectors.filter((source) => !source.fixture);
  const name = (id: string): string =>
    sources.sources.find((source) => source.id === id)?.name ?? id;

  return (
    <>
      {/* ---- What is read ---------------------------------------------- */}
      <motion.section
        initial="hidden"
        whileInView="visible"
        viewport={{ once: true, margin: '-80px' }}
        variants={safe(staggerParent(0.08))}
        className="mx-auto max-w-6xl px-5 py-20"
      >
        <SectionHeading
          eyebrow="What Libra reads"
          title={`${inWords(realSources.length)} sites, chosen the hard way`}
        >
          Every source is an independent non-profit or a private university, declared with a written
          eligibility record. Public universities and government bodies are out, however good their
          material — a rule the build enforces rather than the README promising it.
        </SectionHeading>

        <motion.div variants={safe(staggerParent(0.06))} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {withCollectors.map((source) => (
            <motion.a
              key={source.id}
              href={source.homepage}
              target="_blank"
              rel="noreferrer"
              variants={safe(riseIn)}
              className="block rounded-2xl border p-5 transition-shadow hover:shadow-[var(--shadow-lift)]"
              style={{ background: 'var(--surface)', borderColor: 'var(--line)' }}
            >
              <p className="text-[15px] font-semibold">{source.name}</p>
              <p className="mt-1 text-[12.5px] leading-relaxed" style={{ color: 'var(--ink-soft)' }}>
                {source.operator}
              </p>
              <p className="mt-3 font-mono text-[11px]" style={{ color: 'var(--ink-faint)' }}>
                {source.collectorId}
              </p>
              <p className="mt-3 text-[12px] tabular-nums" style={{ color: 'var(--accent-ink)' }}>
                {(collected.get(source.id) ?? 0).toLocaleString()} rows extracted
              </p>
            </motion.a>
          ))}
        </motion.div>

        <motion.p variants={safe(riseIn)} className="mt-6 text-center text-[13px]" style={{ color: 'var(--ink-faint)' }}>
          {sources.excluded.length} more were ruled ineligible and are recorded with the reason.{' '}
          <button type="button" onClick={onOpenSources} className="underline underline-offset-4" style={{ color: 'var(--accent-ink)' }}>
            See the registry
          </button>
        </motion.p>
      </motion.section>

      {/* ---- What came back --------------------------------------------- */}
      <motion.section
        initial="hidden"
        whileInView="visible"
        viewport={{ once: true, margin: '-80px' }}
        variants={safe(staggerParent(0.08))}
        className="py-20"
        style={{ background: 'var(--ground-deep)' }}
      >
        <div className="mx-auto max-w-6xl px-5">
          <SectionHeading eyebrow="What came back" title="The corpus, as it actually stands">
            One blip per source, placed by how much it contributed. Nothing here is illustrative —
            the figures are summed from the same collector runs the reliability console shows.
          </SectionHeading>

          <Radar plots={plots} total={totalRows} />

          <motion.ul
            variants={safe(staggerParent(0.05))}
            className="mx-auto mt-10 grid max-w-3xl gap-2 sm:grid-cols-2"
          >
            {plots.map((plot) => (
              <motion.li
                key={plot.sourceId}
                variants={safe(riseIn)}
                className="flex items-baseline gap-3 rounded-xl px-4 py-2.5 text-[13px]"
                style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}
              >
                <span
                  aria-hidden="true"
                  className="size-2 shrink-0 rounded-full"
                  style={{ background: 'var(--accent)' }}
                />
                <span className="min-w-0 flex-1 truncate">{name(plot.sourceId)}</span>
                <span className="tabular-nums" style={{ color: 'var(--ink-faint)' }}>
                  {plot.records.toLocaleString()}
                </span>
              </motion.li>
            ))}
          </motion.ul>
        </div>
      </motion.section>

      {/* ---- What happens when it breaks --------------------------------- */}
      <motion.section
        initial="hidden"
        whileInView="visible"
        viewport={{ once: true, margin: '-80px' }}
        variants={safe(staggerParent(0.08))}
        className="mx-auto max-w-6xl px-5 py-20"
      >
        <SectionHeading eyebrow="When a site changes" title="A repair nothing takes on trust">
          Sites move. The dangerous version is not a scraper that stops — it is one that keeps
          returning beautifully shaped rows that are wrong. Libra checks for that, writes its own
          repair prompt from what it measured, and refuses to promote a fix it has not seen work.
        </SectionHeading>

        <RepairLoop />

        <motion.div variants={safe(riseIn)} className="mt-8 text-center">
          <button
            type="button"
            onClick={onOpenReliability}
            className="rounded-full px-5 py-2.5 text-[13.5px] font-semibold"
            style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}
          >
            Watch a real repair, recomputed live
          </button>
        </motion.div>
      </motion.section>
    </>
  );
}
