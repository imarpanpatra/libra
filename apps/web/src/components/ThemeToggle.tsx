import { useCallback, useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { DURATION, EASE, useMotionSafe } from '../lib/motion.ts';

/**
 * Light and dark, switched by hand.
 *
 * The dark palette already existed and followed `prefers-color-scheme`, which
 * meant nobody on a light-mode machine ever saw it. This makes it reachable.
 *
 * The theme is applied before first paint by a script in `index.html`, so this
 * component does not choose the initial value — it reads what that script
 * already decided. Deciding again here would race it and flash.
 */

const STORAGE_KEY = 'libra-theme';

type Theme = 'light' | 'dark';

function current(): Theme {
  return document.documentElement.dataset['theme'] === 'dark' ? 'dark' : 'light';
}

export function ThemeToggle(): JSX.Element {
  const { safe } = useMotionSafe();
  const [theme, setTheme] = useState<Theme>(current);

  // The inline script runs before React mounts, so on the very first render
  // this component's state was initialised from the DOM it wrote. Re-sync once
  // in case a bfcache restore or a second tab changed it underneath us.
  useEffect(() => {
    setTheme(current());
  }, []);

  const toggle = useCallback(() => {
    const next: Theme = current() === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset['theme'] = next;
    setTheme(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Private mode. The choice still applies to this page; it just will not
      // outlive it, which is a better outcome than refusing to switch at all.
    }
  }, []);

  const dark = theme === 'dark';

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
      aria-pressed={dark}
      title={dark ? 'Light theme' : 'Dark theme'}
      className="grid size-8 shrink-0 place-items-center rounded-full"
      style={{ border: '1px solid var(--line)', color: 'var(--ink-soft)' }}
    >
      <motion.svg
        viewBox="0 0 20 20"
        className="size-4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        aria-hidden="true"
        // Rotating rather than swapping icons: the two glyphs share a centre,
        // so a turn reads as the same control changing state instead of two
        // different buttons trading places.
        variants={safe({
          hidden: { rotate: -90, opacity: 0 },
          visible: { rotate: 0, opacity: 1 },
        })}
        initial="hidden"
        animate="visible"
        key={theme}
        transition={{ duration: DURATION.base, ease: EASE }}
      >
        {dark ? (
          // Crescent: currently dark, click for light.
          <path d="M16 11.5A6.5 6.5 0 0 1 8.5 4a6.5 6.5 0 1 0 7.5 7.5Z" />
        ) : (
          <>
            <circle cx="10" cy="10" r="3.4" />
            <path d="M10 2v1.6M10 16.4V18M18 10h-1.6M3.6 10H2M15.7 4.3l-1.1 1.1M5.4 14.6l-1.1 1.1M15.7 15.7l-1.1-1.1M5.4 5.4 4.3 4.3" />
          </>
        )}
      </motion.svg>
    </button>
  );
}
