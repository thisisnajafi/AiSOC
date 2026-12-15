'use client';

/**
 * Managed portfolio console, read from `/api/v1/mssp/portfolio`.
 *
 * This view used to be a hardcoded table of six companies — "Acme Financial",
 * "GlobalRetail Corp" — with invented alert counts, MTTD/MTTR figures, risk
 * scores, analyst headcounts and ARR. It made no API call at all, so what an
 * operator saw was the same six rows on every deployment, including their own.
 *
 * Two of those columns could not be sourced and are gone rather than nulled:
 * there is no revenue data anywhere in this product, and no analyst-allocation
 * or composite risk score either. Inventing a number is worse than omitting it;
 * a column of nulls would still imply the measurement exists.
 *
 * Nothing here falls back to sample data. First paint renders a loading state,
 * a failure renders the failure, and an empty portfolio says so — because those
 * are the three states a self-hoster with a fresh backend actually spends their
 * time in, and each is a different problem with a different fix.
 */

import { useMemo, useState } from 'react';
import useSWR from 'swr';
import { clsx } from 'clsx';
import Link from 'next/link';
import { ApiError, msspApi, type Portfolio, type PortfolioAlert, type PortfolioTenant } from '@/lib/api';
import { VirtualDataTable, type VirtualColumn } from '@aisoc/ui';
import { EmptyState, EmptyStateIcons } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { useLocale } from '@/components/i18n/LocaleProvider';

type TenantFilter = 'all' | 'critical' | 'sla' | 'no-connectors';

function matches(tenant: PortfolioTenant, filter: TenantFilter): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'critical':
      return tenant.critical_alerts > 0;
    case 'sla':
      return tenant.sla_breached_cases > 0;
    case 'no-connectors':
      return tenant.connectors.total === 0;
    default: {
      const exhaustive: never = filter;
      return exhaustive;
    }
  }
}

/** `null` means "not measured", which must never render as a confident 0. */
function formatMinutes(value: number | null): string {
  if (value === null || value === undefined) return '—';
  if (value < 60) return `${Math.round(value)}m`;
  return `${(value / 60).toFixed(1)}h`;
}

const SEVERITY_STYLES: Record<string, string> = {
  critical: 'bg-red-500/20 text-red-300',
  high: 'bg-orange-500/20 text-orange-300',
  medium: 'bg-amber-500/20 text-amber-300',
  low: 'bg-sky-500/20 text-sky-300',
  info: 'bg-gray-500/20 text-gray-300',
};

function connectorTone(tenant: PortfolioTenant): string {
  if (tenant.connectors.total === 0) return 'text-gray-500';
  if (tenant.connectors.error > 0) return 'text-red-400';
  if (tenant.connectors.stale > 0) return 'text-amber-400';
  return 'text-green-400';
}

/**
 * CSV of exactly the rows on screen, built from data already in memory.
 *
 * The button here used to raise a success toast and do nothing else. A control
 * that reports success without acting is worse than no control.
 */
