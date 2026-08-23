import type { ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useHealReplay } from '../lib/api.ts';
import { DURATION, EASE, riseIn, spring, staggerParent, useMotionSafe } from '../lib/motion.ts';
import type { Finding, FindingVerdict, HealReplay as Replay, ReplayStage } from '../lib/types.ts';

/**
 * The heal loop, on screen, on demand.
 *
 * Four collectors were repaired during the build and the interesting part
 * happened in a terminal: a run failed, a prompt was written from the failure,
 * and the loop refused to promote the fix until it had checked it. None of that
 * was visible in the product, which meant the strongest thing Libra does could
 * only be demonstrated by scrolling a log file.
 *
 * Pressing the button here issues a request that runs the same oracle the CLI
 * runs, over the rows the collector really returned before and after its
 * repair. The findings, the prompt and the verdict are all computed by that
 * request — none of them are read back from a stored report. The one thing not
 * re-executed is the Bright Data round trip, which takes minutes and costs
 * credits, and the footer says so rather than letting the button imply
 * otherwise.
 */

const OUTCOME_TONE: Record<FindingVerdict['outcome'], { fg: string; bg: string; edge: string }> = {
  resolved: { fg: 'var(--ok)', bg: 'var(--ok-wash)', edge: 'var(--ok-edge)' },
  remaining: { fg: 'var(--bad)', bg: 'var(--bad-wash)', edge: 'var(--bad-edge)' },
  inconclusive: { fg: 'var(--warn)', bg: 'var(--warn-wash)', edge: 'var(--warn-edge)' },
};

function StageBadge({ verdict }: { verdict: ReplayStage['verdict'] }): JSX.Element {
  const pass = verdict === 'pass';
  return (
    <span
      className="rounded-full border px-2 py-0.5 text-[10.5px] font-semibold tracking-wide"
      style={{
        background: pass ? 'var(--ok-wash)' : 'var(--bad-wash)',
        borderColor: pass ? 'var(--ok-edge)' : 'var(--bad-edge)',
        color: pass ? 'var(--ok)' : 'var(--bad)',
      }}
    >
      {verdict}
    </span>
  );
}

function Step({
  index,
  title,
  aside,
  children,
}: {
  index: number;
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}): JSX.Element {
  const { safe } = useMotionSafe();
  return (
    <motion.li variants={safe(riseIn)} className="relative pl-9">
      <span
        aria-hidden="true"
        className="absolute top-0 left-0 flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-semibold"
        style={{ background: 'var(--accent-wash)', color: 'var(--accent-ink)' }}
      >
        {index}
      </span>
      <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        <h4 className="text-[13.5px] font-semibold">{title}</h4>
        {aside}
      </div>
      {children}
    </motion.li>
  );
}

function FindingLine({ finding }: { finding: Finding }): JSX.Element {
  return (
    <li
      className="rounded-lg border-l-2 py-2 pr-3 pl-3 text-[12px]"
      style={{ borderColor: 'var(--bad)', background: 'var(--bad-wash)' }}
    >
      <p className="font-mono text-[11px] font-medium opacity-80">
        {finding.code}
        {finding.field !== null && <span> &middot; {finding.field}</span>}
      </p>
      <p className="mt-1 leading-relaxed" style={{ color: 'var(--ink-soft)' }}>
        {finding.evidence.observed}, expected {finding.evidence.expected}
      </p>
      {finding.evidence.samples.length > 0 && (
        <p
          className="mt-1 truncate font-mono text-[11px]"
          style={{ color: 'var(--ink-faint)' }}
          title={finding.evidence.samples[0]}
        >
          sample: {finding.evidence.samples[0]}
        </p>
      )}
    </li>
  );
}

