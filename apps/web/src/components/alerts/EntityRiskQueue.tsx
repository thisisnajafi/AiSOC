'use client';

/**
 * Entity-centric Risk-Based Alerting (RBA) queue.
 *
 * Wave 1 of the AiSOC v6 capability roadmap. Renders the rolled-up entity
 * queue produced by the fusion service's EntityRiskEngine. Each row is a
 * *user / host / ip / domain* with a time-decayed score, contributing alerts,
 * and a severity histogram — not a raw alert. Goal: surface ≤ 1 entity per
 * promotion-worthy cluster of alerts so the analyst opens "the user
 * fox.beach" rather than 47 separate alert rows.
 */

import { useState } from 'react';
import useSWR from 'swr';
import Link from 'next/link';
import { clsx } from 'clsx';
import { formatDistanceToNow } from 'date-fns';
import {
  ApiError,
  entityRiskApi,
  type AlertSeverity,
  type EntityRiskRecord,
  type EntityRiskStats,
  type EntityType,
} from '@/lib/api';
import { useLocale } from '@/components/i18n/LocaleProvider';
import { demoFallback } from '@/lib/demoFallback';
import { entityAlertsHref } from '@/lib/alertEntityFilter';
import { Sparkline } from '@/components/viz';

// ─── Visual config ───────────────────────────────────────────────────────────

const ENTITY_TYPE_CONFIG: Record<
  EntityType,
  { labelKey: string; icon: string; tint: string }
> = {
  user: { labelKey: 'alerts.entityUser', icon: '👤', tint: 'text-purple-300' },
  host: { labelKey: 'alerts.entityHost', icon: '🖥️', tint: 'text-cyan-300' },
  ip: { labelKey: 'alerts.entityIp', icon: '🌐', tint: 'text-blue-300' },
  domain: { labelKey: 'alerts.entityDomain', icon: '🔗', tint: 'text-emerald-300' },
};

const SEVERITY_DOT: Record<string, string> = {
  critical: 'bg-red-500',
  high: 'bg-orange-500',
  medium: 'bg-yellow-500',
  low: 'bg-blue-500',
  info: 'bg-gray-500',
};

