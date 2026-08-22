import { motion } from 'motion/react';
import { DURATION, EASE, staggerParent, useMotionSafe } from '../lib/motion.ts';

/**
 * The climb, drawn as five ascending steps — and what was found on each.
 *
 * The first version of this was decoration: five bars that got taller for no
 * reason, which invited the reader to think the height meant a quantity when it
 * meant nothing at all. That is precisely the confident wrongness the
 * reliability console exists to catch, committed by the product's own hero.
 *
 * So the drawing now says two things, and keeps them visually separate:
 *
 *   The outline is the *concept*. Five rungs, each deeper than the last, fixed
 *   for every topic. Height encodes depth of material, never a count.
 *
 *   The fill is the *evidence*. A rung with material is filled and carries its
 *   count; a rung with none is left as a dashed outline, the same dashed
 *   treatment the real ladder gives an empty rung further down the page.
 *
 * That makes the gap the most visible thing in the hero, which is right: an
 * empty rung is a finding about what the open web publishes, not a blank to be
 * tidied away.
 */

export interface LadderStep {
  id: string;
  label: string;
  /** How many resources this rung holds, or null before a topic has loaded. */
  count: number | null;
  empty: boolean;
}

/** How deep each rung is, as a fraction of the deepest. Shallowest first. */
const STEP_SCALE = [0.34, 0.5, 0.66, 0.83, 1];

/** Height of the deepest riser, in px. */
const TALLEST = 102;

const MARKER = 22;

function scaleFor(index: number): number {
  return STEP_SCALE[index] ?? 1;
}

/**
 * The build is deliberately slower than the rest of the interface.
 *
 * Everywhere else motion just gets an element on screen and should stay out of
 * the way. Here the motion *is* the message: picking a topic redraws the
 * diagram, and the whole point is watching a rung fill in or drop out. At the
 * shared `base` timing the five steps finished in under a second and the change
 * read as a flicker, especially since submitting also scrolls the page toward
 * the results. These four numbers are the only knob: raise them to slow it further.
 */
const BUILD = {
  /** Wait before the first step, so the card settles before it fills. */
  lead: 0.25,
  /** Between steps. Large enough to read as a sequence, not a pop. */
  betweenSteps: 0.2,
  /** Between the parts of one step: marker, riser, label, count. */
  withinStep: 0.07,
  /** How long a riser takes to grow. */
  grow: 0.75,
} as const;

/** Softer than the shared spring: it settles rather than snaps. */
const markerSpring = {
  type: 'spring',
  stiffness: 200,
  damping: 24,
  mass: 1,
} as const;

const growUp = {
  hidden: { scaleY: 0 },
  visible: { scaleY: 1, transition: { duration: BUILD.grow, ease: EASE } },
};

const growRight = {
  hidden: { scaleX: 0 },
  visible: { scaleX: 1, transition: { duration: BUILD.grow, ease: EASE } },
};

const fadeUp = {
  hidden: { opacity: 0, y: 4 },
  visible: { opacity: 1, y: 0, transition: { duration: DURATION.base, ease: EASE } },
};

/**
 * The numbered disc, the same one the real ladder puts on its spine — including
 * the dashed, drained version it uses when a rung came back empty.
 */
function Marker({ step, empty }: { step: number; empty: boolean }): JSX.Element {
  const { safe } = useMotionSafe();
  return (
    <motion.span
      aria-hidden="true"
      className="relative z-10 flex shrink-0 items-center justify-center rounded-full text-[11px] font-semibold"
      style={{
        height: MARKER,
        width: MARKER,
        background: empty ? 'var(--surface)' : 'var(--accent)',
        border: empty ? '1.5px dashed var(--line-strong)' : '1.5px solid var(--accent)',
        color: empty ? 'var(--ink-faint)' : 'var(--on-accent)',
      }}
      variants={safe({
        hidden: { opacity: 0, scale: 0.4 },
        visible: { opacity: 1, scale: 1, transition: markerSpring },
      })}
    >
      {step}
    </motion.span>
  );
}

/** "3 found", "none found", or nothing at all before a topic has resolved. */
function Count({ step }: { step: LadderStep }): JSX.Element | null {
  const { safe } = useMotionSafe();
  if (step.count === null) return null;

  return (
    <motion.span
      className="mt-0.5 block text-[10px] tabular-nums"
      style={{ color: step.empty ? 'var(--ink-faint)' : 'var(--accent-ink)' }}
      variants={safe(fadeUp)}
    >
      {step.empty ? 'none found' : `${step.count} found`}
    </motion.span>
  );
}

/**
 * Wide screens: a staircase, read left to right.
 *
 * The risers fill their column and sit almost shoulder to shoulder. An earlier
 * version capped their width, which turned the staircase into five lollipops on
 * stalks — the silhouette is the whole point, so the gutter stays hairline.
 */
