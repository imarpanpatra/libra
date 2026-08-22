import { motion } from 'motion/react';
import { HealReplayPanel } from './HealReplay.tsx';
import { PageHeader, SectionLabel } from './PageHeader.tsx';
import { DURATION, EASE, riseIn, staggerParent, useMotionSafe } from '../lib/motion.ts';
import type { Finding, Reliability, RunSummary } from '../lib/types.ts';

/**
 * The reliability console.
 *
 * Libra shows its own plumbing on purpose. Every resource on the ladder is a
 * claim about somebody else's website, and the honest thing to do with a claim
 * is to publish the evidence behind it — including the runs that failed.
 */

/**
 * The three collectors that were healed.
 *
 * Named here rather than derived, because the API only offers a replay where a
 * complete before/prompt/preview/after trail exists on disk, and asking for one
 * that does not is a 404 the console should never provoke.
 */
const HEALED = new Set(['arxiv', 'mit-ocw', 'openstax']);

function Verdict({ verdict }: { verdict: 'pass' | 'fail' | 'unchecked' }): JSX.Element {
  const tone =
    verdict === 'pass'
      ? { bg: 'var(--ok-wash)', edge: 'var(--ok-edge)', fg: 'var(--ok)', label: 'healthy' }
      : verdict === 'fail'
        ? { bg: 'var(--bad-wash)', edge: 'var(--bad-edge)', fg: 'var(--bad)', label: 'failing' }
        : {
            bg: 'var(--warn-wash)',
            edge: 'var(--warn-edge)',
            fg: 'var(--warn)',
            label: 'unchecked',
          };

  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold"
      style={{ background: tone.bg, borderColor: tone.edge, color: tone.fg }}
    >
      <span
        aria-hidden="true"
        className="h-1.5 w-1.5 rounded-full"
        style={{ background: tone.fg }}
      />
      {tone.label}
    </span>
  );
}

/**
 * A field's fill rate and uniformity, side by side.
 *
 * Both bars matter and they fail in opposite directions: an empty bar on the
 * left means the field went missing, a full bar on the right means every row
 * carries the same value — which looks perfectly healthy on any dashboard that
 * only counts nulls.
 */
function FieldBars({ run }: { run: RunSummary }): JSX.Element | null {
  if (run.stats === null) return null;
  const fields = Object.keys(run.stats.fillRates);
  if (fields.length === 0) return null;

  return (
    <div
      className="mt-4 grid gap-2 rounded-xl p-3.5"
      style={{ background: 'var(--surface-sunk)', border: '1px solid var(--line)' }}
    >
      <div
        className="grid grid-cols-[6.5rem_1fr_1fr] gap-3 text-[10px] font-medium tracking-[0.1em] uppercase"
        style={{ color: 'var(--ink-faint)' }}
      >
        <span />
        <span>filled</span>
        <span>most common value</span>
      </div>
      {fields.map((field) => {
        const fill = run.stats?.fillRates[field] ?? 0;
        const uniform = run.stats?.uniformity[field] ?? 0;
        const suspicious = uniform > 0.9;
        return (
          <div key={field} className="grid grid-cols-[6.5rem_1fr_1fr] items-center gap-3 text-[11px]">
            <span className="truncate font-mono" style={{ color: 'var(--ink-soft)' }}>
              {field}
            </span>
            <span className="flex items-center gap-2">
              <span
                className="h-1.5 flex-1 overflow-hidden rounded-full"
                style={{ background: 'var(--line)' }}
              >
                <motion.span
                  className="block h-full rounded-full"
                  style={{ background: fill < 0.6 ? 'var(--bad)' : 'var(--ok)' }}
                  initial={{ width: 0 }}
                  whileInView={{ width: `${Math.round(fill * 100)}%` }}
                  viewport={{ once: true, margin: '-40px' }}
                  transition={{ duration: DURATION.slow, ease: EASE }}
                />
              </span>
              <span className="w-8 text-right tabular-nums" style={{ color: 'var(--ink-faint)' }}>
                {Math.round(fill * 100)}%
              </span>
            </span>
            <span className="flex items-center gap-2">
              <span
                className="h-1.5 flex-1 overflow-hidden rounded-full"
                style={{ background: 'var(--line)' }}
              >
                <motion.span
                  className="block h-full rounded-full"
                  style={{ background: suspicious ? 'var(--bad)' : 'var(--ink-faint)' }}
                  initial={{ width: 0 }}
                  whileInView={{ width: `${Math.round(uniform * 100)}%` }}
                  viewport={{ once: true, margin: '-40px' }}
                  // A beat behind the fill bar beside it, so the eye reads
                  // "filled" first and "…and all the same value" second. That
                  // order is the finding.
                  transition={{ duration: DURATION.slow, ease: EASE, delay: 0.12 }}
                />
              </span>
              <span
                className="w-8 text-right tabular-nums"
                style={{ color: suspicious ? 'var(--bad)' : 'var(--ink-faint)' }}
              >
                {Math.round(uniform * 100)}%
              </span>
            </span>
          </div>
        );
      })}
    </div>
  );
}

