'use client';

/**
 * PipelineHealth
 * ==============
 * Five-stage pipeline health strip (ingest → normalize → fuse → correlate → alert).
 * Each stage shows backlog, p95 latency, error rate, and an at-a-glance status
 * ({@link Status}). Mirrors the reference SOC console's pipeline-health rail.
 *
 * Data source: `GET /api/v1/health/pipeline` ({@link metricsApi.getPipelineHealth}).
 * Polls every 30 s; ignores SWR retries (the endpoint never throws under nominal
 * conditions — failures are reported in the row).
 *
 * Author: Beenu Arora <beenu@cyble.com>
 */

import useSWR from 'swr';
import { clsx } from 'clsx';
import {
  metricsApi,
  type PipelineHealth as PipelineHealthData,
  type PipelineStage,
} from '@/lib/api';
import { useLocale } from '@/components/i18n/LocaleProvider';

type Status = PipelineStage['status'];

const STAGE_LABELS: Record<PipelineStage['stage'], string> = {
  ingest: 'Ingest',
  normalize: 'Normalize',
  fuse: 'Fuse',
  correlate: 'Correlate',
  alert: 'Alert',
};

const STAGE_DESCRIPTIONS: Record<PipelineStage['stage'], string> = {
  ingest: 'Connector → raw events',
  normalize: 'OCSF mapping',
  fuse: 'Alert fusion',
  correlate: 'Cross-source correlation',
  alert: 'Final alert emission',
};

const STAGE_ORDER: PipelineStage['stage'][] = [
  'ingest',
  'normalize',
  'fuse',
  'correlate',
  'alert',
];

function statusStyles(status: Status) {
  switch (status) {
    case 'green':
      return {
        dot: 'bg-emerald-500',
        ring: 'ring-emerald-500/30',
        text: 'text-emerald-600 [[data-theme=dark]_&]:text-green-400',
        bar: 'bg-emerald-500/70',
      };
    case 'yellow':
      return {
        dot: 'bg-amber-500',
        ring: 'ring-amber-500/30',
        text: 'text-amber-600 [[data-theme=dark]_&]:text-amber-400',
        bar: 'bg-amber-500/70',
      };
    case 'red':
      return {
        dot: 'bg-red-500',
        ring: 'ring-red-500/30',
        text: 'text-red-600 [[data-theme=dark]_&]:text-red-400',
        bar: 'bg-red-500/70',
      };
    default:
      return {
        dot: 'bg-fg-subtle',
        ring: 'ring-surface-border',
        text: 'text-fg-subtle',
        bar: 'bg-surface-hover',
      };
  }
}

/** The pill an uninstrumented cell gets, so absence never reads as zero. */
function NotMeasured({ title, label }: { title: string; label: string }) {
  return (
    <span className="text-fg-subtle" title={title}>
      {label}
    </span>
  );
}

