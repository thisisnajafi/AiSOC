'use client';

/**
 * Investigation Ledger.
 *
 * The auditor-grade view of an agent's reasoning. Every prompt the agent
 * sent to the LLM, every tool it called, every piece of evidence it cited,
 * and every decision it made is rendered as a step in a vertical timeline.
 * Clicking any step opens a side panel that reconstructs *why* the agent
 * made that move: the literal prompt, the literal response, the evidence,
 * the input/output hashes for replay, and the immediately preceding +
 * following decisions.
 *
 * Data source: persistent ledger at `GET /v1/investigations/...` (see
 * `services/api/app/api/v1/endpoints/investigations.py`). Built for
 * compliance review, post-incident analysis, and "show your work" demos.
 *
 * Features:
 *   - Run picker (a case can have multiple investigation runs over time)
 *   - Live tail while a run is active (auto-refresh on `since=` cursor)
 *   - Filter chips by event kind / agent
 *   - Click a step → "explain" panel with prompt/response artifacts
 *   - Copy hashes (input/output) for cryptographic replay verification
 *   - Export full ledger as signed JSON for auditor handoff
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import useSWR from 'swr';
import { clsx } from 'clsx';
import { format, formatDistanceToNow } from 'date-fns';
import toast from 'react-hot-toast';
import {
  ledgerApi,
  type LedgerArtifactDetail,
  type LedgerEvent,
  type LedgerExplain,
  type LedgerModelCost,
  type LedgerRunDetail,
  type LedgerRunSummary,
} from '@/lib/api';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import { ReplayControls } from '@/components/cases/replay/ReplayControls';
import { useReplayController } from '@/components/cases/replay/useReplayController';
import { useLocale } from '@/components/i18n/LocaleProvider';

// ─── Style maps ───────────────────────────────────────────────────────────────

/** Map ledger `kind` enum → chip colours that stay readable in light and dark. */
const KIND_TONE: Record<string, string> = {
  recon: 'bg-blue-500/15 text-blue-800 ring-blue-600/25 [[data-theme=dark]_&]:text-blue-200',
  forensic: 'bg-purple-500/15 text-purple-800 ring-purple-600/25 [[data-theme=dark]_&]:text-purple-200',
  responder: 'bg-amber-500/15 text-amber-900 ring-amber-600/25 [[data-theme=dark]_&]:text-amber-200',
  reporter: 'bg-indigo-500/15 text-indigo-800 ring-indigo-600/25 [[data-theme=dark]_&]:text-indigo-200',
  report: 'bg-indigo-500/15 text-indigo-800 ring-indigo-600/25 [[data-theme=dark]_&]:text-indigo-200',
  llm_prompt: 'bg-emerald-500/15 text-emerald-800 ring-emerald-600/25 [[data-theme=dark]_&]:text-emerald-200',
  llm_response: 'bg-teal-500/15 text-teal-800 ring-teal-600/25 [[data-theme=dark]_&]:text-teal-200',
  tool_call: 'bg-cyan-500/15 text-cyan-800 ring-cyan-600/25 [[data-theme=dark]_&]:text-cyan-200',
  evidence_cited: 'bg-fuchsia-500/15 text-fuchsia-800 ring-fuchsia-600/25 [[data-theme=dark]_&]:text-fuchsia-200',
  decision_reason: 'bg-amber-500/15 text-amber-900 ring-amber-600/25 [[data-theme=dark]_&]:text-amber-200',
  error: 'bg-red-500/15 text-red-800 ring-red-600/25 [[data-theme=dark]_&]:text-red-200',
  completed: 'bg-emerald-500/15 text-emerald-800 ring-emerald-600/25 [[data-theme=dark]_&]:text-emerald-200',
};

function localizedKindLabel(
  kind: string,
  t: (key: string, values?: Record<string, string | number>) => string,
): string {
  const normalized = kind.toLowerCase();
  const path = `ledger.kind.${normalized}`;
  const label = t(`ledger.kind.${normalized}`);
  return label === path ? kind.replace(/_/g, ' ') : label;
}

function chipClass(kind: string): string {
  return (
    KIND_TONE[kind.toLowerCase()] ??
    'bg-surface-hover text-fg-secondary ring-surface-border'
  );
}

// ─── Component ────────────────────────────────────────────────────────────────

interface InvestigationLedgerProps {
  /** Case the ledger belongs to (used to scope `listRuns`). */
  caseId: string;
  /** Run currently in focus, or null to default to the most recent run. */
  activeRunId: string | null;
  /** Caller-controlled selection — lets the parent persist run choice. */
  onSelectRun?: (runId: string) => void;
}