const MOCK_ENTITIES: EntityRiskRecord[] = [
  {
    tenant_id: 'demo', entity_type: 'user' as EntityType, entity_value: 'jsmith@acme.corp',
    score: 92.4, display_score: 92, threshold: 80, promoted: true, promoted_incident_id: null, alert_count: 8,
    severity_histogram: { critical: 2, high: 3, medium: 2, low: 1, info: 0 },
    first_seen: '2026-05-06T06:15:00Z', last_seen: '2026-05-06T12:42:00Z',
    hosts: [
      { name: 'FIN-LAPTOP-07', alert_count: 5, last_seen: '2026-05-06T12:42:00Z' },
      { name: 'VPN-GW-01', alert_count: 3, last_seen: '2026-05-06T11:30:00Z' },
    ],
    contributions: [
      { alert_id: 'ALT-4021', title: 'Impossible Travel Detected', severity: 'critical' as AlertSeverity, source: 'Okta', raw_points: 28, observed_at: '2026-05-06T12:42:00Z', host: 'FIN-LAPTOP-07' },
      { alert_id: 'ALT-4018', title: 'Suspicious MFA Reset', severity: 'high' as AlertSeverity, source: 'Azure AD', raw_points: 18, observed_at: '2026-05-06T11:30:00Z' },
      { alert_id: 'ALT-4015', title: 'Bulk File Download from SharePoint', severity: 'high' as AlertSeverity, source: 'Microsoft 365', raw_points: 15, observed_at: '2026-05-06T10:15:00Z' },
    ],
  },
  {
    tenant_id: 'demo', entity_type: 'host' as EntityType, entity_value: 'WS-PROD-042',
    score: 78.1, display_score: 78, threshold: 80, promoted: false, promoted_incident_id: null, alert_count: 5,
    severity_histogram: { critical: 1, high: 2, medium: 2, low: 0, info: 0 },
    first_seen: '2026-05-06T08:30:00Z', last_seen: '2026-05-06T12:15:00Z',
    contributions: [
      { alert_id: 'ALT-4019', title: 'PowerShell Encoded Command', severity: 'critical' as AlertSeverity, source: 'CrowdStrike', raw_points: 25, observed_at: '2026-05-06T12:15:00Z' },
      { alert_id: 'ALT-4016', title: 'LSASS Memory Access', severity: 'high' as AlertSeverity, source: 'CrowdStrike', raw_points: 20, observed_at: '2026-05-06T11:00:00Z' },
    ],
  },
  {
    tenant_id: 'demo', entity_type: 'ip' as EntityType, entity_value: '198.51.100.42',
    score: 65.3, display_score: 65, threshold: 80, promoted: false, promoted_incident_id: null, alert_count: 4,
    severity_histogram: { critical: 0, high: 1, medium: 3, low: 0, info: 0 },
    first_seen: '2026-05-06T09:00:00Z', last_seen: '2026-05-06T11:45:00Z',
    contributions: [
      { alert_id: 'ALT-4020', title: 'C2 Beacon Pattern Detected', severity: 'high' as AlertSeverity, source: 'Splunk', raw_points: 22, observed_at: '2026-05-06T11:45:00Z' },
    ],
  },
  {
    tenant_id: 'demo', entity_type: 'domain' as EntityType, entity_value: 'updates.evil-cdn.xyz',
    score: 88.7, display_score: 89, threshold: 80, promoted: true, promoted_incident_id: null, alert_count: 6,
    severity_histogram: { critical: 1, high: 3, medium: 2, low: 0, info: 0 },
    first_seen: '2026-05-06T07:00:00Z', last_seen: '2026-05-06T12:30:00Z',
    contributions: [
      { alert_id: 'ALT-4022', title: 'Known Malicious Domain Resolution', severity: 'critical' as AlertSeverity, source: 'Threat Intel', raw_points: 30, observed_at: '2026-05-06T12:30:00Z' },
      { alert_id: 'ALT-4017', title: 'DNS Tunneling Suspected', severity: 'high' as AlertSeverity, source: 'Splunk', raw_points: 18, observed_at: '2026-05-06T10:45:00Z' },
    ],
  },
  {
    tenant_id: 'demo', entity_type: 'user' as EntityType, entity_value: 'admin@partner.co',
    score: 45.2, display_score: 45, threshold: 80, promoted: false, promoted_incident_id: null, alert_count: 3,
    severity_histogram: { critical: 0, high: 0, medium: 2, low: 1, info: 0 },
    first_seen: '2026-05-06T10:00:00Z', last_seen: '2026-05-06T12:00:00Z',
    contributions: [
      { alert_id: 'ALT-4023', title: 'Failed Login Brute Force', severity: 'medium' as AlertSeverity, source: 'Okta', raw_points: 12, observed_at: '2026-05-06T12:00:00Z' },
    ],
  },
];

const MOCK_ENTITY_STATS: EntityRiskStats = {
  tenant_id: 'demo',
  total: 5,
  promoted: 2,
  alert_count: 26,
  threshold: 80,
  bands: { critical: 1, high: 1, medium: 2, low: 1 },
};

// ─── Helpers ─────────────────────────────────────────────────────────────────

/**
 * What actually went wrong, in words an operator can act on.
 *
 * This panel used to print "Fusion service unreachable" for every failure.
 * The failure in production was a 422: the console was sending the tenant
 * *slug* to a route that declares `tenant_id: UUID`. Fusion was healthy
 * throughout, so the banner sent whoever read it to go and debug a service
 * that was working — which is worse than no diagnosis, because it is
 * confidently wrong and it costs an hour.
 *
 * Anything that is not a recognised status stays vague on purpose rather
 * than guessing a subsystem.
 */
