'use client';

import { useMemo, useState } from 'react';
import { clsx } from 'clsx';
import { VirtualDataTable, type VirtualColumn } from '@aisoc/ui';
import { EmptyState, EmptyStateIcons } from '@/components/ui/EmptyState';
import { canUseDemoData } from '@/lib/demoFallback';
import { useLocale } from '@/components/i18n/LocaleProvider';

type RiskLevel = 'critical' | 'high' | 'medium' | 'low' | 'info';
type AssetType = 'domain' | 'ip' | 'cert' | 'subdomain' | 'service';

interface Asset {
  id: string;
  asset: string;
  type: AssetType;
  status: 'healthy' | 'warning' | 'critical';
  risk: RiskLevel;
  lastSeen: string;
}

interface Certificate {
  id: string;
  domain: string;
  issuer: string;
  expiryDate: string;
  daysRemaining: number;
  status: 'valid' | 'expiring' | 'expired';
}

const RISK_CLASS: Record<RiskLevel, string> = {
  critical: 'text-red-400 bg-red-500/10 border-red-500/20',
  high: 'text-orange-400 bg-orange-500/10 border-orange-500/20',
  medium: 'text-yellow-400 bg-yellow-500/10 border-yellow-500/20',
  low: 'text-blue-400 bg-blue-500/10 border-blue-500/20',
  info: 'text-gray-400 bg-gray-500/10 border-gray-500/20',
};

const STATUS_COLOR: Record<Asset['status'], string> = {
  healthy: 'text-green-400 bg-green-500/10 border-green-500/20',
  warning: 'text-amber-400 bg-amber-500/10 border-amber-500/20',
  critical: 'text-red-400 bg-red-500/10 border-red-500/20',
};

const CERT_STATUS_COLOR: Record<Certificate['status'], string> = {
  valid: 'text-green-400 bg-green-500/10 border-green-500/20',
  expiring: 'text-amber-400 bg-amber-500/10 border-amber-500/20',
  expired: 'text-red-400 bg-red-500/10 border-red-500/20',
};

const MOCK_ASSETS: Asset[] = [
  { id: 'a1', asset: 'corp.example.com', type: 'domain', status: 'healthy', risk: 'low', lastSeen: '2 min ago' },
  { id: 'a2', asset: 'api.corp.example.com', type: 'subdomain', status: 'warning', risk: 'medium', lastSeen: '5 min ago' },
  { id: 'a3', asset: '203.0.113.42', type: 'ip', status: 'critical', risk: 'critical', lastSeen: '1 min ago' },
  { id: 'a4', asset: 'staging.example.com', type: 'subdomain', status: 'warning', risk: 'high', lastSeen: '12 min ago' },
  { id: 'a5', asset: 'mail.corp.example.com', type: 'service', status: 'healthy', risk: 'low', lastSeen: '3 min ago' },
  { id: 'a6', asset: '198.51.100.17', type: 'ip', status: 'healthy', risk: 'info', lastSeen: '8 min ago' },
  { id: 'a7', asset: 'dev.internal.example.com', type: 'subdomain', status: 'critical', risk: 'high', lastSeen: '1 min ago' },
  { id: 'a8', asset: 'vpn.corp.example.com', type: 'service', status: 'healthy', risk: 'medium', lastSeen: '4 min ago' },
  { id: 'a9', asset: 'cdn.example.com', type: 'domain', status: 'healthy', risk: 'low', lastSeen: '6 min ago' },
  { id: 'a10', asset: '192.0.2.88', type: 'ip', status: 'warning', risk: 'medium', lastSeen: '15 min ago' },
];

const MOCK_CERTIFICATES: Certificate[] = [
  { id: 'c1', domain: 'corp.example.com', issuer: "Let's Encrypt", expiryDate: '2026-08-14', daysRemaining: 99, status: 'valid' },
  { id: 'c2', domain: 'api.corp.example.com', issuer: 'DigiCert', expiryDate: '2026-05-21', daysRemaining: 14, status: 'expiring' },
  { id: 'c3', domain: 'staging.example.com', issuer: "Let's Encrypt", expiryDate: '2026-05-03', daysRemaining: -4, status: 'expired' },
  { id: 'c4', domain: 'mail.corp.example.com', issuer: 'Sectigo', expiryDate: '2027-01-10', daysRemaining: 248, status: 'valid' },
  { id: 'c5', domain: 'vpn.corp.example.com', issuer: 'DigiCert', expiryDate: '2026-06-01', daysRemaining: 25, status: 'expiring' },
  { id: 'c6', domain: 'dev.internal.example.com', issuer: 'Self-Signed', expiryDate: '2026-05-09', daysRemaining: 2, status: 'expiring' },
];

const SUMMARY = {
  totalAssets: MOCK_ASSETS.length,
  exposedServices: MOCK_ASSETS.filter((a) => a.status === 'critical' || a.status === 'warning').length,
  certIssues: MOCK_CERTIFICATES.filter((c) => c.status !== 'valid').length,
  riskScore: 72,
};

