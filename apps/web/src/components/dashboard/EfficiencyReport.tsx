'use client';

/**
 * EfficiencyReport
 * ================
 * Composite efficiency card that surfaces the **derived** funnel ratios:
 *
 *   • Correlation efficiency  = alerts / correlation_instances   (clamped 0..1)
 *   • Alert yield             = alerts / events_of_interest      (clamped 0..1)
 *   • ATT&CK techniques in scope = covered / ATT&CK Enterprise total
 *
 * Backed by `GET /api/v1/metrics/funnel`. Designed to sit next to
 * {@link FunnelKpiBar} on the operations dashboard. The report intentionally
 * shares the SWR cache key with the bar so both components stay in lock-step
 * without firing two requests.
 *
 * Author: Beenu Arora <beenu@cyble.com>
 */

import useSWR from 'swr';
import { clsx } from 'clsx';
import { metricsApi, type FunnelMetrics } from '@/lib/api';
import { useLocale } from '@/components/i18n/LocaleProvider';

type Period = '1h' | '24h' | '7d' | '30d';

interface EfficiencyReportProps {
  /** Time window. Should match the sibling FunnelKpiBar period. */
  period?: Period;
  /** Override the SWR cache key. Defaults to the same key as FunnelKpiBar. */
  cacheKey?: string;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

function fmtPct(ratio: number): string {
  if (!Number.isFinite(ratio)) return '—';
  const pct = clamp01(ratio) * 100;
  return `${pct.toFixed(1).replace(/\.0$/, '')}%`;
}

function fmtCoverage(covered: number, total: number): string {
  if (!Number.isFinite(covered) || !Number.isFinite(total) || total <= 0)
    return '—';
  const pct = (covered / total) * 100;
  return `${covered}/${total} • ${pct.toFixed(1).replace(/\.0$/, '')}%`;
}

interface BarRowProps {
  label: string;
  description: string;
  value: number;
  /** Whether the value is "good" close to 1 (true) or close to a target (false). */
  goodHigh?: boolean;
  /** Display value (formatted). */
  display: string;
}

function BarRow({
  label,
  description,
  value,
  goodHigh = true,
  display,
}: BarRowProps) {
  const v = clamp01(value);
  // For "good-high" metrics, color by threshold; for others, neutral.
  let barColor = 'bg-blue-500/70';
  if (goodHigh) {
    if (v < 0.2) barColor = 'bg-red-500/70';
    else if (v < 0.5) barColor = 'bg-amber-500/70';
    else barColor = 'bg-emerald-500/70';
  }

  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 mb-1">
        <div className="min-w-0">
          <p className="text-sm font-medium text-fg-primary truncate">{label}</p>
          <p className="text-[11px] text-fg-muted truncate">{description}</p>
        </div>
        <p className="text-sm font-semibold text-fg-primary tabular-nums shrink-0">
          {display}
        </p>
      </div>
      {/* flex + justify-start so the fill grows from the inline-start edge in RTL. */}
      <div className="flex h-1.5 w-full justify-start overflow-hidden rounded-full bg-surface-hover">
        <div
          className={clsx('h-full rounded-full transition-[width]', barColor)}
          style={{ width: `${(v * 100).toFixed(1)}%` }}
        />
      </div>
    </div>
  );
}

function LoadingBar({ label }: { label: string }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 mb-1">
        <p className="text-sm font-medium text-fg-primary truncate">{label}</p>
        <div className="h-4 w-12 rounded bg-surface-hover animate-pulse" />
      </div>
      <div className="h-1.5 w-full rounded-full bg-surface-hover animate-pulse" />
    </div>
  );
}

export function EfficiencyReport({
  period = '24h',
  cacheKey,
}: EfficiencyReportProps = {}) {
  const { t } = useLocale();
  const key = cacheKey ?? `funnel-metrics:${period}`;
  const { data, error, isLoading } = useSWR<FunnelMetrics>(
    key,
    () => metricsApi.getFunnel(period),
    {
      refreshInterval: 60_000,
      revalidateOnFocus: false,
      shouldRetryOnError: false,
    },
  );

  return (
    <div className="bg-surface-card border border-surface-border rounded-xl p-5 shadow-sm">
      <div className="flex items-center justify-between mb-4 gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-fg-primary">
            {t('dashboard.efficiencyTitle')}
          </h2>
          <p className="text-xs text-fg-muted mt-0.5">
            {t('dashboard.efficiencyHint')}
          </p>
        </div>
        <span className="text-xs text-fg-subtle shrink-0">
          {t('dashboard.lastPeriod', { period })}
        </span>
      </div>

      {error ? (
        <p className="text-sm text-fg-muted">{t('dashboard.efficiencyUnavailable')}</p>
      ) : isLoading || !data ? (
        <div className="space-y-4">
          <LoadingBar label={t('dashboard.correlationEfficiency')} />
          <LoadingBar label={t('dashboard.alertYield')} />
          <LoadingBar label={t('dashboard.attackTechniques')} />
        </div>
      ) : (
        <div className="space-y-4">
          <BarRow
            label={t('dashboard.correlationEfficiency')}
            description={t('dashboard.correlationEfficiencyHint')}
            value={data.correlation_efficiency}
            display={fmtPct(data.correlation_efficiency)}
          />
          <BarRow
            label={t('dashboard.alertYield')}
            description={t('dashboard.alertYieldHint')}
            value={data.alert_yield}
            display={fmtPct(data.alert_yield)}
          />
          <BarRow
            // Not "MITRE coverage". Five figures carrying that name rendered
            // on one deployment at one moment -- 392/392 here, 1/201 there,
            // 22.22% on the SLA page -- each measuring something different
            // and none saying which, so any two of them contradicted each
            // other. This one is a fraction of the **ATT&CK Enterprise
            // technique count**, and the Coverage Advisor's 392/392 is a
            // fraction of the tenant's own corpus; the names now differ
            // because the measurements do.
            label={t('dashboard.attackTechniques')}
            // `_mitre_covered` counts distinct *techniques*, and unions the
            // tenant's alerts with every enabled detection rule. The old
            // text named tactics as well and credited alerts alone, so this
            // figure looked like it should agree with the tactics panel on
            // the overview — a different unit over a different population.
            description={t('dashboard.attackTechniquesHint')}
            value={
              data.mitre_coverage.total > 0
                ? data.mitre_coverage.covered / data.mitre_coverage.total
                : 0
            }
            display={fmtCoverage(
              data.mitre_coverage.covered,
              data.mitre_coverage.total,
            )}
          />
        </div>
      )}
    </div>
  );
}

export default EfficiencyReport;
