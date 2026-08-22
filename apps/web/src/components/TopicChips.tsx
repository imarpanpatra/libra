import { motion } from 'motion/react';
import { markerIn, spring, staggerParent, useMotionSafe } from '../lib/motion.ts';

/**
 * The topics Libra actually holds.
 *
 * These are not suggestions in the autocomplete sense — they are the complete
 * set of what has been collected, which is why they are always visible rather
 * than appearing on keystroke. Searching never scrapes, so anything not on this
 * list will come back empty, and hiding the list would make that feel like a
 * bug instead of a boundary.
 */
export function TopicChips({
  topics,
  current,
  onPick,
  tone = 'quiet',
}: {
  topics: string[];
  current?: string;
  onPick: (topic: string) => void;
  tone?: 'quiet' | 'loud';
}): JSX.Element | null {
  const { enabled, safe } = useMotionSafe();
  if (topics.length === 0) return null;

  return (
    <motion.div
      variants={safe(staggerParent(0.04))}
      className="flex flex-wrap items-center justify-center gap-2"
    >
      {topics.map((topic) => {
        const active = current === topic;
        return (
          <motion.button
            key={topic}
            variants={safe(markerIn)}
            whileHover={enabled ? { y: -2 } : undefined}
            whileTap={enabled ? { scale: 0.96 } : undefined}
            transition={spring}
            type="button"
            onClick={() => onPick(topic)}
            aria-current={active ? 'true' : undefined}
            className={
              tone === 'loud'
                ? 'rounded-full px-4 py-2 text-[13px] font-medium'
                : 'rounded-full border px-3 py-1.5 text-[12.5px] font-medium'
            }
            style={
              tone === 'loud'
                ? { background: 'var(--accent-wash)', color: 'var(--accent-ink)' }
                : {
                    background: active ? 'var(--accent-wash)' : 'var(--surface)',
                    borderColor: active ? 'var(--accent-edge)' : 'var(--line)',
                    color: active ? 'var(--accent-ink)' : 'var(--ink-soft)',
                  }
            }
          >
            {topic}
          </motion.button>
        );
      })}
    </motion.div>
  );
}
