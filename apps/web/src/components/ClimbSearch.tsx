import { type MutableRefObject } from 'react';
import { motion } from 'motion/react';
import { SearchField } from './SearchField.tsx';
import { riseIn, useMotionSafe } from '../lib/motion.ts';

/**
 * The search box at the top of the climb.
 *
 * The home page sells the idea and can afford a hero; this page is someone
 * already using the thing, so it opens on the field and the answer. Same
 * component underneath, so a topic typed here behaves exactly as one typed on
 * the landing page — there is no second search implementation to drift.
 */
export function ClimbSearch({
  topic,
  onSubmit,
  inputRef,
  focusKey,
}: {
  topic: string;
  onSubmit: (topic: string) => void;
  inputRef: MutableRefObject<HTMLInputElement | null>;
  focusKey: number;
}): JSX.Element {
  const { safe } = useMotionSafe();

  return (
    <motion.div initial="hidden" animate="visible" variants={safe(riseIn)} className="mb-10">
      <SearchField value={topic} onSubmit={onSubmit} inputRef={inputRef} autoFocusKey={focusKey} />
    </motion.div>
  );
}