export function InvestigationLedger({
  caseId,
  activeRunId,
  onSelectRun,
}: InvestigationLedgerProps) {
  const { t } = useLocale();

  // ─── Run list ─────────────────────────────────────────────────────────────
  const {
    data: runs,
    error: runsError,
    isLoading: runsLoading,
    mutate: refreshRuns,
  } = useSWR<LedgerRunSummary[]>(
    ['ledger.runs', caseId],
    () => ledgerApi.listRuns({ caseId, limit: 25 }),
    { revalidateOnFocus: false, shouldRetryOnError: false },
  );

  // The "active" run is whichever the parent passed in OR the most recent.
  const resolvedRunId = useMemo<string | null>(() => {
    if (activeRunId) return activeRunId;
    if (runs && runs.length > 0) return runs[0].id;
    return null;
  }, [activeRunId, runs]);

  const activeRun = useMemo(() => {
    if (!resolvedRunId || !runs) return undefined;
    return runs.find((r) => r.id === resolvedRunId);
  }, [resolvedRunId, runs]);

  // ─── Events for the active run ────────────────────────────────────────────
  // Auto-refresh while running. Stop polling once completed/failed.
  const isLive = activeRun?.status === 'running';
  const {
    data: events,
    error: eventsError,
    isLoading: eventsLoading,
    mutate: refreshEvents,
  } = useSWR<LedgerEvent[]>(
    resolvedRunId ? ['ledger.events', resolvedRunId] : null,
    () => ledgerApi.replay(resolvedRunId as string),
    {
      revalidateOnFocus: false,
      shouldRetryOnError: false,
      refreshInterval: isLive ? 2000 : 0,
    },
  );

  // Refresh the run list while a run is live so totals (tokens, cost, status)
  // stay current as new events stream in.
  useEffect(() => {
    if (!isLive) return;
    const id = setInterval(() => void refreshRuns(), 4000);
    return () => clearInterval(id);
  }, [isLive, refreshRuns]);

  // ─── Run detail (includes per-model cost breakdown) ──────────────────────
  // Pulled separately from the run-list summary because `model_costs` is only
  // populated once the agents service has flushed its `CostTracker` to the
  // `aisoc_run_costs` table, which can lag the run-summary row by a heartbeat.
  // Refresh while live so the breakdown materializes as soon as it's there.
  const { data: runDetail } = useSWR<LedgerRunDetail>(
    resolvedRunId ? ['ledger.run', resolvedRunId] : null,
    () => ledgerApi.getRun(resolvedRunId as string),
    {
      revalidateOnFocus: false,
      shouldRetryOnError: false,
      refreshInterval: isLive ? 4000 : 0,
    },
  );

  // ─── Filtering ────────────────────────────────────────────────────────────
  const [kindFilter, setKindFilter] = useState<string | null>(null);
  const [agentFilter, setAgentFilter] = useState<string | null>(null);

  const distinctKinds = useMemo(
    () => Array.from(new Set((events ?? []).map((e) => e.kind))).sort(),
    [events],
  );
  const distinctAgents = useMemo(
    () => Array.from(new Set((events ?? []).map((e) => e.agent).filter(Boolean))).sort(),
    [events],
  );

  const filteredEvents = useMemo(() => {
    const list = events ?? [];
    return list.filter((e) => {
      if (kindFilter && e.kind !== kindFilter) return false;
      if (agentFilter && e.agent !== agentFilter) return false;
      return true;
    });
  }, [events, kindFilter, agentFilter]);

  // ─── Selected step ────────────────────────────────────────────────────────
  const [selectedSeq, setSelectedSeq] = useState<number | null>(null);

  // Auto-select the latest event when the timeline first loads.
  useEffect(() => {
    if (selectedSeq == null && events && events.length > 0) {
      setSelectedSeq(events[events.length - 1].seq);
    }
  }, [events, selectedSeq]);

  // Reset selection when switching runs.
  useEffect(() => {
    setSelectedSeq(null);
  }, [resolvedRunId]);

  // ─── Replay controller ────────────────────────────────────────────────────
  // Drives `selectedSeq` through `filteredEvents` like a media player so an
  // auditor can step (or auto-play) through the agent's decisions instead of
  // staring at a wall of rows. We pass `filteredEvents` (not the full list) so
  // the kind/agent filter scopes the replay too — handy for replaying just the
  // tool calls. While a run is still streaming we disable replay: tailing the
  // tip + auto-advancing the cursor would fight each other.
  const replay = useReplayController({
    events: filteredEvents,
    selectedSeq,
    setSelectedSeq,
    enabled: !isLive,
  });

  // The current event under the replay cursor — passed to ReplayControls for
  // its trailing label, and used as the "you are here" marker for auto-scroll.
  const currentReplayEvent = useMemo<LedgerEvent | null>(() => {
    if (selectedSeq == null) return null;
    return filteredEvents.find((e) => e.seq === selectedSeq) ?? null;
  }, [filteredEvents, selectedSeq]);

  // Auto-scroll the active row into view while replay is playing. We scope
  // the lookup to the timeline `<ol>` so we never accidentally grab another
  // element with the same `data-seq` (e.g. a future minimap).
  const timelineListRef = useRef<HTMLOListElement | null>(null);
  useEffect(() => {
    if (!replay.isPlaying || selectedSeq == null) return;
    const root = timelineListRef.current;
    if (!root) return;
    const row = root.querySelector<HTMLElement>(`[data-seq="${selectedSeq}"]`);
    // `block: 'nearest'` keeps the row visible without yanking the page when
    // the user has scrolled the rest of the layout.
    row?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [replay.isPlaying, selectedSeq]);

  // ─── Export signed JSON ───────────────────────────────────────────────────
  const exportLedger = async () => {
    if (!resolvedRunId || !activeRun) return;
    try {
      const [detail, full, artifacts] = await Promise.all([
        ledgerApi.getRun(resolvedRunId),
        ledgerApi.replay(resolvedRunId, 50000),
        ledgerApi.listArtifacts(resolvedRunId),
      ]);
      const bundle = {
        // Format version — bump if the structure changes.
        ledger_version: 1,
        exported_at: new Date().toISOString(),
        // Tenant-side claim of identity. The agents service writes immutable
        // input_hash / output_hash on every event so the bundle is verifiable.
        run: detail,
        events: full,
        artifacts,
      };
      const blob = new Blob([JSON.stringify(bundle, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `aisoc-ledger-${detail.case_id}-${detail.id}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast.success(t('ledger.exportedToast'));
    } catch (err) {
      toast.error(
        err instanceof Error
          ? t('ledger.exportFailed', { message: err.message })
          : t('ledger.exportFailedGeneric'),
      );
    }
  };

  // ─── Empty / error states ─────────────────────────────────────────────────
  if (runsLoading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-12 w-full rounded-lg" />
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
          <Skeleton className="h-96 w-full rounded-lg lg:col-span-5" />
          <Skeleton className="h-96 w-full rounded-lg lg:col-span-7" />
        </div>
      </div>
    );
  }

  if (runsError || !runs) {
    return (
      <EmptyState
        title={t('ledger.unavailableTitle')}
        description={t('ledger.unavailableHint')}
      />
    );
  }

  if (runs.length === 0) {
    return (
      <EmptyState
        title={t('ledger.noRunsTitle')}
        description={t('ledger.noRunsHint')}
      />
    );
  }

  return (
    <div className="space-y-4">
      {/* Toolbar: run picker + filters + export */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-800/80 bg-slate-900/40 px-3 py-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">
          {t('ledger.runLabel')}
        </span>
        <select
          value={resolvedRunId ?? ''}
          onChange={(e) => onSelectRun?.(e.target.value)}
          className="rounded-md border border-slate-700/70 bg-slate-900/60 px-2 py-1.5 text-xs text-slate-200 focus:border-emerald-500/40 focus:outline-none"
        >
          {runs.map((r) => (
            <option key={r.id} value={r.id} suppressHydrationWarning>
              {format(new Date(r.started_at), 'MMM d HH:mm')} ·{' '}
              {localizeRunStatus(r.status, t)}
              {r.model_used ? ` · ${r.model_used}` : ''}
            </option>
          ))}
        </select>
        {activeRun && <RunStatusBadge run={activeRun} t={t} />}
        <div className="ms-auto flex items-center gap-2">
          {/* Kind filter */}
          {distinctKinds.length > 0 && (
            <select
              value={kindFilter ?? ''}
              onChange={(e) => setKindFilter(e.target.value || null)}
              className="rounded-md border border-slate-700/70 bg-slate-900/60 px-2 py-1.5 text-xs text-slate-200 focus:border-emerald-500/40 focus:outline-none"
              aria-label={t('ledger.filterKindAria')}
            >
              <option value="">
                {t('ledger.allKinds', { count: events?.length ?? 0 })}
              </option>
              {distinctKinds.map((k) => (
                <option key={k} value={k}>
                  {localizedKindLabel(k, t)}
                </option>
              ))}
            </select>
          )}
          {/* Agent filter */}
          {distinctAgents.length > 0 && (
            <select
              value={agentFilter ?? ''}
              onChange={(e) => setAgentFilter(e.target.value || null)}
              className="rounded-md border border-slate-700/70 bg-slate-900/60 px-2 py-1.5 text-xs text-slate-200 focus:border-emerald-500/40 focus:outline-none"
              aria-label={t('ledger.filterAgentAria')}
            >
              <option value="">{t('ledger.allAgents')}</option>
              {distinctAgents.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          )}
          <button
            onClick={() => void exportLedger()}
            className="rounded-md border border-slate-700/70 bg-slate-800/50 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-600"
            title={t('ledger.exportTitle')}
          >
            {t('ledger.export')}
          </button>
          <button
            onClick={() => void refreshEvents()}
            className="rounded-md border border-slate-700/70 bg-slate-800/50 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-600"
            title={t('ledger.refreshTitle')}
          >
            ↻
          </button>
        </div>
      </div>

      {/* Run summary */}
      {activeRun && (
        <RunSummaryCard run={activeRun} eventCount={events?.length ?? 0} t={t} />
      )}

      {/* Per-model cost breakdown — only renders once at least one row has
          flushed to `aisoc_run_costs`. Pre-cost-telemetry runs (and runs that
          never invoked an LLM) intentionally render nothing. */}
      {runDetail && runDetail.model_costs.length > 0 && (
        <ModelCostsCard costs={runDetail.model_costs} t={t} />
      )}

      {/* Replay controls — only render once we actually have events to step
          through. While a run is still tailing live we render the disabled
          state of the controls (controlled via `enabled: !isLive` above) so
          the layout doesn't jump when the run finishes. */}
      {(events?.length ?? 0) > 0 && (
        <ReplayControls controller={replay} currentEvent={currentReplayEvent} />
      )}

      {/* Two-pane layout: timeline on the left, explain on the right */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <Panel
            title={t('ledger.decisionTimeline')}
            actions={
              <span className="font-mono text-[11px] text-fg-subtle" dir="ltr">
                {t('ledger.timelineFilter', {
                  filtered: filteredEvents.length,
                  total: events?.length ?? 0,
                })}
              </span>
            }
          >
            {eventsLoading && !events ? (
              <div className="space-y-2 p-1">
                {Array.from({ length: 6 }).map((_, i) => (
                  <Skeleton key={i} className="h-12 w-full rounded-md" />
                ))}
              </div>
            ) : eventsError ? (
              <p className="p-4 text-xs text-red-400">
                {t('ledger.eventsLoadFailed', { error: String(eventsError) })}
              </p>
            ) : filteredEvents.length === 0 ? (
              <div className="p-3">
                <EmptyState
                  title={isLive ? t('ledger.waitingTitle') : t('ledger.noEventsTitle')}
                  description={
                    isLive ? t('ledger.waitingHint') : t('ledger.noEventsHint')
                  }
                  className="bg-transparent py-8"
                />
              </div>
            ) : (
              <ol
                ref={timelineListRef}
                className="max-h-[640px] space-y-2 overflow-y-auto p-1"
              >
                {filteredEvents.map((evt) => (
                  <TimelineRow
                    key={evt.id}
                    event={evt}
                    selected={evt.seq === selectedSeq}
                    onClick={() => setSelectedSeq(evt.seq)}
                    t={t}
                  />
                ))}
                {isLive && (
                  <li className="px-3 py-2 text-[11px] text-slate-500">
                    <span className="me-1 inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                    {t('ledger.liveTailing')}
                  </li>
                )}
              </ol>
            )}
          </Panel>
        </div>
        <div className="lg:col-span-7">
          {selectedSeq == null || !resolvedRunId ? (
            <Panel title={t('ledger.whyThisStep')}>
              <EmptyState
                title={t('ledger.selectStepTitle')}
                description={t('ledger.selectStepHint')}
              />
            </Panel>
          ) : (
            <ExplainPanel runId={resolvedRunId} step={selectedSeq} t={t} />
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Run summary ──────────────────────────────────────────────────────────────

function localizeRunStatus(
  status: string,
  t: (key: string, values?: Record<string, string | number>) => string,
): string {
  if (status === 'completed') return t('ledger.statusCompleted');
  if (status === 'failed') return t('ledger.statusFailed');
  if (status === 'running') return t('ledger.statusRunning');
  return status;
}

function RunStatusBadge({
  run,
  t,
}: {
  run: LedgerRunSummary;
  t: (key: string, values?: Record<string, string | number>) => string;
}) {
  const tone =
      run.status === 'completed'
      ? 'bg-emerald-500/15 text-emerald-800 ring-emerald-600/25 [[data-theme=dark]_&]:text-emerald-200'
      : run.status === 'failed'
        ? 'bg-red-500/15 text-red-800 ring-red-600/25 [[data-theme=dark]_&]:text-red-200'
        : 'bg-blue-500/15 text-blue-800 ring-blue-600/25 [[data-theme=dark]_&]:text-blue-200';
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1',
        tone,
      )}
    >
      {run.status === 'running' && (
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-blue-400" />
      )}
      {localizeRunStatus(run.status, t)}
    </span>
  );
}

function RunSummaryCard({
  run,
  eventCount,
  t,
}: {
  run: LedgerRunSummary;
  eventCount: number;
  t: (key: string, values?: Record<string, string | number>) => string;
}) {
  const startedAt = new Date(run.started_at);
  const completedAt = run.completed_at ? new Date(run.completed_at) : null;
  const duration = completedAt
    ? `${Math.round((completedAt.getTime() - startedAt.getTime()) / 1000)}s`
    : run.status === 'running'
      ? t('ledger.inProgress')
      : '—';

  return (
    <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-800/80 bg-slate-900/40 p-4 text-xs sm:grid-cols-3 lg:grid-cols-6">
      <Stat
        label={t('ledger.runId')}
        value={
          <span className="font-mono" dir="ltr">
            {run.id.slice(0, 8)}…
          </span>
        }
      />
      <Stat label={t('ledger.status')} value={<RunStatusBadge run={run} t={t} />} />
      <Stat
        label={t('ledger.model')}
        value={
          <span dir="ltr">{run.model_used ?? '—'}</span>
        }
      />
      <Stat label={t('ledger.iterations')} value={String(run.iterations)} />
      <Stat
        label={t('ledger.tokensCost')}
        value={
          <span dir="ltr">
            {run.total_tokens.toLocaleString()}{' '}
            <span className="text-slate-500">·</span> {formatRunCost(run, t)}
          </span>
        }
      />
      <Stat
        label={t('ledger.startedDuration')}
        value={
          <span suppressHydrationWarning dir="ltr">
            {format(startedAt, 'HH:mm:ss')}{' '}
            <span className="text-slate-500">·</span> {duration}
          </span>
        }
      />
      {run.error && (
        <div className="col-span-full rounded-md border border-red-800/40 bg-red-900/20 px-3 py-1.5 text-[11px] text-red-300">
          <span className="font-semibold">{t('ledger.errorLabel')}</span> {run.error}
        </div>
      )}
      <div className="col-span-full text-[11px] text-slate-500">
        {t('ledger.eventsRecorded', { count: eventCount })}
      </div>
    </div>
  );
}

// ─── Per-model cost breakdown ────────────────────────────────────────────────

/**
 * Renders the per-model token / cost / latency breakdown for the active run.
 *
 * Companion to `RunSummaryCard`: that card shows aggregate `total_tokens` /
 * `total_cost_usd`, this one explains *which models* spent that budget. Useful
 * when the orchestrator routes recon to a cheap model and forensic to a
 * frontier model — operators want to see the split without exporting the
 * ledger JSON.
 *
 * Sorted by spend descending so the most expensive model surfaces first.
 */
function ModelCostsCard({
  costs,
  t,
}: {
  costs: LedgerModelCost[];
  t: (key: string, values?: Record<string, string | number>) => string;
}) {
  // Defensive sort — backend already orders by measured cost DESC, but a
  // future caller could pass an arbitrary list and we want the UI invariant
  // (most expensive first) to hold regardless. Falls through to the estimate
  // so a run with nothing measured still orders by the best figure there is.
  const sorted = useMemo(
    () =>
      [...costs].sort(
        (a, b) => b.total_cost_usd - a.total_cost_usd || b.estimated_cost_usd - a.estimated_cost_usd,
      ),
    [costs],
  );

  return (
    <div className="overflow-hidden rounded-xl border border-slate-800/80 bg-slate-900/40">
      <div className="flex items-center justify-between border-b border-slate-800/80 px-3 py-2">
        <h3 className="text-xs font-semibold tracking-wide text-slate-300">
          {t('ledger.costByModel')}
        </h3>
        <span className="text-[10px] text-slate-500">
          {sorted.length === 1
            ? t('ledger.modelsOne', { count: sorted.length })
            : t('ledger.modelsMany', { count: sorted.length })}
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className="min-w-full divide-y divide-slate-800/60 text-xs">
          <thead className="bg-slate-950/40">
            <tr className="text-start text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              <th className="px-3 py-2">{t('ledger.colModel')}</th>
              <th className="px-3 py-2 text-end">{t('ledger.colCalls')}</th>
              <th className="px-3 py-2 text-end">{t('ledger.colPromptTok')}</th>
              <th className="px-3 py-2 text-end">{t('ledger.colCompletionTok')}</th>
              <th className="px-3 py-2 text-end">{t('ledger.colCostUsd')}</th>
              <th className="px-3 py-2 text-end">{t('ledger.colLatency')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/40">
            {sorted.map((c) => (
              <tr key={c.model} className="text-slate-300">
                <td className="px-3 py-2 font-mono text-[11px] text-slate-200" dir="ltr">
                  {c.model}
                  {c.resolved_model && (
                    <span className="block text-[10px] text-slate-500">→ {c.resolved_model}</span>
                  )}
                </td>
                <td className="px-3 py-2 text-end" dir="ltr">
                  {c.call_count.toLocaleString()}
                </td>
                <td className="px-3 py-2 text-end" dir="ltr">
                  {c.total_prompt_tokens.toLocaleString()}
                </td>
                <td className="px-3 py-2 text-end" dir="ltr">
                  {c.total_completion_tokens.toLocaleString()}
                </td>
                <td className="px-3 py-2 text-end tabular-nums" dir="ltr">
                  {formatModelCost(c, t)}
                </td>
                <td className="px-3 py-2 text-end text-slate-400" dir="ltr">
                  {formatLatencyMs(c.total_latency_ms)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/**
 * A run's cost cell: measured money, a labelled estimate, or "not measured".
 *
 * It read `$${run.total_cost_usd.toFixed(4)}` unconditionally. Deep
 * investigations never wrote that column at all, so every one of them showed
 * `$0.0000` next to a real token count, and auto-triage runs showed a
 * list-price guess made against a gateway alias. Both were a dollar figure
 * the product could not support.
 */
function formatRunCost(
  run: LedgerRunSummary,
  t: (key: string, values?: Record<string, string | number>) => string,
): string {
  if (run.measured_call_count > 0) return `$${run.total_cost_usd.toFixed(4)}`;
  if (run.estimated_call_count > 0) {
    return t('ledger.costEstimated', { amount: run.estimated_cost_usd.toFixed(4) });
  }
  return t('ledger.costNotMeasured');
}

/** Same three-way rule for one model's row in the per-model breakdown. */
function formatModelCost(
  c: LedgerModelCost,
  t: (key: string, values?: Record<string, string | number>) => string,
): string {
  if (c.measured_call_count > 0) return `$${c.total_cost_usd.toFixed(4)}`;
  if (c.estimated_call_count > 0) {
    return t('ledger.costEstimated', { amount: c.estimated_cost_usd.toFixed(4) });
  }
  return '—';
}

/** Compact human-friendly latency string. ms under 1s, seconds otherwise. */
function formatLatencyMs(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '—';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

// ─── Timeline row ─────────────────────────────────────────────────────────────

function TimelineRow({
  event,
  selected,
  onClick,
  t,
}: {
  event: LedgerEvent;
  selected: boolean;
  onClick: () => void;
  t: (key: string, values?: Record<string, string | number>) => string;
}) {
  // `data-seq` is consumed by the parent's replay scroll-into-view effect so
  // we can auto-track the cursor through the list without threading refs.
  return (
    <li data-seq={event.seq}>
      <button
        onClick={onClick}
        className={clsx(
          'w-full rounded-lg border px-3 py-2.5 text-start transition-colors',
          selected
            ? 'border-brand-600/40 bg-brand-600/10'
            : 'border-surface-border bg-surface-card hover:border-brand-600/30 hover:bg-surface-hover',
        )}
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-mono text-[10px] text-fg-subtle" dir="ltr">
            #{event.seq.toString().padStart(3, '0')}
          </span>
          <span
            className={clsx(
              'inline-flex rounded-md px-1.5 py-0.5 text-[10px] font-medium ring-1',
              chipClass(event.kind),
            )}
          >
            {localizedKindLabel(event.kind, t)}
          </span>
          {event.agent && (
            <span className="text-[11px] font-semibold text-fg-primary" dir="ltr">
              {event.agent}
            </span>
          )}
          {event.duration_ms > 0 && (
            <span className="font-mono text-[10px] text-fg-subtle" dir="ltr">
              {formatLatencyMs(event.duration_ms)}
            </span>
          )}
          <span className="ms-auto shrink-0 font-mono text-[10px] text-fg-subtle" suppressHydrationWarning dir="ltr">
            {format(new Date(event.ts), 'HH:mm:ss.SSS')}
          </span>
        </div>
        <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-fg-secondary">
          {event.summary || (
            <span className="italic text-fg-subtle">{t('ledger.noSummary')}</span>
          )}
        </p>
      </button>
    </li>
  );
}

// ─── Explain panel ────────────────────────────────────────────────────────────

function ExplainPanel({
  runId,
  step,
  t,
}: {
  runId: string;
  step: number;
  t: (key: string, values?: Record<string, string | number>) => string;
}) {
  const { data, error, isLoading } = useSWR<LedgerExplain>(
    ['ledger.explain', runId, step],
    () => ledgerApi.explain(runId, step),
    { revalidateOnFocus: false, shouldRetryOnError: false },
  );

  if (isLoading && !data) {
    return (
      <Panel title={t('ledger.whyThisStep')}>
        <div className="space-y-2">
          <Skeleton className="h-6 w-1/3 rounded-md" />
          <Skeleton className="h-32 w-full rounded-md" />
          <Skeleton className="h-24 w-full rounded-md" />
        </div>
      </Panel>
    );
  }

  if (error || !data) {
    return (
      <Panel title={t('ledger.whyThisStep')}>
        <p className="p-4 text-xs text-red-400">
          {t('ledger.explainLoadFailed', { error: String(error) })}
        </p>
      </Panel>
    );
  }

  const { focus, previous, next, artifacts } = data;

  return (
    <Panel
      title={t('ledger.whyThisStep')}
      actions={
        <span className="font-mono text-[10px] text-slate-500" dir="ltr">
          {t('ledger.stepNumber', { seq: focus.seq })}
        </span>
      }
    >
      <div className="space-y-4">
        <div className="rounded-lg border border-surface-border bg-surface-subtle px-3 py-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={clsx(
                'inline-flex rounded-md px-1.5 py-0.5 text-[10px] font-semibold ring-1',
                chipClass(focus.kind),
              )}
            >
              {localizedKindLabel(focus.kind, t)}
            </span>
            {focus.agent && (
              <span className="text-xs font-semibold text-fg-primary" dir="ltr">
                {focus.agent}
              </span>
            )}
            <span className="ms-auto font-mono text-[10px] text-fg-subtle" suppressHydrationWarning dir="ltr">
              {format(new Date(focus.ts), 'MMM d, HH:mm:ss.SSS')}
              {focus.duration_ms > 0 && ` · ${formatLatencyMs(focus.duration_ms)}`}
            </span>
          </div>
          {focus.summary && (
            <p className="mt-2 text-sm font-medium leading-relaxed text-fg-primary">{focus.summary}</p>
          )}
        </div>

        {/* Cryptographic hashes for replay verification */}
        {(focus.input_hash || focus.output_hash) && (
          <div className="rounded-lg border border-surface-border bg-surface-subtle p-3">
            <p className="text-[11px] font-semibold text-fg-secondary">
              {t('ledger.replayHashes')}
            </p>
            <div className="mt-1.5 grid grid-cols-1 gap-1.5 text-[11px] sm:grid-cols-2">
              {focus.input_hash && (
                <HashRow label={t('ledger.hashInput')} value={focus.input_hash} t={t} />
              )}
              {focus.output_hash && (
                <HashRow label={t('ledger.hashOutput')} value={focus.output_hash} t={t} />
              )}
            </div>
          </div>
        )}

        {/* Payload */}
        {focus.payload && Object.keys(focus.payload).length > 0 && (
          <CollapsibleBlock title={t('ledger.payload')} defaultOpen>
            <JsonView value={focus.payload} />
          </CollapsibleBlock>
        )}

        {/* Artifacts (LLM transcripts, tool I/O) */}
        {artifacts.length > 0 && (
          <div className="space-y-2">
            <p className="text-[11px] font-semibold text-fg-secondary">
              {t('ledger.artifacts', { count: artifacts.length })}
            </p>
            {artifacts.map((art) => (
              <ArtifactBlock key={art.id} artifact={art} t={t} />
            ))}
          </div>
        )}

        {/* Previous / next decisions for context */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <NeighbourCard
            label={t('ledger.cameFrom')}
            event={previous}
            placeholder={t('ledger.beginningOfRun')}
            t={t}
          />
          <NeighbourCard
            label={t('ledger.ledTo')}
            event={next}
            placeholder={t('ledger.endOfRun')}
            t={t}
          />
        </div>
      </div>
    </Panel>
  );
}

function HashRow({
  label,
  value,
  t,
}: {
  label: string;
  value: string;
  t: (key: string, values?: Record<string, string | number>) => string;
}) {
  return (
    <div className="flex items-center gap-1.5">
      <span className="w-12 shrink-0 text-fg-subtle">{label}</span>
      <code
        className="min-w-0 flex-1 truncate rounded bg-surface-card px-1.5 py-0.5 font-mono text-[10px] text-fg-primary"
        dir="ltr"
      >
        {value}
      </code>
      <button
        onClick={() => {
          void navigator.clipboard.writeText(value);
          toast.success(t('ledger.hashCopied'));
        }}
        className="text-[10px] font-medium text-brand-700 hover:text-brand-800 [[data-theme=dark]_&]:text-brand-200"
        title={t('ledger.copyHashTitle')}
      >
        {t('ledger.copy')}
      </button>
    </div>
  );
}

function NeighbourCard({
  label,
  event,
  placeholder,
  t,
}: {
  label: string;
  event: LedgerEvent | null;
  placeholder: string;
  t: (key: string, values?: Record<string, string | number>) => string;
}) {
  return (
    <div className="flex min-h-[5.5rem] flex-col rounded-lg border border-surface-border bg-surface-card p-3">
      <p className="text-[11px] font-semibold text-fg-muted">
        {label}
      </p>
      {event ? (
        <div className="mt-2 min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={clsx(
                'inline-flex rounded-md px-1.5 py-0.5 text-[10px] font-medium ring-1',
                chipClass(event.kind),
              )}
            >
              {localizedKindLabel(event.kind, t)}
            </span>
            <span className="text-[11px] font-semibold text-fg-primary" dir="ltr">
              {event.agent}
            </span>
          </div>
          <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-fg-secondary">
            {event.summary || '—'}
          </p>
          <p
            className="mt-1.5 font-mono text-[10px] text-fg-subtle"
            suppressHydrationWarning
            dir="ltr"
          >
            #{event.seq} · {formatDistanceToNow(new Date(event.ts), { addSuffix: true })}
          </p>
        </div>
      ) : (
        <p className="mt-2 text-xs text-fg-subtle">{placeholder}</p>
      )}
    </div>
  );
}

function ArtifactBlock({
  artifact,
  t,
}: {
  artifact: LedgerArtifactDetail;
  t: (key: string, values?: Record<string, string | number>) => string;
}) {
  const [open, setOpen] = useState(false);
  const isText = !!artifact.content;
  return (
    <div className="overflow-hidden rounded-lg border border-surface-border bg-surface-card">
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2 px-3 py-2 text-start hover:bg-surface-hover"
      >
        <span className="text-[11px] font-semibold text-fg-primary" dir="ltr">
          {artifact.kind}
        </span>
        <span className="text-[10px] text-fg-subtle">
          {t('ledger.bytes', { count: artifact.size_bytes })}
        </span>
        <code className="ms-auto truncate font-mono text-[10px] text-fg-subtle" dir="ltr">
          sha256:{artifact.sha256.slice(0, 12)}…
        </code>
        <span className="text-fg-subtle">{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <div className="border-t border-surface-border bg-surface-subtle p-3">
          {isText ? (
            <pre
              className="max-h-[400px] overflow-auto whitespace-pre-wrap break-all font-mono text-[11px] leading-relaxed text-fg-primary"
              dir="ltr"
            >
              {artifact.content}
            </pre>
          ) : artifact.blob_ref ? (
            <p className="text-[11px] text-fg-secondary">
              {t('ledger.storedExternally')}{' '}
              <code className="text-fg-primary" dir="ltr">
                {artifact.blob_ref}
              </code>
            </p>
          ) : (
            <p className="text-[11px] text-fg-subtle">{t('ledger.emptyArtifact')}</p>
          )}
        </div>
      )}
    </div>
  );
}

function CollapsibleBlock({
  title,
  defaultOpen = false,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="overflow-hidden rounded-lg border border-surface-border bg-surface-card">
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2 px-3 py-2 text-start hover:bg-surface-hover"
      >
        <span className="text-[11px] font-semibold text-fg-secondary">
          {title}
        </span>
        <span className="ms-auto text-fg-subtle">{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <div className="border-t border-surface-border bg-surface-subtle p-3">
          {children}
        </div>
      )}
    </div>
  );
}

function JsonView({ value }: { value: unknown }) {
  return (
    <pre
      className="max-h-80 overflow-auto whitespace-pre-wrap break-all font-mono text-[11px] leading-relaxed text-fg-primary"
      dir="ltr"
    >
      {JSON.stringify(value, null, 2)}
    </pre>
  );
}

// ─── Tiny presentational helpers ──────────────────────────────────────────────

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <p className="text-[11px] font-semibold text-fg-muted">
        {label}
      </p>
      <div className="mt-0.5 text-xs text-fg-primary">{value}</div>
    </div>
  );
}

function Panel({
  title,
  actions,
  children,
}: {
  title: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-surface-border bg-surface-card">
      <div className="flex items-center justify-between border-b border-surface-border px-3 py-2.5">
        <h3 className="text-sm font-semibold text-fg-primary">
          {title}
        </h3>
        {actions}
      </div>
      <div className="p-3">{children}</div>
    </div>
  );
}