const RISK_ORDER: Record<RiskLevel, number> = { critical: 4, high: 3, medium: 2, low: 1, info: 0 };

/**
 * Honest state for a surface that has no backend yet.
 *
 * This view rendered fabricated domain data unconditionally and made no API
 * call, so there was no request to fail — the fiction was the only thing it
 * ever showed. Presenting it as tenant state is worse than showing nothing,
 * because an operator cannot tell it apart from a real inventory.
 */
function NotYetWired({ title, description }: { title: string; description: string }) {
  const { t } = useLocale();
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-gray-100">{title}</h1>
      </div>
      <div className="rounded-lg border border-gray-800 bg-gray-950/40 p-8 text-center">
        <p className="text-sm font-medium text-gray-300">{t('easm.notAvailable')}</p>
        <p className="mx-auto mt-2 max-w-lg text-sm text-gray-500">{description}</p>
      </div>
    </div>
  );
}

export function EASMView() {
  const { t } = useLocale();
  const [assetFilter, setAssetFilter] = useState<Asset['status'] | 'all'>('all');

  const typeLabels: Record<AssetType, string> = useMemo(
    () => ({
      domain: t('easm.typeDomain'),
      ip: t('easm.typeIp'),
      cert: t('easm.typeCert'),
      subdomain: t('easm.typeSubdomain'),
      service: t('easm.typeService'),
    }),
    [t],
  );

  const statusLabels: Record<Asset['status'], string> = useMemo(
    () => ({
      healthy: t('easm.statusHealthy'),
      warning: t('easm.statusWarning'),
      critical: t('easm.statusCritical'),
    }),
    [t],
  );

  const certStatusLabels: Record<Certificate['status'], string> = useMemo(
    () => ({
      valid: t('easm.certValid'),
      expiring: t('easm.certExpiring'),
      expired: t('easm.certExpired'),
    }),
    [t],
  );

  const assetColumns: VirtualColumn<Asset>[] = useMemo(
    () => [
      {
        key: 'asset',
        header: t('easm.colAsset'),
        sortValue: (a) => a.asset,
        accessor: (a) => (
          <span className="font-mono text-xs text-gray-200" dir="ltr">
            {a.asset}
          </span>
        ),
      },
      {
        key: 'type',
        header: t('easm.colType'),
        width: '130px',
        sortValue: (a) => a.type,
        accessor: (a) => <span className="text-xs text-gray-400">{typeLabels[a.type]}</span>,
      },
      {
        key: 'status',
        header: t('easm.colStatus'),
        width: '120px',
        sortValue: (a) => a.status,
        accessor: (a) => (
          <span className={clsx('rounded border px-2 py-0.5 text-xs font-medium', STATUS_COLOR[a.status])}>
            {statusLabels[a.status]}
          </span>
        ),
      },
      {
        key: 'risk',
        header: t('easm.colRisk'),
        width: '110px',
        sortValue: (a) => RISK_ORDER[a.risk],
        accessor: (a) => (
          <span className={clsx('rounded border px-2 py-0.5 text-xs font-medium', RISK_CLASS[a.risk])}>
            {t(`severity.${a.risk}`)}
          </span>
        ),
      },
      {
        key: 'lastSeen',
        header: t('easm.colLastSeen'),
        width: '120px',
        accessor: (a) => (
          <span className="text-xs text-gray-500" dir="auto">
            {a.lastSeen}
          </span>
        ),
      },
    ],
    [t, typeLabels, statusLabels],
  );

  const certColumns: VirtualColumn<Certificate>[] = useMemo(
    () => [
      {
        key: 'domain',
        header: t('easm.colDomain'),
        sortValue: (c) => c.domain,
        accessor: (c) => (
          <span className="font-mono text-xs text-gray-200" dir="ltr">
            {c.domain}
          </span>
        ),
      },
      {
        key: 'issuer',
        header: t('easm.colIssuer'),
        width: '150px',
        sortValue: (c) => c.issuer,
        accessor: (c) => (
          <span className="text-xs text-gray-400" dir="auto">
            {c.issuer}
          </span>
        ),
      },
      {
        key: 'expiry',
        header: t('easm.colExpiry'),
        width: '130px',
        sortValue: (c) => c.expiryDate,
        accessor: (c) => (
          <span className="text-xs text-gray-400" dir="ltr">
            {c.expiryDate}
          </span>
        ),
      },
      {
        key: 'remaining',
        header: t('easm.colDaysRemaining'),
        width: '150px',
        sortValue: (c) => c.daysRemaining,
        accessor: (c) => (
          <span
            className={clsx(
              'text-xs font-medium',
              c.daysRemaining <= 0 ? 'text-red-400' : c.daysRemaining <= 30 ? 'text-amber-400' : 'text-green-400',
            )}
            dir="ltr"
          >
            {c.daysRemaining <= 0
              ? t('easm.daysOverdue', { n: Math.abs(c.daysRemaining) })
              : `${c.daysRemaining}d`}
          </span>
        ),
      },
      {
        key: 'status',
        header: t('easm.colStatus'),
        width: '110px',
        sortValue: (c) => c.status,
        accessor: (c) => (
          <span className={clsx('rounded border px-2 py-0.5 text-xs font-medium', CERT_STATUS_COLOR[c.status])}>
            {certStatusLabels[c.status]}
          </span>
        ),
      },
    ],
    [t, certStatusLabels],
  );

  // No discovery backend exists for this surface yet, so everything below is
  // seeded sample data. It stays in the hosted demo and is withheld elsewhere
  // rather than being presented as a real external attack surface — an
  // operator reading "riskScore 72" over invented assets would draw
  // conclusions about exposure they do not have.
  if (!canUseDemoData()) {
    return (
      <NotYetWired
        title={t('easm.title')}
        description={t('easm.notWiredDesc')}
      />
    );
  }

  const filteredAssets = assetFilter === 'all'
    ? MOCK_ASSETS
    : MOCK_ASSETS.filter((a) => a.status === assetFilter);

  const filterLabel: Record<'all' | Asset['status'], string> = {
    all: t('easm.filterAll'),
    healthy: t('easm.filterHealthy'),
    warning: t('easm.filterWarning'),
    critical: t('easm.filterCritical'),
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-xl font-semibold text-gray-100">{t('easm.title')}</h1>
        <p className="text-sm text-gray-500 mt-0.5">{t('easm.subtitle')}</p>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-4 gap-3">
        {[
          { key: 'total', label: t('easm.totalAssets'), value: SUMMARY.totalAssets, color: 'text-blue-400' },
          { key: 'exposed', label: t('easm.exposedServices'), value: SUMMARY.exposedServices, color: 'text-amber-400' },
          { key: 'certs', label: t('easm.certIssues'), value: SUMMARY.certIssues, color: 'text-red-400' },
          {
            key: 'risk',
            label: t('easm.riskScore'),
            value: `${SUMMARY.riskScore}/100`,
            color: SUMMARY.riskScore >= 70 ? 'text-amber-400' : 'text-green-400',
          },
        ].map((card) => (
          <div key={card.key} className="bg-gray-900/60 border border-gray-800/60 rounded-xl p-4">
            <p className={clsx('text-2xl font-bold', card.color)} dir="ltr">
              {card.value}
            </p>
            <p className="text-xs text-gray-500 mt-0.5">{card.label}</p>
          </div>
        ))}
      </div>

      {/* Asset Discovery Table */}
      <div className="bg-gray-900/60 border border-gray-800/60 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-800/60 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-gray-200">{t('easm.assetDiscovery')}</h2>
            <p className="text-xs text-gray-500 mt-0.5">
              {t('easm.assetsFound', { n: String(filteredAssets.length) })}
            </p>
          </div>
          <div className="flex gap-2">
            {(['all', 'healthy', 'warning', 'critical'] as const).map((f) => (
              <button
                key={f}
                onClick={() => setAssetFilter(f)}
                className={clsx(
                  'text-xs px-3 py-1 rounded-lg border transition-colors',
                  assetFilter === f
                    ? 'bg-blue-600/15 text-blue-300 border-blue-600/30'
                    : 'text-gray-400 border-gray-800 hover:border-gray-700'
                )}
              >
                {filterLabel[f]}
              </button>
            ))}
          </div>
        </div>
        {/* UI program Phase 2: the shared virtualized grid replaces the
            hand-rolled table — sortable where a value is comparable,
            keyboard-walkable, density-tokened. */}
        {filteredAssets.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={EmptyStateIcons.shield}
              title={t('easm.noAssetsTitle')}
              description={t('easm.noAssetsHint')}
              action={
                <button
                  type="button"
                  onClick={() => setAssetFilter('all')}
                  className="rounded-lg bg-gray-800 px-4 py-2 text-sm text-gray-200 hover:bg-gray-700 transition-colors"
                >
                  {t('easm.showAllAssets')}
                </button>
              }
            />
          </div>
        ) : (
          <VirtualDataTable<Asset>
            ariaLabel={t('easm.assetDiscovery')}
            columns={assetColumns}
            data={filteredAssets}
            rowKey={(asset) => asset.id}
            height={Math.min(480, Math.max(filteredAssets.length, 3) * 44 + 8)}
            className="[&>div]:rounded-none [&>div]:border-0"
          />
        )}
      </div>

      {/* Certificate Monitor */}
      <div className="bg-gray-900/60 border border-gray-800/60 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-800/60">
          <h2 className="text-sm font-semibold text-gray-200">{t('easm.certMonitor')}</h2>
          <p className="text-xs text-gray-500 mt-0.5">{t('easm.certMonitorHint')}</p>
        </div>
        <VirtualDataTable<Certificate>
          ariaLabel={t('easm.certMonitor')}
          columns={certColumns}
          data={MOCK_CERTIFICATES}
          rowKey={(cert) => cert.id}
          height={Math.min(360, Math.max(MOCK_CERTIFICATES.length, 3) * 44 + 8)}
          className="[&>div]:rounded-none [&>div]:border-0"
        />
      </div>
    </div>
  );
}