function formatLatency(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '—';
  if (ms < 1) return '< 1 ms';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1).replace(/\.0$/, '')} s`;
  return `${(ms / 60_000).toFixed(1).replace(/\.0$/, '')} m`;
}

function formatBacklog(n: number): string {
  if (!Number.isFinite(n) || n < 0) return '—';
  if (n >= 1_000_000)
    return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(Math.round(n));
}

function formatErrorRate(ratio: number): string {
  if (!Number.isFinite(ratio) || ratio < 0) return '—';
  if (ratio === 0) return '0%';
  if (ratio < 0.001) return '< 0.1%';
  return `${(ratio * 100).toFixed(2).replace(/\.?0+$/, '')}%`;
}

/**
 * `health.py` says of this panel: "The SOC Console UI renders zeros as 'n/a'
 * pills rather than zero-bars so operators don't read absence as 'all good'."
 * It did not. Four of the five stages ship at least one hardcoded `0` for a
 * cell nothing instruments -- ingest and correlate have no p95, normalize,
 * fuse, correlate and alert have no error rate -- and the formatters below
 * turned those into `< 1 ms` and `0%`, under a "Live" header. That is the
 * single most reassuring reading a pipeline panel can offer, for the cells
 * it knows least about.
 *
 * The stage now names its own unmeasured fields, so the backend that knows
 * which ones they are is the thing that says so.
 */
function StageCard({ stage }: { stage: PipelineStage }) {
  const { t } = useLocale();
  const styles = statusStyles(stage.status);
  const unmeasured = new Set(stage.unmeasured ?? []);
  const na = (
    <NotMeasured
      title={t('dashboard.notInstrumented')}
      label={t('dashboard.na')}
    />
  );
  return (
    <div className="bg-surface-card border border-surface-border rounded-xl p-4 min-w-0 shadow-sm">
      <div className="flex items-center justify-between mb-1 gap-2">
        <p className="text-sm font-semibold text-fg-primary truncate">
          {STAGE_LABELS[stage.stage]}
        </p>
        <span
          className={clsx('h-2.5 w-2.5 shrink-0 rounded-full ring-2', styles.dot, styles.ring)}
          aria-label={`status ${stage.status}`}
        />
      </div>
      <p className="text-[11px] text-fg-muted truncate">
        {STAGE_DESCRIPTIONS[stage.stage]}
      </p>

      <dl className="mt-3 space-y-1.5">
        <div className="flex items-baseline justify-between gap-2 text-xs">
          <dt className="text-fg-muted">{t('dashboard.backlog')}</dt>
          <dd className="font-medium text-fg-primary tabular-nums">
            {unmeasured.has('backlog') ? na : formatBacklog(stage.backlog)}
          </dd>
        </div>
        <div className="flex items-baseline justify-between gap-2 text-xs">
          <dt className="text-fg-muted">{t('dashboard.p95')}</dt>
          <dd className="font-medium text-fg-primary tabular-nums">
            {unmeasured.has('p95_latency_ms')
              ? na
              : formatLatency(stage.p95_latency_ms)}
          </dd>
        </div>
        <div className="flex items-baseline justify-between gap-2 text-xs">
          <dt className="text-fg-muted">{t('dashboard.errors')}</dt>
          <dd className={clsx('font-medium tabular-nums', unmeasured.has('error_rate') ? 'text-fg-subtle' : styles.text)}>
            {unmeasured.has('error_rate')
              ? na
              : formatErrorRate(stage.error_rate)}
          </dd>
        </div>
      </dl>

      {/* What the stage did observe, when the observation is not a backlog.
          `correlate` reported its single-event alert count as a backlog and
          the strip rendered "Backlog 7" on an empty queue. */}
      {stage.detail && (
        <p className="mt-2 text-[11px] text-fg-subtle">{stage.detail}</p>
      )}
    </div>
  );
}

function LoadingStage({ stage }: { stage: PipelineStage['stage'] }) {
  return (
    <div className="bg-surface-card border border-surface-border rounded-xl p-4 min-w-0 shadow-sm">
      <div className="flex items-center justify-between mb-1">
        <p className="text-sm font-semibold text-fg-primary truncate">
          {STAGE_LABELS[stage]}
        </p>
        <span className="h-2.5 w-2.5 rounded-full bg-surface-hover animate-pulse" />
      </div>
      <p className="text-[11px] text-fg-muted truncate">
        {STAGE_DESCRIPTIONS[stage]}
      </p>
      <div className="mt-3 space-y-2">
        <div className="h-3 w-full rounded bg-surface-hover animate-pulse" />
        <div className="h-3 w-full rounded bg-surface-hover animate-pulse" />
        <div className="h-3 w-2/3 rounded bg-surface-hover animate-pulse" />
      </div>
    </div>
  );
}

function MissingStage({ stage, reason }: { stage: PipelineStage['stage']; reason: string }) {
  return (
    <div className="bg-surface-card border border-surface-border rounded-xl p-4 min-w-0 shadow-sm">
      <div className="flex items-center justify-between mb-1">
        <p className="text-sm font-semibold text-fg-primary truncate">{STAGE_LABELS[stage]}</p>
        <span className="h-2.5 w-2.5 rounded-full bg-fg-subtle ring-2 ring-surface-border" role="img" aria-label="status unknown" />
      </div>
      <p className="text-[11px] text-fg-muted truncate">{STAGE_DESCRIPTIONS[stage]}</p>
      <p className="mt-3 text-xs text-fg-subtle">{reason}</p>
    </div>
  );
}

export function PipelineHealth() {
  const { t } = useLocale();
  const { data, error, isLoading } = useSWR<PipelineHealthData>(
    'pipeline-health',
    () => metricsApi.getPipelineHealth(),
    {
      refreshInterval: 30_000,
      revalidateOnFocus: false,
      shouldRetryOnError: false,
    },
  );

  // Build a stage→data map and render in canonical order so the UI never
  // re-orders mid-flight even if the API ever changes its ordering.
  const stagesByName: Partial<Record<PipelineStage['stage'], PipelineStage>> = {};
  for (const s of data?.stages ?? []) stagesByName[s.stage] = s;

  return (
    <div>
      <div className="flex items-center justify-between mb-3 gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-fg-primary">
            {t('dashboard.pipelineTitle')}
          </h2>
          <p className="text-xs text-fg-muted mt-0.5">
            {t('dashboard.pipelineHint')}
          </p>
        </div>
        {error ? (
          <span className="text-xs text-red-600 [[data-theme=dark]_&]:text-red-400">
            {t('dashboard.unavailable')}
          </span>
        ) : data ? (
          <span className="text-xs text-fg-subtle shrink-0">{t('dashboard.live')}</span>
        ) : (
          // `Live` was shown whenever `error` was falsy, which includes the
          // whole first-paint window: the header asserted liveness before a
          // single byte had arrived.
          <span className="text-xs text-fg-subtle shrink-0">{t('dashboard.loading')}</span>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {STAGE_ORDER.map((name) => {
          const stage = stagesByName[name];
          if (isLoading) return <LoadingStage key={name} stage={name} />;
          // A stage absent from a *successful* response is not still loading.
          // It used to animate as a skeleton indefinitely, with no error and
          // no timeout, which reads as "nearly there" rather than "missing".
          if (!stage) return <MissingStage key={name} stage={name} reason={error ? 'stage unavailable' : 'not reported'} />;
          return <StageCard key={name} stage={stage} />;
        })}
      </div>
    </div>
  );
}

export default PipelineHealth;
