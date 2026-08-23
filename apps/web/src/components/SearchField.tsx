import { useEffect, useRef, useState, type FormEvent, type MutableRefObject } from 'react';
import { motion } from 'motion/react';
import { DURATION, EASE, spring, useMotionSafe } from '../lib/motion.ts';

/**
 * The one input on the site.
 *
 * Drawn as a single pill with the button inside it rather than a field and a
 * button side by side, because searching is the whole product and it should
 * look like one object you act on, not two controls you assemble.
 *
 * The draft is local so typing does not refetch on every keystroke, but it
 * re-syncs whenever the committed topic changes underneath it — a suggestion
 * chip, a shared link, or the back button all move the topic without touching
 * this field, and a stale value in the box would be a lie about what is on
 * screen.
 */
export function SearchField({
  value,
  onSubmit,
  inputRef,
  autoFocusKey,
}: {
  value: string;
  onSubmit: (topic: string) => void;
  inputRef?: MutableRefObject<HTMLInputElement | null>;
  /** Bumping this focuses the field, so the header CTA can aim at it. */
  autoFocusKey?: number;
}): JSX.Element {
  const [draft, setDraft] = useState(value);
  const [focused, setFocused] = useState(false);
  const { enabled } = useMotionSafe();
  const ownRef = useRef<HTMLInputElement | null>(null);
  const ref = inputRef ?? ownRef;

  useEffect(() => setDraft(value), [value]);

  useEffect(() => {
    if (autoFocusKey === undefined || autoFocusKey === 0) return;
    ref.current?.focus();
  }, [autoFocusKey, ref]);

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    // An empty box is not a search, and submitting one used to hang the page:
    // the ladder hook skips fetching for a blank topic, so its state stayed
    // `loading` and the climb sat under "Building the climb…" for ever. The
    // field is put back to what is actually on screen instead, which says
    // "nothing changed" rather than leaving a cleared box above stale results.
    if (draft.trim() === '') {
      setDraft(value);
      return;
    }
    onSubmit(draft);
  };

  return (
    <form onSubmit={submit} className="relative mx-auto w-full max-w-xl" role="search">
      {/* The focus ring lives outside the pill so the pill's own radius stays
          clean; it grows rather than snapping, which is the only movement the
          primary action makes. */}
      <motion.span
        aria-hidden="true"
        className="pointer-events-none absolute -inset-[5px] rounded-full"
        style={{ background: 'var(--accent-wash)' }}
        initial={false}
        animate={{ opacity: focused ? 1 : 0, scale: focused ? 1 : 0.97 }}
        transition={{ duration: DURATION.quick, ease: EASE }}
      />

      <div
        className="relative flex items-center gap-2 rounded-full py-1.5 pr-1.5 pl-4 sm:pl-5"
        style={{
          background: 'var(--surface)',
          border: `1px solid ${focused ? 'var(--accent)' : 'var(--line-strong)'}`,
          boxShadow: focused ? 'var(--shadow-lift)' : 'var(--shadow-md)',
          transition: `border-color ${DURATION.quick}s, box-shadow ${DURATION.quick}s`,
        }}
      >
        <svg
          className="h-[18px] w-[18px] shrink-0"
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          aria-hidden="true"
          style={{ color: 'var(--ink-faint)' }}
        >
          <circle cx="9" cy="9" r="6" />
          <path d="m13.5 13.5 3.5 3.5" />
        </svg>

        <input
          ref={ref}
          type="search"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder="Name a concept — fourier transform, optics…"
          aria-label="Topic to climb"
          className="search-field min-w-0 flex-1 bg-transparent py-2.5 text-[15px] outline-none placeholder:opacity-70"
          style={{ color: 'var(--ink)' }}
        />

        <motion.button
          type="submit"
          whileHover={enabled ? { y: -1 } : undefined}
          whileTap={enabled ? { scale: 0.97 } : undefined}
          transition={spring}
          className="shrink-0 rounded-full px-5 py-2.5 text-[14px] font-semibold sm:px-6"
          style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}
        >
          Climb
        </motion.button>
      </div>
    </form>
  );
}