export function describeQueueFailure(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 0) {
      return 'Cannot reach the API from this browser. The entity queue is unknown, not empty.';
    }
    if (error.status === 422) {
      return 'The API rejected this request as malformed, so this is a console bug rather than an outage. The entity queue is unknown, not empty.';
    }
    if (error.status === 401 || error.status === 403) {
      return 'Not authorised to read the entity-risk queue. The queue is unknown, not empty.';
    }
    if (error.status === 404) {
      return 'This deployment does not expose the entity-risk queue. Risk-Based Alerting needs the fusion service.';
    }
    if (error.status >= 500) {
      return `The fusion service returned ${error.status}. The entity queue is unknown, not empty.`;
    }
    return `The entity-risk queue request failed with HTTP ${error.status}. The queue is unknown, not empty.`;
  }
  const detail = error instanceof Error ? error.message : String(error ?? 'unknown error');
  return `Could not load the entity-risk queue: ${detail}. The queue is unknown, not empty.`;
}

function bandFor(score: number, threshold: number): {
  labelKey: 'severity.critical' | 'severity.high' | 'severity.medium' | 'severity.low';
  text: string;
  bg: string;
  bar: string;
} {
  // Bands are anchored on the configured promotion threshold so the queue
  // visually reflects the operator's tuning, not magic numbers.
  if (score >= threshold) {
    return {
      labelKey: 'severity.critical',
      text: 'text-red-300',
      bg: 'bg-red-500/10 border-red-500/30',
      bar: 'bg-red-500',
    };
  }
  if (score >= threshold * 0.66) {
    return {
      labelKey: 'severity.high',
      text: 'text-orange-300',
      bg: 'bg-orange-500/10 border-orange-500/30',
      bar: 'bg-orange-500',
    };
  }
  if (score >= threshold * 0.33) {
    return {
      labelKey: 'severity.medium',
      text: 'text-yellow-300',
      bg: 'bg-yellow-500/10 border-yellow-500/30',
      bar: 'bg-yellow-500',
    };
  }
  return {
    labelKey: 'severity.low',
    text: 'text-blue-300',
    bg: 'bg-blue-500/10 border-blue-500/30',
    bar: 'bg-blue-500',
  };
}

// ─── Sub-components ──────────────────────────────────────────────────────────

function RatioStat({
  alertCount,
  incidentCount,
}: {
  alertCount: number | undefined;
  incidentCount: number | undefined;
}) {
  const { t } = useLocale();
  // Alert-to-incident ratio is the published 2026 KPI bar (≥ 50:1) — the
  // single number that measures whether RBA is delivering, i.e. collapsing N
  // alerts into 1 entity-incident. It is derived from the two counts beside
  // it, so when those are unknown this has to be unknown too: it read "13.0:1"
  // off sample data while the queue below it was disclosed as unavailable.
  if (alertCount === undefined || incidentCount === undefined) {
    return (
      <div className="bg-surface-card border border-surface-border rounded-xl px-4 py-3">
        <p className="text-xs text-fg-muted">{t('alerts.alertToIncident')}</p>
        <p className="text-2xl font-bold mt-1 text-fg-subtle">—</p>
        <p className="text-[10px] text-fg-subtle mt-0.5">{t('common.notMeasured')}</p>
      </div>
    );
  }
  const ratio =
    incidentCount > 0
      ? alertCount / incidentCount
      : alertCount > 0
      ? Number.POSITIVE_INFINITY
      : 0;
  const meets = ratio >= 50;
  const display = !Number.isFinite(ratio)
    ? `${alertCount}:0`
    : ratio === 0
    ? '0:0'
    : `${ratio.toFixed(1)}:1`;
  return (
    <div className="bg-surface-card border border-surface-border rounded-xl px-4 py-3">
      <p className="text-xs text-fg-muted">{t('alerts.alertToIncident')}</p>
      <p
        className={clsx(
          'text-2xl font-bold mt-1',
          meets ? 'text-green-400' : 'text-yellow-400',
        )}
        dir="ltr"
      >
        {display}
      </p>
      <p className="text-[10px] text-fg-subtle mt-0.5">
        {t('alerts.kpiBar', { mark: meets ? '✓' : '↑' })}
      </p>
    </div>
  );
}