function Verdicts({ verification }: { verification: Replay['verification'] }): JSX.Element {
  return (
    <>
      <ul className="grid gap-1.5">
        {verification.verdicts.map((verdict, index) => {
          const tone = OUTCOME_TONE[verdict.outcome];
          return (
            <li
              key={`${verdict.finding.code}-${index}`}
              className="flex flex-wrap items-baseline gap-x-2 gap-y-1 rounded-lg border px-2.5 py-2 text-[12px]"
              style={{ background: tone.bg, borderColor: tone.edge }}
            >
              <span className="text-[10.5px] font-semibold tracking-wide" style={{ color: tone.fg }}>
                {verdict.outcome}
              </span>
              <span className="font-mono text-[11px]">{verdict.finding.code}</span>
              <span className="basis-full text-[11.5px]" style={{ color: 'var(--ink-soft)' }}>
                {verdict.rationale}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-[12px] leading-relaxed" style={{ color: 'var(--ink-soft)' }}>
        {verification.summary}
      </p>
    </>
  );
}

function Result({ replay, elapsedMs }: { replay: Replay; elapsedMs: number | null }): JSX.Element {
  const { safe } = useMotionSafe();
  const minutes = replay.durationSeconds === null ? null : (replay.durationSeconds / 60).toFixed(1);

  return (
    <motion.ol
      // Self-driving: the stages sit under plain wrappers, and variants only
      // propagate through motion components.
      initial="hidden"
      animate="visible"
      variants={safe(staggerParent(0.18, 0.1))}
      className="mt-5 grid gap-6"
    >
      <Step
        index={1}
        title="The run that failed"
        aside={
          <>
            <StageBadge verdict={replay.before.verdict} />
            <span className="text-[11.5px] tabular-nums" style={{ color: 'var(--ink-faint)' }}>
              {replay.before.rowCount} rows
            </span>
          </>
        }
      >
        <ul className="grid gap-2">
          {replay.before.findings.map((finding, index) => (
            <FindingLine key={`${finding.code}-${index}`} finding={finding} />
          ))}
        </ul>
      </Step>

      <Step
        index={2}
        title="The prompt it wrote from those findings"
        aside={
          <span className="text-[11.5px] tabular-nums" style={{ color: 'var(--ink-faint)' }}>
            {replay.prompt.length} of {replay.prompt.limit} characters
          </span>
        }
      >
        <p
          className="rounded-xl p-3.5 font-mono text-[11.5px] leading-relaxed"
          style={{
            background: 'var(--surface-sunk)',
            border: '1px solid var(--line)',
            color: 'var(--ink-soft)',
          }}
        >
          {replay.prompt.text}
        </p>
        {replay.prompt.omitted.length > 0 && (
          <p className="mt-1.5 text-[11px]" style={{ color: 'var(--warn)' }}>
            {replay.prompt.omitted.length} finding(s) did not fit the budget and were left out.
          </p>
        )}
      </Step>

      <Step
        index={3}
        title="The check before promoting"
        aside={
          <span className="text-[11.5px] tabular-nums" style={{ color: 'var(--ink-faint)' }}>
            {replay.verification.rowsInspected} preview row
            {replay.verification.rowsInspected === 1 ? '' : 's'}
          </span>
        }
      >
        <Verdicts verification={replay.verification} />
      </Step>

      <Step
        index={4}
        title={AFTER_TITLE[replay.verification.decision]}
        aside={
          <>
            <StageBadge verdict={replay.after.verdict} />
            <span className="text-[11.5px] tabular-nums" style={{ color: 'var(--ink-faint)' }}>
              {replay.after.rowCount} rows &middot; {replay.after.findings.length} findings
            </span>
          </>
        }
      >
        <p className="text-[12.5px] leading-relaxed" style={{ color: 'var(--ink-soft)' }}>
          {AFTER_BODY[replay.verification.decision]}
        </p>
      </Step>

      <motion.li
        variants={safe(riseIn)}
        className="rounded-xl px-3.5 py-3 text-[11.5px] leading-relaxed"
        style={{ background: 'var(--surface-sunk)', color: 'var(--ink-faint)' }}
      >
        Recomputed just now{elapsedMs === null ? '' : ` in ${elapsedMs}ms`} by the same oracle the
        CLI runs, over the rows this collector really returned. The Bright Data round trip is not
        repeated &mdash; the real heal took {minutes ?? 'several'} minutes and cost credits.
      </motion.li>
    </motion.ol>
  );
}

/**
 * What the last step is called, and it is not always "promoted".
 *
 * The word was hardcoded while every heal on disk had been promoted, and then
 * the Openshelf repair came back `inconclusive` — a panel reading "could not be
 * verified" at step three and "the promoted template" at step four, in the one
 * product whose claim is that it refuses to promote a fix it has not seen work.
 *
 * The inconclusive case is the more interesting one to state plainly. The gate
 * withheld a verdict because two preview rows cannot demonstrate that a fill
 * rate recovered; the template was approved in Scraper Studio anyway, and the
 * full run afterwards is what actually settles it.
 */
const AFTER_TITLE = {
  promote: 'The promoted template, re-checked',
  inconclusive: 'The approved template, re-checked',
  reject: 'Production, still as it was',
} as const;

const AFTER_BODY = {
  promote: 'The same contract, over the rows the promoted template returned.',
  inconclusive:
    'Libra withheld its verdict on a preview that small, so the full run is what settles it — the same contract, over every row the approved template returned.',
  // A rejected template is never promoted, so it never runs again and there are
  // no rows of its own to show. What can honestly be displayed is production,
  // unchanged and still failing — which is the point: the refusal cost nothing
  // except the repair, and the original defect is still there to be fixed.
  reject:
    'The rejected template was never promoted, so it produced nothing further. This is production afterwards: the same contract, the same rows, still failing. Refusing a bad repair does not fix the break — it stops a worse one replacing it.',
} as const;

export function HealReplayPanel({
  sourceId,
  sourceName,
}: {
  sourceId: string;
  sourceName: string;
}): JSX.Element {
  const { state, elapsedMs, run } = useHealReplay(sourceId);
  const { enabled } = useMotionSafe();

  return (
    <article
      className="rounded-2xl p-5"
      style={{
        background: 'var(--surface)',
        border: '1px solid var(--line)',
        boxShadow: 'var(--shadow-sm)',
      }}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h3 className="text-[14.5px] font-semibold tracking-[-0.01em]">{sourceName}</h3>
        <span className="font-mono text-[11px]" style={{ color: 'var(--ink-faint)' }}>
          {sourceId}
        </span>
        <motion.button
          type="button"
          onClick={run}
          disabled={state?.status === 'loading'}
          whileHover={enabled ? { y: -1 } : undefined}
          whileTap={enabled ? { scale: 0.97 } : undefined}
          transition={spring}
          className="ml-auto rounded-full px-4 py-2 text-[12.5px] font-semibold"
          style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}
        >
          {state === null
            ? 'Re-run the check'
            : state.status === 'loading'
              ? 'Running…'
              : 'Run it again'}
        </motion.button>
      </div>

      <AnimatePresence mode="wait">
        {state?.status === 'error' && (
          <motion.p
            key="error"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: DURATION.quick, ease: EASE }}
            className="mt-4 rounded-xl border p-3 text-[12.5px]"
            style={{
              borderColor: 'var(--bad-edge)',
              background: 'var(--bad-wash)',
              color: 'var(--bad)',
            }}
          >
            {state.message}
          </motion.p>
        )}
        {state?.status === 'ready' && (
          // Keyed on the elapsed time so pressing the button again visibly
          // replays the sequence instead of leaving the finished state sitting
          // there unchanged.
          <motion.div
            key={`ready-${elapsedMs}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: DURATION.quick, ease: EASE }}
          >
            <Result replay={state.data} elapsedMs={elapsedMs} />
          </motion.div>
        )}
      </AnimatePresence>
    </article>
  );
}