function FindingRow({ finding }: { finding: Finding }): JSX.Element {
  const isError = finding.severity === 'error';
  return (
    <li
      className="rounded-lg border-l-2 py-2.5 pr-3 pl-3 text-[12px]"
      style={{
        borderColor: isError ? 'var(--bad)' : 'var(--warn)',
        background: isError ? 'var(--bad-wash)' : 'var(--warn-wash)',
      }}
    >
      <p className="font-mono text-[11px] font-medium opacity-75">
        {finding.code}
        {finding.field !== null && <span> &middot; {finding.field}</span>}
      </p>
      <p className="mt-1 leading-relaxed" style={{ color: 'var(--ink-soft)' }}>
        {finding.message}
      </p>
      {finding.evidence.samples.length > 0 && (
        <ul className="mt-1.5 space-y-0.5">
          {finding.evidence.samples.map((sample) => (
            <li
              key={sample}
              className="truncate font-mono text-[11px]"
              style={{ color: 'var(--ink-faint)' }}
            >
              {sample}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

export function ReliabilityConsole({ data }: { data: Reliability }): JSX.Element {
  const { safe } = useMotionSafe();
  const withCollectors = data.sources.filter((source) => source.collectorId !== null);
  const findingCount = data.runs.reduce((total, run) => total + run.findings.length, 0);
  /** Sources whose heal trail is complete enough to replay. */
  const healed = data.sources.filter((source) => HEALED.has(source.sourceId));

  return (
    <section>
      <PageHeader eyebrow="Behind the ladder" title="What the collectors actually did">
        Every rung on the ladder came from a scraper pointed at somebody else&rsquo;s website. Those
        break. This page shows which ones are working, what the checks found, and what was done
        about it &mdash; including the runs that are still failing.
      </PageHeader>

      {/* Above the collector table on purpose: every source below reads
          healthy, and these are the repairs that made them so. Without this
          the console shows a green board and hides the work. */}
      {healed.length > 0 && (
        <>
          <SectionLabel>Self-healing, re-run on demand</SectionLabel>
          <p
            className="mb-4 max-w-2xl text-[13px] leading-relaxed"
            style={{ color: 'var(--ink-soft)' }}
          >
            Three collectors broke against the real sites and were repaired. Press a button and the
            same oracle the CLI uses re-checks the rows each one returned, before and after &mdash;
            findings, repair prompt and promotion decision all computed on the spot, not played back
            from a stored report.
          </p>
          <div className="mb-14 grid gap-4">
            {healed.map((source) => (
              <HealReplayPanel
                key={source.sourceId}
                sourceId={source.sourceId}
                sourceName={source.name}
              />
            ))}
          </div>
        </>
      )}

      <SectionLabel>Collectors</SectionLabel>
      <div
        className="mb-3 overflow-hidden rounded-2xl"
        style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[38rem] border-collapse text-[13px]">
            <thead>
              <tr
                className="text-left text-[10px] font-medium tracking-[0.1em] uppercase"
                style={{ background: 'var(--surface-sunk)', color: 'var(--ink-faint)' }}
              >
                <th className="px-5 py-2.5 font-medium">Source</th>
                <th className="px-5 py-2.5 font-medium">Collector ID</th>
                <th className="px-5 py-2.5 font-medium">Rows</th>
                <th className="px-5 py-2.5 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {data.sources.map((source, index) => (
                <tr
                  key={source.sourceId}
                  style={{ borderTop: index === 0 ? undefined : '1px solid var(--line)' }}
                >
                  <td className="px-5 py-3">
                    <span className="font-medium">{source.name}</span>
                    <span className="block text-[11px]" style={{ color: 'var(--ink-faint)' }}>
                      {source.operator}
                    </span>
                  </td>
                  <td className="px-5 py-3 font-mono text-[11px]">
                    {source.collectorId ?? (
                      <span style={{ color: 'var(--ink-faint)' }}>not built yet</span>
                    )}
                  </td>
                  <td className="px-5 py-3 tabular-nums">{source.lastRun?.rowCount ?? '—'}</td>
                  <td className="px-5 py-3">
                    <Verdict verdict={source.lastRun?.verdict ?? 'unchecked'} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <p className="mb-14 text-[11.5px] leading-relaxed" style={{ color: 'var(--ink-faint)' }}>
        {withCollectors.length} of {data.sources.length} sources have a live collector, across{' '}
        {data.runs.length} recorded runs and {findingCount} findings. Searching this site never runs
        a collector, so no visitor can spend credits.
      </p>

      <SectionLabel>Runs</SectionLabel>
      <motion.div
        className="grid gap-4"
        initial="hidden"
        animate="visible"
        variants={safe(staggerParent(0.08))}
      >
        {data.runs.map((run) => (
          <motion.article
            key={run.runId}
            variants={safe(riseIn)}
            className="rounded-2xl p-5"
            style={{
              background: 'var(--surface)',
              border: '1px solid var(--line)',
              boxShadow: 'var(--shadow-sm)',
            }}
          >
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <h3 className="text-[14.5px] font-semibold tracking-[-0.01em]">{run.sourceId}</h3>
              <Verdict verdict={run.verdict} />
              <span className="font-mono text-[11px]" style={{ color: 'var(--ink-faint)' }}>
                {run.collectorId}
              </span>
              <span
                className="ml-auto text-[11px] tabular-nums"
                style={{ color: 'var(--ink-faint)' }}
              >
                {run.rowCount} rows &middot; {new Date(run.collectedAt).toLocaleString()}
              </span>
            </div>

            <FieldBars run={run} />

            {run.findings.length > 0 && (
              <ul className="mt-3 grid gap-2">
                {run.findings.map((finding, index) => (
                  <FindingRow key={`${finding.code}-${finding.field}-${index}`} finding={finding} />
                ))}
              </ul>
            )}

            {run.healPrompt !== null && (
              <details className="mt-3">
                <summary
                  className="text-[12px] font-medium"
                  style={{ color: 'var(--accent-ink)' }}
                >
                  The heal prompt these findings generated
                </summary>
                <p
                  className="mt-2 rounded-xl p-3.5 font-mono text-[11px] leading-relaxed"
                  style={{
                    background: 'var(--surface-sunk)',
                    border: '1px solid var(--line)',
                    color: 'var(--ink-soft)',
                  }}
                >
                  {run.healPrompt}
                </p>
                <p className="mt-1.5 text-[11px]" style={{ color: 'var(--ink-faint)' }}>
                  {run.healPrompt.length} of 1000 characters. Written from the findings above, not
                  by hand.
                </p>
              </details>
            )}
          </motion.article>
        ))}
      </motion.div>
    </section>
  );
}