function SeverityHistogram({
  histogram,
}: {
  histogram: Record<string, number>;
}) {
  const order: Array<keyof typeof SEVERITY_DOT> = [
    'critical',
    'high',
    'medium',
    'low',
    'info',
  ];
  return (
    <div className="flex items-center gap-2">
      {order.map((sev) => {
        const count = histogram[sev] ?? 0;
        if (count === 0) return null;
        return (
          <span
            key={sev}
            className="flex items-center gap-1 text-[11px] text-fg-muted"
            title={`${count} ${sev}`}
          >
            <span
              className={clsx('w-1.5 h-1.5 rounded-full', SEVERITY_DOT[sev])}
            />
            {count}
          </span>
        );
      })}
    </div>
  );
}

function ScoreBar({
  score,
  threshold,
}: {
  score: number;
  threshold: number;
}) {
  const band = bandFor(score, threshold);
  // Cap the rendered fill at 1.5× threshold so very-high entities don't visually
  // saturate at the same width as merely-high ones.
  const max = threshold * 1.5;
  const pct = Math.min(100, (score / max) * 100);
  return (
    <div className="flex items-center gap-2 w-32 shrink-0">
      <div className="flex-1 h-1.5 bg-surface-hover rounded-full overflow-hidden">
        <div
          className={clsx('h-full rounded-full', band.bar)}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className={clsx('text-xs font-mono shrink-0', band.text)}>
        {Math.round(score)}
      </span>
    </div>
  );
}

function EntityRow({
  record,
  onSelect,
}: {
  record: EntityRiskRecord;
  onSelect: () => void;
}) {
  const { t } = useLocale();
  const cfg = ENTITY_TYPE_CONFIG[record.entity_type] ?? ENTITY_TYPE_CONFIG.user;
  const band = bandFor(record.score, record.threshold);
  return (
    <button
      type="button"
      onClick={onSelect}
      className="w-full flex items-center gap-4 px-4 py-3 hover:bg-surface-hover/20 transition-colors border-b border-surface-border/40 last:border-0 text-start"
    >
      <span className="text-base shrink-0" aria-hidden>
        {cfg.icon}
      </span>

      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <span className={clsx('text-xs uppercase tracking-wider', cfg.tint)}>
            {t(cfg.labelKey)}
          </span>
          <span className="text-sm text-fg-primary truncate font-medium" dir="ltr">
            {record.entity_value}
          </span>
          {record.promoted && (
            <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-red-500/15 text-red-300 border border-red-500/30 shrink-0">
              {t('alerts.promoted')}
            </span>
          )}
        </div>
        {(record.hosts?.length ?? 0) > 0 && (
          <div className="flex items-center gap-1.5 mt-1 min-w-0" data-testid="entity-hosts">
            <span className="text-[10px] uppercase tracking-wider text-fg-subtle shrink-0">
              {t('alerts.seenOn')}
            </span>
            {(record.hosts ?? []).slice(0, 3).map((host) => (
              <span
                key={host.name}
                className="truncate rounded bg-gray-800/80 px-1.5 py-0.5 font-mono text-[11px] text-fg-secondary"
                title={`${host.alert_count} alert${host.alert_count === 1 ? '' : 's'} on ${host.name}`}
              >
                {host.name}
              </span>
            ))}
            {(record.hosts?.length ?? 0) > 3 && (
              <span className="shrink-0 text-[11px] text-fg-muted">
                +{(record.hosts?.length ?? 0) - 3}
              </span>
            )}
          </div>
        )}
        <div className="flex items-center gap-3 mt-1">
          <span className="text-xs text-fg-muted">
            {record.alert_count === 1
              ? t('alerts.countOne')
              : t('alerts.count', { count: record.alert_count })}
          </span>
          <span className="text-gray-700">·</span>
          <SeverityHistogram histogram={record.severity_histogram} />
          <span className="text-gray-700">·</span>
          <span className="text-xs text-fg-muted" suppressHydrationWarning>
            {t('alerts.lastSeen')}{' '}
            <span dir="ltr">
              {formatDistanceToNow(new Date(record.last_seen), {
                addSuffix: true,
              })}
            </span>
          </span>
        </div>
      </div>

      {/* Risk-contribution sparkline (UI program Phase 1): the raw points
          of the entity's contributing alerts, oldest → newest — a real
          series the API already returns, so the chip shows *how* this
          entity earned its score (one spike vs a steady accumulation).
          Fewer than two contributions renders nothing rather than a
          fabricated flat line. */}
      {record.contributions.length >= 2 && (
        <span className={clsx('hidden shrink-0 sm:inline-flex', band.text)}>
          <Sparkline
            points={[...record.contributions]
              .sort(
                (a, b) =>
                  new Date(a.observed_at).getTime() - new Date(b.observed_at).getTime(),
              )
              .map((contribution) => contribution.raw_points)}
            width={72}
            height={20}
            ariaLabel={`Risk contributions over time for ${record.entity_value}`}
          />
        </span>
      )}

      <ScoreBar score={record.score} threshold={record.threshold} />

      <span
        className={clsx(
          'text-[10px] uppercase tracking-wider px-2 py-0.5 rounded border shrink-0 w-20 text-center',
          band.text,
          band.bg,
        )}
      >
        {t(band.labelKey)}
      </span>
    </button>
  );
}