function downloadCsv(rows: PortfolioTenant[]): void {
  const header = [
    'tenant',
    'slug',
    'active',
    'open_alerts',
    'critical_alerts',
    'high_alerts',
    'untriaged_alerts',
    'synthetic_alerts',
    'open_cases',
    'sla_breached_cases',
    'mttr_minutes',
    'connectors_total',
    'connectors_healthy',
    'connectors_stale',
    'connectors_error',
    'last_event_at',
  ];
  const escape = (value: string | number | boolean | null): string => {
    if (value === null || value === undefined) return '';
    const text = String(value);
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const body = rows.map((row) =>
    [
      row.name,
      row.slug,
      row.is_active,
      row.open_alerts,
      row.critical_alerts,
      row.high_alerts,
      row.untriaged_alerts,
      row.synthetic_alerts,
      row.open_cases,
      row.sla_breached_cases,
      row.mttr_minutes,
      row.connectors.total,
      row.connectors.healthy,
      row.connectors.stale,
      row.connectors.error,
      row.last_event_at,
    ]
      .map(escape)
      .join(','),
  );
  const blob = new Blob([[header.join(','), ...body].join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `portfolio-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export default function MSSPDashboardView() {
  const { t } = useLocale();
  const [filter, setFilter] = useState<TenantFilter>('all');

  const filters = useMemo(
    () =>
      [
        { key: 'all' as const, label: t('mssp.filterAll'), hint: t('mssp.filterAllHint') },
        {
          key: 'critical' as const,
          label: t('mssp.filterCritical'),
          hint: t('mssp.filterCriticalHint'),
        },
        { key: 'sla' as const, label: t('mssp.filterSla'), hint: t('mssp.filterSlaHint') },
        {
          key: 'no-connectors' as const,
          label: t('mssp.filterNoConnectors'),
          hint: t('mssp.filterNoConnectorsHint'),
        },
      ] satisfies { key: TenantFilter; label: string; hint: string }[],
    [t],
  );

  const formatTimestamp = (value: string | null): string => {
    if (!value) return t('mssp.noEventsYet');
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return '—';
    return parsed.toLocaleString();
  };

  const portfolioColumns = useMemo<VirtualColumn<PortfolioTenant>[]>(
    () => [
      {
        key: 'tenant',
        header: t('mssp.colTenant'),
        sortValue: (row) => row.name.toLowerCase(),
        accessor: (row) => (
          <span className="font-medium text-white" dir="auto">
            {row.name}
            {!row.is_active && (
              <span className="ms-2 text-xs text-gray-500">{t('mssp.inactive')}</span>
            )}
            {row.synthetic_alerts > 0 && (
              <span className="ms-2 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-amber-300">
                {t('mssp.seeded', { n: row.synthetic_alerts })}
              </span>
            )}
          </span>
        ),
      },
      {
        key: 'open_alerts',
        header: t('mssp.colOpenAlerts'),
        width: '110px',
        align: 'right',
        sortValue: (row) => row.open_alerts,
        accessor: (row) => <span className="text-gray-300">{row.open_alerts}</span>,
      },
      {
        key: 'critical',
        header: t('mssp.colCritical'),
        width: '90px',
        align: 'right',
        sortValue: (row) => row.critical_alerts,
        accessor: (row) => (
          <span
            className={clsx(
              'font-medium',
              row.critical_alerts > 0 ? 'text-red-400' : 'text-gray-500',
            )}
          >
            {row.critical_alerts}
          </span>
        ),
      },
      {
        key: 'untriaged',
        header: t('mssp.colUntriaged'),
        width: '100px',
        align: 'right',
        sortValue: (row) => row.untriaged_alerts,
        accessor: (row) => <span className="text-gray-300">{row.untriaged_alerts}</span>,
      },
      {
        key: 'open_cases',
        header: t('mssp.colOpenCases'),
        width: '110px',
        align: 'right',
        sortValue: (row) => row.open_cases,
        accessor: (row) => <span className="text-gray-300">{row.open_cases}</span>,
      },
      {
        key: 'past_sla',
        header: t('mssp.colPastSla'),
        width: '100px',
        align: 'right',
        sortValue: (row) => row.sla_breached_cases,
        accessor: (row) => (
          <span className={clsx(row.sla_breached_cases > 0 ? 'text-amber-400' : 'text-gray-500')}>
            {row.sla_breached_cases}
          </span>
        ),
      },
      {
        key: 'mttr',
        header: t('mssp.colMttr'),
        width: '90px',
        align: 'right',
        sortValue: (row) => row.mttr_minutes ?? -1,
        accessor: (row) => (
          <span className="text-gray-300">{formatMinutes(row.mttr_minutes)}</span>
        ),
      },
      {
        key: 'connectors',
        header: t('mssp.colConnectors'),
        width: '110px',
        align: 'right',
        sortValue: (row) =>
          row.connectors.total === 0 ? -1 : row.connectors.healthy / row.connectors.total,
        accessor: (row) => (
          <span className={connectorTone(row)}>
            {row.connectors.total === 0
              ? t('mssp.none')
              : `${row.connectors.healthy}/${row.connectors.total}`}
          </span>
        ),
      },
      {
        key: 'last_event',
        header: t('mssp.colLastEvent'),
        width: '180px',
        sortValue: (row) => row.last_event_at ?? '',
        accessor: (row) => (
          <span className="text-gray-400">{formatTimestamp(row.last_event_at)}</span>
        ),
      },
    ],
    [t],
  );

  // No `fallbackData`: supplying it disables SWR revalidation, so a placeholder
  // becomes what the view permanently shows rather than a first paint.
  const {
    data: portfolio,
    error: portfolioError,
    isLoading,
    mutate,
  } = useSWR<Portfolio>('mssp-portfolio', () => msspApi.getPortfolio(), { refreshInterval: 60_000 });

  const { data: alerts, error: alertsError } = useSWR<PortfolioAlert[]>('mssp-portfolio-alerts', () =>
    msspApi.listPortfolioAlerts({ limit: 25 }),
  );

  const tenants = useMemo(() => portfolio?.tenants ?? [], [portfolio]);
  const visible = useMemo(() => tenants.filter((row) => matches(row, filter)), [tenants, filter]);

  const notAMember = portfolioError instanceof ApiError && portfolioError.status === 403;

  const summaryCards = (p: Portfolio): { label: string; value: string; hint?: string }[] => {
    const s = p.summary;
    return [
      {
        label: t('mssp.summaryTenants'),
        value: String(s.tenants),
        hint: t('mssp.summaryTenantsHint', { n: s.tenants_active }),
      },
      {
        label: t('mssp.summaryOpenAlerts'),
        value: String(s.open_alerts),
        hint: t('mssp.summaryOpenAlertsHint', {
          critical: s.critical_alerts,
          high: s.high_alerts,
        }),
      },
      {
        label: t('mssp.summaryUntriaged'),
        value: String(s.untriaged_alerts),
        hint: t('mssp.summaryUntriagedHint'),
      },
      {
        label: t('mssp.summaryOpenCases'),
        value: String(s.open_cases),
        hint: t('mssp.summaryOpenCasesHint', { n: s.sla_breached_cases }),
      },
      {
        label: t('mssp.summaryMttr'),
        value: formatMinutes(s.mttr_minutes),
        hint: t('mssp.summaryMttrHint'),
      },
      {
        label: t('mssp.summaryConnectors'),
        value: `${s.connectors_healthy}/${s.connectors_total}`,
        hint:
          s.connectors_total === 0
            ? t('mssp.summaryNoneConnected')
            : t('mssp.summaryConnectorsHint', {
                stale: s.connectors_stale,
                error: s.connectors_error,
              }),
      },
    ];
  };

  const header = (
    <div>
      <h1 className="text-2xl font-bold text-white">{t('mssp.title')}</h1>
      <p className="text-gray-400 mt-1">
        {portfolio?.org_name
          ? t('mssp.subtitleOrg', { name: portfolio.org_name })
          : t('mssp.subtitleDefault')}
      </p>
    </div>
  );

  if (notAMember) {
    return (
      <div className="space-y-8 p-6 max-w-7xl mx-auto">
        {header}
        <EmptyState
          icon={EmptyStateIcons.shield}
          title={t('mssp.noTenantsTitle')}
          description={t('mssp.noTenantsHint')}
        />
      </div>
    );
  }

  if (portfolioError) {
    return (
      <div className="space-y-8 p-6 max-w-7xl mx-auto">
        {header}
        <ErrorState
          title={t('mssp.loadFailed')}
          description={t('mssp.loadFailedHint')}
          error={portfolioError}
          onRetry={() => void mutate()}
        />
      </div>
    );
  }

  if (isLoading || !portfolio) {
    return (
      <div className="space-y-8 p-6 max-w-7xl mx-auto">
        {header}
        <p className="text-sm text-gray-500" role="status">
          {t('mssp.loadingPortfolio')}
        </p>
      </div>
    );
  }

  const hasTenants = tenants.length > 0;

  return (
    <div className="space-y-8 p-6 max-w-7xl mx-auto">
      {header}

      {portfolio.summary.synthetic_alerts > 0 && (
        <p className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-4 py-2 text-sm text-amber-300">
          {t('mssp.seededBanner', { n: portfolio.summary.synthetic_alerts })}
        </p>
      )}

      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
        {summaryCards(portfolio).map((c) => (
          <div key={c.label} className="rounded-xl border border-gray-800/60 bg-gray-900/40 p-4">
            <p className="text-xs text-gray-400 uppercase tracking-wider">{c.label}</p>
            <p className="mt-1 text-2xl font-semibold text-white">{c.value}</p>
            {c.hint && <p className="mt-1 text-xs text-gray-500">{c.hint}</p>}
          </div>
        ))}
      </div>

      <section className="rounded-xl border border-gray-800/60 bg-gray-900/40 overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-800/60 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-white">{t('mssp.tenantsHeading')}</h2>
          <div className="flex items-center gap-3">
            {filters.map((f) => (
              <button
                key={f.key}
                type="button"
                title={f.hint}
                aria-pressed={filter === f.key}
                onClick={() => setFilter(f.key)}
                className={clsx(
                  'rounded-md px-2.5 py-1 text-xs font-medium transition',
                  filter === f.key ? 'bg-white/10 text-white' : 'text-gray-500 hover:text-gray-300',
                )}
              >
                {f.label}
              </button>
            ))}
            <button
              type="button"
              disabled={visible.length === 0}
              onClick={() => downloadCsv(visible)}
              className="text-sm px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-40 disabled:hover:bg-blue-600 text-white transition-colors"
            >
              {t('mssp.exportCsv')}
            </button>
          </div>
        </div>

        {!hasTenants ? (
          <EmptyState
            icon={EmptyStateIcons.shield}
            title={
              portfolio.portfolio_wide
                ? t('mssp.orgNoTenantsTitle')
                : t('mssp.grantNoTenantsTitle')
            }
            description={
              portfolio.portfolio_wide
                ? t('mssp.orgNoTenantsHint')
                : t('mssp.grantNoTenantsHint')
            }
          />
        ) : visible.length === 0 ? (
          <EmptyState
            icon={EmptyStateIcons.shield}
            title={t('mssp.noMatchTitle')}
            description={t('mssp.noMatchHint')}
            action={
              <button
                type="button"
                onClick={() => setFilter('all')}
                className="rounded-lg bg-gray-800 px-4 py-2 text-sm text-gray-200 hover:bg-gray-700 transition-colors"
              >
                {t('mssp.showAllTenants')}
              </button>
            }
          />
        ) : (
          /* UI program Phase 2: portfolio grid on the shared virtualized
             primitive — an MSSP with hundreds of children scrolls smoothly,
             every numeric column sorts, and keyboard rows come free. */
          <VirtualDataTable<PortfolioTenant>
            ariaLabel={t('mssp.tableAria')}
            columns={portfolioColumns}
            data={visible}
            rowKey={(row) => row.tenant_id}
            height={Math.min(560, Math.max(visible.length, 3) * 44 + 8)}
            showDensityToggle={visible.length > 10}
            densityLabel={t('virtualTable.density')}
            densityComfortableLabel={t('virtualTable.comfortable')}
            densityCompactLabel={t('virtualTable.compact')}
            rowsAriaTemplate={t('virtualTable.rowsAria')}
            emptyMessage={t('virtualTable.noData')}
            className="[&>div]:rounded-none [&>div]:border-0"
          />
        )}
      </section>

      <section className="rounded-xl border border-gray-800/60 bg-gray-900/40 overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-800/60">
          <h2 className="text-lg font-semibold text-white">{t('mssp.alertsHeading')}</h2>
        </div>
        {alertsError ? (
          <ErrorState
            title={t('mssp.alertsLoadFailed')}
            description={t('mssp.alertsLoadFailedHint')}
            error={alertsError}
            className="m-5"
          />
        ) : !alerts ? (
          <p className="px-5 py-6 text-sm text-gray-500" role="status">
            {t('mssp.loadingAlerts')}
          </p>
        ) : alerts.length === 0 ? (
          <EmptyState
            icon={EmptyStateIcons.alert}
            title={t('mssp.noAlertsTitle')}
            description={t('mssp.noAlertsHint')}
          />
        ) : (
          <ul className="divide-y divide-gray-800/40">
            {alerts.map((a) => (
              <li key={a.alert_id} className="px-5 py-3 flex items-center gap-4">
                <span
                  className={clsx(
                    'rounded-full px-2.5 py-0.5 text-xs font-medium capitalize shrink-0',
                    SEVERITY_STYLES[a.severity] ?? SEVERITY_STYLES.info,
                  )}
                >
                  {a.severity}
                </span>
                <Link
                  href={`/alerts/${a.alert_id}`}
                  className="text-sm text-gray-200 hover:text-white truncate"
                  dir="auto"
                >
                  {a.title}
                </Link>
                <span className="ms-auto text-xs text-gray-500 shrink-0" dir="auto">
                  {a.tenant_name}
                </span>
                <span className="text-xs text-gray-600 shrink-0">
                  {formatTimestamp(a.event_time ?? a.created_at)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