function Staircase({ steps }: { steps: LadderStep[] }): JSX.Element {
  const { safe } = useMotionSafe();

  return (
    <ol className="flex items-end gap-1.5">
      {steps.map((step, index) => {
        const riser = Math.max(scaleFor(index) * TALLEST - MARKER, 0);
        return (
          // A motion.li: variants propagate only through motion components, and
          // a plain <li> here would strand every step at its hidden state.
          <motion.li
            key={step.id}
            variants={safe(staggerParent(BUILD.withinStep))}
            className="flex min-w-0 flex-1 flex-col items-center"
          >
            <div
              className="flex w-full flex-col items-center justify-end"
              style={{ height: TALLEST }}
            >
              <Marker step={index + 1} empty={step.empty} />
              <div className="relative w-full" style={{ height: riser, marginTop: -1 }}>
                {/* The outline: always drawn, so the rung exists on the diagram
                    whether or not anything was found for it. */}
                <span
                  aria-hidden="true"
                  className="absolute inset-0 rounded-t-lg"
                  style={{
                    borderTop: step.empty
                      ? '1.5px dashed var(--line-strong)'
                      : '1px solid var(--accent-edge)',
                    borderLeft: step.empty ? '1.5px dashed var(--line-strong)' : 'none',
                    borderRight: step.empty ? '1.5px dashed var(--line-strong)' : 'none',
                  }}
                />
                {/* The fill: only where material exists. Grows from the
                    baseline, so the step reads as being built upward. */}
                {!step.empty && (
                  <motion.span
                    aria-hidden="true"
                    className="absolute inset-0 origin-bottom rounded-t-lg"
                    style={{ background: 'var(--accent-wash)' }}
                    variants={safe(growUp)}
                  />
                )}
              </div>
            </div>

            <motion.span
              className="mt-2 w-full truncate text-center text-[10.5px] font-medium"
              style={{ color: 'var(--ink-soft)' }}
              variants={safe(fadeUp)}
            >
              {step.label}
            </motion.span>
            <Count step={step} />
          </motion.li>
        );
      })}
    </ol>
  );
}

/**
 * Narrow screens: the same climb turned on its side.
 *
 * Five labels across a 390px phone gives each about sixty pixels, and
 * "Undergraduate" does not fit in sixty pixels at any size worth reading.
 * Rotating the diagram gives the label a full line and the bar the width it
 * needs, so nothing has to be truncated or shrunk into illegibility.
 */
function Rows({ steps }: { steps: LadderStep[] }): JSX.Element {
  const { safe } = useMotionSafe();

  return (
    <ol className="grid gap-2.5">
      {steps.map((step, index) => (
        <motion.li
          key={step.id}
          variants={safe(staggerParent(BUILD.withinStep))}
          className="flex items-center gap-3"
        >
          <Marker step={index + 1} empty={step.empty} />
          <div className="w-25 shrink-0 text-left">
            <motion.span
              className="block text-[11.5px] font-medium"
              style={{ color: 'var(--ink-soft)' }}
              variants={safe(fadeUp)}
            >
              {step.label}
            </motion.span>
            <Count step={step} />
          </div>
          <span className="relative block h-2.5 min-w-0 flex-1">
            <span
              aria-hidden="true"
              className="absolute inset-y-0 left-0 rounded-full"
              style={{
                width: `${scaleFor(index) * 100}%`,
                border: step.empty
                  ? '1.5px dashed var(--line-strong)'
                  : '1px solid var(--accent-edge)',
              }}
            />
            {!step.empty && (
              <motion.span
                aria-hidden="true"
                className="absolute inset-y-0 left-0 origin-left rounded-full"
                style={{ width: `${scaleFor(index) * 100}%`, background: 'var(--accent-wash)' }}
                variants={safe(growRight)}
              />
            )}
          </span>
        </motion.li>
      ))}
    </ol>
  );
}

export function HeroLadder({
  steps,
  topic,
  caption,
}: {
  steps: LadderStep[];
  topic: string;
  caption: string;
}): JSX.Element | null {
  const { safe } = useMotionSafe();
  if (steps.length === 0) return null;

  return (
    // Keyed on the topic so the whole diagram rebuilds when someone searches.
    // That replay is the point: it ties the search box to the answer, and it is
    // where a gap appearing or filling in becomes visible rather than being a
    // silent swap of one static picture for another.
    //
    // It also drives its own entrance rather than inheriting one. The hero wraps
    // this in a plain padding div, and a plain element anywhere in the chain
    // stops variant propagation dead — every step would sit at `hidden` and the
    // diagram would render as blank space.
    <motion.div
      key={topic}
      initial="hidden"
      animate="visible"
      variants={safe(staggerParent(BUILD.betweenSteps, BUILD.lead))}
    >
      <div role="img" aria-label={caption}>
        <div className="sm:hidden">
          <Rows steps={steps} />
        </div>
        <div className="hidden sm:block">
          <Staircase steps={steps} />
        </div>
      </div>

      <motion.p
        variants={safe(fadeUp)}
        className="mt-5 text-center text-[11px] leading-relaxed"
        style={{ color: 'var(--ink-faint)' }}
      >
        {caption}
      </motion.p>
    </motion.div>
  );
}