function EntityDetailDrawer({
  entity,
  onClose,
  onViewAlerts,
}: {
  entity: EntityRiskRecord;
  onClose: () => void;
  onViewAlerts?: () => void;
}) {
  const { t } = useLocale();
  const cfg = ENTITY_TYPE_CONFIG[entity.entity_type] ?? ENTITY_TYPE_CONFIG.user;
  // Pull a fresh detail record so contributions are up-to-date when the drawer
  // opens — falls back to the row data on error.
  const { data } = useSWR(
    ['entity-risk-detail', entity.entity_type, entity.entity_value],
    () => entityRiskApi.get(entity.entity_type, entity.entity_value),
    { fallbackData: entity, refreshInterval: 30000 },
  );
  const record = data ?? entity;
  const band = bandFor(record.score, record.threshold);
  const alertsHref = entityAlertsHref(record.entity_type, record.entity_value);

  return (
    <div className="fixed inset-0 z-50">
      <div
        className="absolute inset-0 bg-black/60"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside className="absolute inset-y-0 end-0 w-[480px] max-w-[90vw] overflow-y-auto border-s border-surface-border bg-gray-950">
        <header className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-surface-border bg-gray-950 px-5 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-base" aria-hidden>
                {cfg.icon}
              </span>
              <span
                className={clsx(
                  'text-xs uppercase tracking-wider',
                  cfg.tint,
                )}
              >
                {t(cfg.labelKey)}
              </span>
            </div>
            <h2 className="text-lg text-fg-primary font-medium truncate mt-1" dir="ltr">
              {record.entity_value}
            </h2>
          </div>
          <button
            onClick={onClose}
            className="text-fg-muted hover:text-fg-secondary text-xl leading-none px-2"
            aria-label={t('common.close')}
          >
            ×
          </button>
        </header>

        <div className="px-5 py-4 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className={clsx('rounded-xl px-3 py-2.5 border', band.bg)}>
              <p className="text-[10px] uppercase tracking-wider text-fg-muted">
                {t('alerts.riskScore')}
              </p>
              <p className={clsx('text-2xl font-bold', band.text)} dir="ltr">
                {Math.round(record.score)}
              </p>
              <p className="text-[10px] text-fg-muted mt-0.5">
                {t('alerts.thresholdLabel', { threshold: Math.round(record.threshold) })}
              </p>
            </div>
            <div className="rounded-xl px-3 py-2.5 border border-surface-border bg-surface-card">
              <p className="text-[10px] uppercase tracking-wider text-fg-muted">
                {t('alerts.alertsWindow')}
              </p>
              <p className="text-2xl font-bold text-fg-primary" dir="ltr">
                {record.alert_count}
              </p>
              <p className="text-[10px] text-fg-muted mt-0.5" suppressHydrationWarning>
                {t('alerts.firstSeen')}{' '}
                <span dir="ltr">
                  {formatDistanceToNow(new Date(record.first_seen), {
                    addSuffix: true,
                  })}
                </span>
              </p>
            </div>
          </div>

          {record.promoted && record.promoted_incident_id && (
            <div className="rounded-xl px-3 py-2.5 border border-red-500/30 bg-red-500/10">
              <p className="text-[10px] uppercase tracking-wider text-red-300">
                {t('alerts.promotedToIncident')}
              </p>
              <p className="text-sm font-mono text-red-200 mt-1 break-all" dir="ltr">
                {record.promoted_incident_id}
              </p>
            </div>
          )}

          {(record.hosts?.length ?? 0) > 0 && (
            <div>
              <h3 className="text-xs uppercase tracking-wider text-fg-muted mb-2">
                {t('alerts.seenOn')}
              </h3>
              <ul className="space-y-1" data-testid="entity-hosts-detail">
                {(record.hosts ?? []).map((host) => (
                  <li
                    key={host.name}
                    className="flex items-center justify-between gap-2 rounded-lg border border-surface-border bg-surface-card px-3 py-1.5 text-sm"
                  >
                    <span className="truncate font-mono text-fg-primary">{host.name}</span>
                    <span className="shrink-0 text-[11px] text-fg-muted">
                      {host.alert_count} alert{host.alert_count === 1 ? '' : 's'}
                      {host.last_seen && (
                        <span suppressHydrationWarning>
                          {' · '}
                          {formatDistanceToNow(new Date(host.last_seen), { addSuffix: true })}
                        </span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div>
            <Link
              href={alertsHref}
              onNavigate={() => {
                // If only the local tab changed, navigating to this same URL
                // cannot update useSearchParams. Otherwise let navigation
                // install the entity filters before mounting the alert grid.
                const target = new URL(alertsHref, window.location.href);
                if (target.pathname === window.location.pathname && target.search === window.location.search) {
                  onViewAlerts?.();
                }
              }}
              className="mb-3 inline-flex rounded-lg border border-blue-500/30 bg-blue-500/10 px-3 py-2 text-sm text-blue-300 hover:bg-blue-500/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400"
            >
              {t('alerts.viewEntityAlerts')}
            </Link>
            <p className="mb-3 text-xs text-fg-muted">{t('alerts.viewEntityAlertsHint')}</p>
            <h3 className="text-xs uppercase tracking-wider text-fg-muted mb-2">
              {t('alerts.contributingAlerts')}
            </h3>
            {record.contributions.length === 0 ? (
              <p className="text-sm text-fg-subtle">
                {t('alerts.noContributions')}
              </p>
            ) : (
              <ol className="space-y-1.5">
                {record.contributions.map((c) => (
                  <li
                    key={c.alert_id}
                    className="flex items-start gap-2 text-sm border border-surface-border bg-surface-card rounded-lg px-3 py-2"
                  >
                    <span
                      className={clsx(
                        'w-1.5 h-1.5 rounded-full mt-1.5 shrink-0',
                        SEVERITY_DOT[c.severity] ?? SEVERITY_DOT.info,
                      )}
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-fg-primary truncate">
                          {c.title ?? c.alert_id}
                        </span>
                        <span className="text-[10px] text-fg-muted shrink-0">
                          +{Math.round(c.raw_points)}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 mt-0.5 text-[11px] text-fg-muted">
                        {c.source && <span>{c.source}</span>}
                        {c.source && <span className="text-gray-700">·</span>}
                        {c.host && (
                          <>
                            <span className="truncate font-mono text-fg-muted">{c.host}</span>
                            <span className="text-gray-700">·</span>
                          </>
                        )}
                        <span suppressHydrationWarning>
                          {formatDistanceToNow(new Date(c.observed_at), {
                            addSuffix: true,
                          })}
                        </span>
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}

// ─── Main view ───────────────────────────────────────────────────────────────

export function EntityRiskQueue({ onViewAlerts }: { onViewAlerts?: () => void } = {}) {
  const { t } = useLocale();
  const [promotedOnly, setPromotedOnly] = useState(false);
  const [selected, setSelected] = useState<EntityRiskRecord | null>(null);

  const { data: queue, error: queueError, isLoading: queueLoading } = useSWR(
    ['entity-risk-queue', promotedOnly],
    () => entityRiskApi.queue({ limit: 50, promotedOnly }),
    {
      refreshInterval: 30000,
      fallbackData: demoFallback({ tenant_id: 'demo', entities: MOCK_ENTITIES, threshold: 80 }),
    },
  );
  const { data: stats, error: statsError } = useSWR<EntityRiskStats>(
    'entity-risk-stats',
    () => entityRiskApi.stats(),
    { refreshInterval: 30000, fallbackData: demoFallback(MOCK_ENTITY_STATS) },
  );

  // A failed request means "unknown", and every number on this panel is
  // derived from one of the two requests. The four cards used to sit above the
  // disclosure and read off sample data — "Contributing alerts 26",
  // "Alert → Incident 13.0:1" — while the banner immediately below them said
  // the rows were unavailable. Whatever the banner discloses has to cover the
  // headline numbers too, or the disclosure is decorative.
  const failure = queueError ?? statsError;
  const entities: EntityRiskRecord[] = queueError ? [] : (queue?.entities ?? []);
  const countsUnknown = !!statsError || !!queueError;
  // Fall back to the queue's threshold (from the engine config) when the
  // stats endpoint is still loading — keeps the score bars stable.
  const threshold = stats?.threshold ?? queue?.threshold ?? 80;
  const promotedCount = countsUnknown
    ? undefined
    : (stats?.promoted ?? entities.filter((e) => e.promoted).length);
  const total = countsUnknown ? undefined : (stats?.total ?? entities.length);
  const alertCount = countsUnknown
    ? undefined
    : (stats?.alert_count ?? entities.reduce((sum, e) => sum + e.alert_count, 0));

  return (
    <div className="space-y-4">
      {failure && (
        <div
          role="status"
          className="rounded-md border border-amber-500/30 bg-amber-500/5 px-4 py-2 text-xs text-amber-200"
        >
          <span className="font-semibold">{t('alerts.queueUnavailable')}</span>{' '}
          {describeQueueFailure(failure)} {t('alerts.queueCountsHidden')}
        </div>
      )}

      {/* Stats strip — anchored on the 2026 KPI bar */}
      <div className="grid grid-cols-4 gap-3">
        <div className="bg-surface-card border border-surface-border rounded-xl px-4 py-3">
          <p className="text-xs text-fg-muted">{t('alerts.activeEntities')}</p>
          <p
            className={clsx(
              'text-2xl font-bold mt-1',
              total === undefined ? 'text-fg-subtle' : 'text-fg-primary',
            )}
            dir="ltr"
          >
            {total ?? '—'}
          </p>
          <p className="text-[10px] text-fg-subtle mt-0.5">
            {total === undefined
              ? t('common.notMeasured')
              : t('alerts.thresholdPts', { threshold: Math.round(threshold) })}
          </p>
        </div>
        <div className="bg-surface-card border border-surface-border rounded-xl px-4 py-3">
          <p className="text-xs text-fg-muted">{t('alerts.promoted')}</p>
          <p
            className={clsx(
              'text-2xl font-bold mt-1',
              promotedCount === undefined ? 'text-fg-subtle' : 'text-red-400',
            )}
            dir="ltr"
          >
            {promotedCount ?? '—'}
          </p>
          <p className="text-[10px] text-fg-subtle mt-0.5">
            {promotedCount === undefined ? t('common.notMeasured') : t('alerts.entityIncidents')}
          </p>
        </div>
        <div className="bg-surface-card border border-surface-border rounded-xl px-4 py-3">
          <p className="text-xs text-fg-muted">{t('alerts.contributingAlerts')}</p>
          <p
            className={clsx(
              'text-2xl font-bold mt-1',
              alertCount === undefined ? 'text-fg-subtle' : 'text-fg-primary',
            )}
            dir="ltr"
          >
            {alertCount ?? '—'}
          </p>
          <p className="text-[10px] text-fg-subtle mt-0.5">
            {alertCount === undefined ? t('common.notMeasured') : t('alerts.decayWindow')}
          </p>
        </div>
        <RatioStat alertCount={alertCount} incidentCount={promotedCount} />
      </div>

      {/* Filters */}
      <div className="flex items-center gap-3 flex-wrap py-3 px-4 bg-surface-card border border-surface-border rounded-xl">
        <div className="flex items-center gap-1">
          <button
            onClick={() => setPromotedOnly(false)}
            className={clsx(
              'text-xs px-2.5 py-1 rounded-lg transition-colors',
              !promotedOnly
                ? 'bg-blue-600 text-white'
                : 'text-fg-muted hover:text-fg-secondary hover:bg-surface-hover/60',
            )}
          >
            {t('alerts.allEntities')}
          </button>
          <button
            onClick={() => setPromotedOnly(true)}
            className={clsx(
              'text-xs px-2.5 py-1 rounded-lg transition-colors',
              promotedOnly
                ? 'bg-red-600 text-white'
                : 'text-fg-muted hover:text-fg-secondary hover:bg-surface-hover/60',
            )}
          >
            {t('alerts.promotedOnly')}
          </button>
        </div>
        <span className="ms-auto text-xs text-fg-subtle">
          {t('alerts.shownCount', { count: entities.length })}
        </span>
      </div>

      {/* Queue */}
      <div className="bg-surface-card border border-surface-border rounded-xl overflow-hidden">
        <div className="flex items-center px-4 py-2 border-b border-surface-border bg-gray-900/80 gap-4">
          <span className="text-xs text-fg-muted flex-1">{t('alerts.colEntity')}</span>
          <span className="text-xs text-fg-muted w-32">{t('alerts.colRisk')}</span>
          <span className="text-xs text-fg-muted w-20 text-center">{t('alerts.colBand')}</span>
        </div>

        {queueError ? (
          <div className="flex flex-col items-center justify-center h-32 text-fg-muted gap-1 px-4 text-center">
            <p className="text-sm text-amber-200/80">
              {t('alerts.queueLoadFailed')}
            </p>
            <p className="text-[11px] text-fg-subtle">
              {t('alerts.queueUnknownHint')}
            </p>
          </div>
        ) : queueLoading && entities.length === 0 ? (
          <div className="flex items-center justify-center h-32">
            <div className="w-6 h-6 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : entities.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-32 text-fg-muted gap-1">
            <p className="text-sm">
              {promotedOnly
                ? t('alerts.noPromotedEntities')
                : t('alerts.noTrackedEntities')}
            </p>
            <p className="text-[11px] text-fg-subtle">
              {t('alerts.decayHint')}
            </p>
          </div>
        ) : (
          <div>
            {entities.map((record) => (
              <EntityRow
                key={`${record.entity_type}:${record.entity_value}`}
                record={record}
                onSelect={() => setSelected(record)}
              />
            ))}
          </div>
        )}
      </div>

      {selected && (
        <EntityDetailDrawer
          entity={selected}
          onClose={() => setSelected(null)}
          onViewAlerts={onViewAlerts}
        />
      )}
    </div>
  );
}
