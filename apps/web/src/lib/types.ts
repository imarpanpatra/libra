/**
 * Shapes the API returns.
 *
 * Declared here rather than imported from `@libra/core` so the client stays a
 * consumer of the HTTP contract rather than of the server's internals — the
 * two are allowed to drift, and the compiler should say so when they do.
 */

export type Rung = 'school' | 'undergraduate' | 'university' | 'survey' | 'seminal';

export interface Licence {
  kind: 'spdx' | 'public-domain' | 'unknown';
  spdx: string | null;
  raw: string;
  label: string;
  redistributable: boolean;
  commercialUse: boolean;
  itemLevel: boolean;
}

export interface Provenance {
  collectorId: string;
  snapshotId: string | null;
  sourceUrl: string;
  collectedAt: string;
  templateVersion: 'production' | 'dev';
}

export interface Resource {
  id: string;
  sourceId: string;
  rung: Rung;
  title: string;
  url: string;
  format: string;
  summary: string;
  authors: string[];
  year: number | null;
  estimatedMinutes: number | null;
  licence: Licence;
  provenance: Provenance;
}

export interface LadderRung {
  rung: Rung;
  label: string;
  blurb: string;
  resources: Resource[];
  empty: boolean;
}

export interface Ladder {
  topic: string;
  rungs: LadderRung[];
  coverage: number;
  contributingSources: string[];
  /** Whether any collector has ever been run for this topic. */
  collected: boolean;
  /** Topics that have been collected, offered when this one has not. */
  availableTopics: string[];
}

export interface Finding {
  code: string;
  severity: 'error' | 'warn';
  field: string | null;
  message: string;
  evidence: {
    observed: string;
    expected: string;
    samples: string[];
    affectedRows: number;
    totalRows: number;
  };
}

export interface RunSummary {
  runId: string;
  sourceId: string;
  collectorId: string;
  topic: string;
  collectedAt: string;
  rowCount: number;
  templateVersion: 'production' | 'dev';
  verdict: 'pass' | 'fail' | 'unchecked';
  findings: Finding[];
  stats: {
    totalRows: number;
    fillRates: Record<string, number>;
    uniformity: Record<string, number>;
  } | null;
  healPrompt: string | null;
}

export interface SourceHealth {
  sourceId: string;
  name: string;
  operator: string;
  homepage: string;
  collectorId: string | null;
  rungs: string[];
  /** Rows contributed across every run, not just the most recent one. */
  totalRows: number;
  runCount: number;
  lastRun: {
    runId: string;
    collectedAt: string;
    rowCount: number;
    verdict: 'pass' | 'fail' | 'unchecked';
    findingCount: number;
    templateVersion: 'production' | 'dev';
  } | null;
}

export interface Reliability {
  sources: SourceHealth[];
  runs: RunSummary[];
}

export interface SourceEligibility {
  public: boolean;
  government: boolean;
  requires_login: boolean;
  paywalled: boolean;
  personal_data: boolean;
  robots_reviewed: boolean;
  justification: string;
}

export interface SourcesResponse {
  rungs: Array<{ id: Rung; label: string; blurb: string }>;
  sources: Array<{
    id: string;
    name: string;
    homepage: string;
    operator: string;
    rungs: Rung[];
    collectorId: string | null;
    /** True for the source Libra authored to break on purpose. */
    fixture: boolean;
    eligibility: SourceEligibility;
  }>;
  excluded: Array<{ id: string; reason: string }>;
}

/**
 * A heal, recomputed from the evidence it left behind.
 *
 * Every figure in here is produced by the API running the same oracle the CLI
 * runs, against the rows the collector really returned. Nothing is a stored
 * report played back.
 */
export interface ReplayStage {
  verdict: 'pass' | 'fail' | 'unchecked';
  findings: Finding[];
  rowCount: number;
  stats: RunSummary['stats'];
}

export interface FindingVerdict {
  finding: Finding;
  outcome: 'resolved' | 'remaining' | 'inconclusive';
  rationale: string;
}

export interface HealReplay {
  sourceId: string;
  collectorId: string;
  /** How long the real heal took, in seconds. Recorded, not recomputed. */
  durationSeconds: number | null;
  before: ReplayStage;
  prompt: {
    text: string;
    length: number;
    limit: number;
    omitted: Finding[];
  };
  verification: {
    decision: 'promote' | 'reject' | 'inconclusive';
    verdicts: FindingVerdict[];
    regressions: Finding[];
    rowsInspected: number;
    summary: string;
  };
  after: ReplayStage;
}
