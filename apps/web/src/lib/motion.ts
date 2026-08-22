import { useReducedMotion, type Transition, type Variants } from 'motion/react';

/**
 * Shared motion language.
 *
 * One easing curve and three durations, defined once, so the whole interface
 * moves like a single thing rather than a collection of components that each
 * invented their own timing.
 *
 * Everything here also has to survive `prefers-reduced-motion`. Animation is
 * decoration on a page whose job is to help someone find study material; a
 * visitor who has asked their system for less movement gets the finished state
 * immediately, with no transition and no layout shift.
 */

/** Gentle deceleration. Fast at the start, settles without bouncing. */
export const EASE = [0.16, 1, 0.3, 1] as const;

export const DURATION = {
  quick: 0.18,
  base: 0.42,
  slow: 0.7,
} as const;

export const spring: Transition = {
  type: 'spring',
  stiffness: 380,
  damping: 32,
  mass: 0.8,
};

/** Rise and fade in. The default entrance for anything that is not a list. */
export const riseIn: Variants = {
  hidden: { opacity: 0, y: 14 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: DURATION.base, ease: EASE },
  },
};

/**
 * Parent of a staggered list.
 *
 * `delayChildren` lets the ladder's spine start drawing before the first rung
 * appears, so the climb reads as one gesture rather than two.
 */
export function staggerParent(stagger = 0.07, delayChildren = 0): Variants {
  return {
    hidden: {},
    visible: {
      transition: { staggerChildren: stagger, delayChildren },
    },
  };
}

/** A card sliding in from the left, used inside a rung. */
export const slideInLeft: Variants = {
  hidden: { opacity: 0, x: -10 },
  visible: {
    opacity: 1,
    x: 0,
    transition: { duration: DURATION.base, ease: EASE },
  },
};

/** A rung marker landing on the spine. */
export const markerIn: Variants = {
  hidden: { opacity: 0, scale: 0.5 },
  visible: { opacity: 1, scale: 1, transition: spring },
};

/**
 * Returns variants unchanged, or stripped of movement when the visitor has
 * asked for reduced motion.
 *
 * Stripping rather than disabling matters: an element that never runs its
 * `visible` variant would stay at `opacity: 0` and vanish from the page.
 */
export function useMotionSafe(): { enabled: boolean; safe: (variants: Variants) => Variants } {
  const prefersReduced = useReducedMotion();

  return {
    enabled: !prefersReduced,
    safe: (variants) =>
      prefersReduced
        ? {
            hidden: { opacity: 1 },
            visible: { opacity: 1, transition: { duration: 0 } },
          }
        : variants,
  };
}
