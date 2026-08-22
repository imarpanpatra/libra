/**
 * The mark: four bars climbing left to right.
 *
 * Libra's whole idea is one subject taken up five levels, so the mark is the
 * climb rather than a book or a scale. It is drawn rather than imported so it
 * inherits the accent token and follows dark mode without a second asset.
 */

const BARS = [
  { x: 1.5, height: 6, opacity: 0.32 },
  { x: 6, height: 10, opacity: 0.52 },
  { x: 10.5, height: 14, opacity: 0.76 },
  { x: 15, height: 18, opacity: 1 },
];

export function Mark({ className = 'h-[18px] w-[18px]' }: { className?: string }): JSX.Element {
  return (
    <svg className={className} viewBox="0 0 20 20" fill="none" aria-hidden="true">
      {BARS.map((bar) => (
        <rect
          key={bar.x}
          x={bar.x}
          y={19 - bar.height}
          width={3.5}
          height={bar.height}
          rx={1.75}
          fill="var(--accent)"
          opacity={bar.opacity}
        />
      ))}
    </svg>
  );
}

export function Wordmark(): JSX.Element {
  return (
    <span className="flex items-center gap-2">
      <Mark />
      <span className="text-[19px] font-semibold tracking-[-0.03em]">Libra</span>
    </span>
  );
}
