import type { ReactNode } from 'react';
import { motion } from 'motion/react';
import { riseIn, staggerParent, useMotionSafe } from '../lib/motion.ts';

/**
 * The heading for a section that is not the ladder.
 *
 * The ladder gets a hero; these two get the same shape at a smaller size, so
 * moving between tabs feels like moving inside one site rather than between
 * three that were designed on different days.
 */
export function PageHeader({
  eyebrow,
  title,
  children,
}: {
  eyebrow: string;
  title: string;
  children: ReactNode;
}): JSX.Element {
  const { safe } = useMotionSafe();

  return (
    <motion.header
      initial="hidden"
      animate="visible"
      variants={safe(staggerParent(0.06))}
      className="mb-12"
    >
      <motion.p
        variants={safe(riseIn)}
        className="text-[11px] font-medium tracking-[0.14em] uppercase"
        style={{ color: 'var(--ink-faint)' }}
      >
        {eyebrow}
      </motion.p>
      <motion.h1
        variants={safe(riseIn)}
        className="display mt-2.5"
        style={{ fontSize: 'clamp(2rem, 4.4vw, 2.9rem)' }}
      >
        {title}
      </motion.h1>
      <motion.p
        variants={safe(riseIn)}
        className="mt-4 max-w-2xl text-[14.5px] leading-relaxed"
        style={{ color: 'var(--ink-soft)' }}
      >
        {children}
      </motion.p>
    </motion.header>
  );
}

/** A small caps label that separates blocks within a section. */
export function SectionLabel({ children }: { children: ReactNode }): JSX.Element {
  return (
    <h2
      className="mb-4 text-[11px] font-semibold tracking-[0.14em] uppercase"
      style={{ color: 'var(--ink-faint)' }}
    >
      {children}
    </h2>
  );
}
