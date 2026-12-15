'use client';

/**
 * Coverage gap advisor.
 *
 * Reads `GET /api/v1/detection/coverage` — the same endpoint behind the MITRE
 * rule heatmap and the operations panel — and ranks the tenant's own ATT&CK
 * techniques by how much enabled coverage they have.
 *
 * What this replaced: fifteen invented technique verdicts in a module-scope
 * `TECHNIQUES` array, no API call anywhere in the file, and a recommendation
 * column that asserted deployment state the component could not possibly know
 * ("Existing PowerShell & Bash rules active", "Ransomware canary files
 * active"). The four headline cards were computed from that array, so
 * "Coverage 50%" and "Critical Gaps 5" were byte-identical on every
 * deployment, and the only button raised a success toast and created nothing.
 *
 * Two things the wired version is deliberately careful about.
 *
 * The endpoint returns a cell per technique **that at least one rule
 * references**. A technique nobody has written a rule for never appears, so
 * a percentage computed over `cells` is not coverage of ATT&CK — on a tenant
 * with three rules it would read 100%. The page therefore reports the
 * fraction, names its own blind spot, and publishes no coverage score.
 *
 * And "covered" means *enabled*. A technique whose only rules are switched
 * off is the actionable case and gets its own status, because a disabled rule
 * detects exactly as much as no rule.
 */

import { useMemo, useState } from 'react';
import Link from 'next/link';
import useSWR from 'swr';
import { clsx } from 'clsx';
import { detectionApi, type DetectionCoverage, type DetectionCoverageCell } from '@/lib/api';
import { displayTactic } from '@/lib/mitreTactics';
import { EmptyState, EmptyStateIcons } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Skeleton } from '@/components/ui/Skeleton';
import { useLocale } from '@/components/i18n/LocaleProvider';

type CoverageStatus = 'covered' | 'unenforced';
type StatusFilter = CoverageStatus | 'all';

const STATUS_STYLES: Record<CoverageStatus, { bg: string; text: string; labelKey: string }> = {
  covered: { bg: 'bg-green-500/20', text: 'text-green-400', labelKey: 'coverageAdvisor.statusCovered' },
  unenforced: {
    bg: 'bg-amber-500/20',
    text: 'text-amber-400',
    labelKey: 'coverageAdvisor.statusUnenforced',
  },
};

const FILTERS: ReadonlyArray<{ id: StatusFilter; labelKey: string }> = [
  { id: 'all', labelKey: 'coverageAdvisor.filterAll' },
  { id: 'unenforced', labelKey: 'coverageAdvisor.filterUnenforced' },
  { id: 'covered', labelKey: 'coverageAdvisor.filterCovered' },
];

function statusOf(cell: DetectionCoverageCell): CoverageStatus {
  return cell.activeRules > 0 ? 'covered' : 'unenforced';
}

/** Unenforced first, then the thinnest coverage, then by id for stability. */
function ranked(cells: DetectionCoverageCell[]): DetectionCoverageCell[] {
  return [...cells].sort(
    (a, b) =>
      a.activeRules - b.activeRules ||
      b.inactiveRules - a.inactiveRules ||
      a.techniqueId.localeCompare(b.techniqueId),
  );
}

export default function CoverageAdvisorView() {
  const { t } = useLocale();
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  const { data, error, isLoading, mutate } = useSWR<DetectionCoverage>(
    'coverage-advisor',
    () => detectionApi.coverage(),
    { revalidateOnFocus: false, shouldRetryOnError: false },
  );

  const cells = useMemo(() => ranked(data?.cells ?? []), [data]);
  const visible = useMemo(
    () => (statusFilter === 'all' ? cells : cells.filter((c) => statusOf(c) === statusFilter)),
    [cells, statusFilter],
  );

  const summary = data?.summary;

  return (
    <div className="space-y-8 p-6 max-w-7xl mx-auto">
      <div>
        <h1 className="text-2xl font-bold text-white">{t('coverageAdvisor.title')}</h1>
        <p className="text-gray-400 mt-1">{t('coverageAdvisor.subtitle')}</p>
      </div>

      {isLoading && !data ? (
        <div className="space-y-4">
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-64 w-full rounded-xl" />
        </div>
      ) : error ? (
        // `ErrorState` and `EmptyState` both open at `h3`, so they need an
        // `h2` above them or the page jumps h1 → h3 and fails the axe
        // heading-order rule. The section heading is the honest one anyway:
        // these branches stand in for the gap-analysis table.
        <GapAnalysisSection>
          <ErrorState
            title={t('coverageAdvisor.unavailableTitle')}
            description={t('coverageAdvisor.unavailableDesc')}
            error={error}
            onRetry={() => {
              void mutate();
            }}
          />
        </GapAnalysisSection>
      ) : !summary || summary.techniques === 0 ? (
        <GapAnalysisSection>
          <EmptyState
            icon={EmptyStateIcons.shield}
            title={t('coverageAdvisor.emptyTitle')}
            description={t('coverageAdvisor.emptyHint')}
            action={
              <Link
                href="/detection"
                className="rounded-lg bg-gray-800 px-4 py-2 text-sm text-gray-200 hover:bg-gray-700 transition-colors"
              >
                {t('coverageAdvisor.browseRules')}
              </Link>
            }
          />
        </GapAnalysisSection>
      ) : (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <SummaryCard
              label={t('coverageAdvisor.techniquesEnabled')}
              value={`${summary.coveredTechniques} / ${summary.techniques}`}
            />
            <SummaryCard
              label={t('coverageAdvisor.unenforcedTechniques')}
              value={`${summary.techniques - summary.coveredTechniques}`}
              hint={t('coverageAdvisor.unenforcedHint')}
            />
            <SummaryCard
              label={t('coverageAdvisor.enabledRules')}
              value={summary.activeRules.toLocaleString()}
            />
            <SummaryCard
              label={t('coverageAdvisor.disabledRules')}
              value={summary.inactiveRules.toLocaleString()}
              hint={
                summary.inactiveRules > 0 ? t('coverageAdvisor.disabledHint') : undefined
              }
            />
          </div>

          <p className="text-xs text-gray-500">
            {t('coverageAdvisor.scopeNote', {
              when: data?.generatedAt ?? 'unknown',
            })}
          </p>

          <div className="rounded-xl border border-gray-800/60 bg-gray-900/40 overflow-hidden">
            <div className="px-5 py-4 border-b border-gray-800/60 flex flex-wrap items-center gap-3">
              <h2 className="text-lg font-semibold text-white flex-1 min-w-0">
                {t('coverageAdvisor.gapAnalysis')}
              </h2>
              <div className="flex gap-2">
                {FILTERS.map((f) => (
                  <button
                    key={f.id}
                    onClick={() => setStatusFilter(f.id)}
                    className={clsx(
                      'text-xs px-3 py-1 rounded-lg border transition-colors',
                      statusFilter === f.id
                        ? 'bg-blue-600/15 text-blue-300 border-blue-600/30'
                        : 'text-gray-400 border-gray-800 hover:border-gray-700',
                    )}
                    aria-pressed={statusFilter === f.id}
                  >
                    {t(f.labelKey)}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-800/60 text-start text-gray-400">
                    <th className="px-5 py-3 font-medium">{t('coverageAdvisor.colTechnique')}</th>
                    <th className="px-5 py-3 font-medium">{t('coverageAdvisor.colTactic')}</th>
                    <th className="px-5 py-3 font-medium text-center">
                      {t('coverageAdvisor.colEnabled')}
                    </th>
                    <th className="px-5 py-3 font-medium text-center">
                      {t('coverageAdvisor.colDisabled')}
                    </th>
                    <th className="px-5 py-3 font-medium text-center">
                      {t('coverageAdvisor.colStatus')}
                    </th>
                    <th className="px-5 py-3 font-medium">{t('coverageAdvisor.colNext')}</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-0">
                        <EmptyState
                          icon={EmptyStateIcons.shield}
                          title={t('coverageAdvisor.noMatchTitle')}
                          description={t('coverageAdvisor.noMatchHint')}
                          action={
                            <button
                              type="button"
                              onClick={() => setStatusFilter('all')}
                              className="rounded-lg bg-gray-800 px-4 py-2 text-sm text-gray-200 hover:bg-gray-700 transition-colors"
                            >
                              {t('coverageAdvisor.showAll')}
                            </button>
                          }
                        />
                      </td>
                    </tr>
                  ) : (
                    visible.map((cell) => <CoverageRow key={cell.techniqueId} cell={cell} />)
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function GapAnalysisSection({ children }: { children: React.ReactNode }) {
  const { t } = useLocale();
  return (
    <section aria-labelledby="coverage-gap-analysis">
      <h2 id="coverage-gap-analysis" className="sr-only">
        {t('coverageAdvisor.gapAnalysis')}
      </h2>
      {children}
    </section>
  );
}

function SummaryCard({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-gray-800/60 bg-gray-900/40 p-4">
      <p className="text-xs text-gray-400 uppercase tracking-wider">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-white">{value}</p>
      {hint && <p className="mt-0.5 text-[11px] text-gray-500">{hint}</p>}
    </div>
  );
}

function CoverageRow({ cell }: { cell: DetectionCoverageCell }) {
  const { t } = useLocale();
  const status = statusOf(cell);
  const style = STATUS_STYLES[status];

  return (
    <tr className="border-b border-gray-800/40 hover:bg-gray-800/30 transition-colors">
      <td className="px-5 py-3 font-mono text-xs">
        <a
          href={`https://attack.mitre.org/techniques/${cell.techniqueId.replace('.', '/')}/`}
          target="_blank"
          rel="noreferrer"
          className="text-blue-400 hover:text-blue-300"
        >
          {cell.techniqueId}
        </a>
        {cell.techniqueName && <span className="ms-2 text-gray-300">{cell.techniqueName}</span>}
      </td>
      <td className="px-5 py-3 text-gray-300">
        {displayTactic(cell.tactic, cell.techniqueId) ?? 'unmapped'}
      </td>
      <td className="px-5 py-3 text-center text-gray-200">{cell.activeRules}</td>
      <td className="px-5 py-3 text-center text-gray-200">{cell.inactiveRules}</td>
      <td className="px-5 py-3 text-center">
        <span
          className={clsx(
            'inline-block px-2.5 py-0.5 rounded-full text-xs font-medium',
            style.bg,
            style.text,
          )}
        >
          {t(style.labelKey)}
        </span>
      </td>
      <td className="px-5 py-3 text-gray-400">
        {status === 'unenforced' ? (
          // A real navigation to the rules that exist and are switched off,
          // rather than the success toast that used to claim a draft rule had
          // been created and created nothing.
          <Link
            href={`/detection?technique=${encodeURIComponent(cell.techniqueId)}`}
            className="text-xs text-blue-400 hover:text-blue-300 underline underline-offset-2"
          >
            {cell.inactiveRules === 1
              ? t('coverageAdvisor.enableRulesOne', { n: String(cell.inactiveRules) })
              : t('coverageAdvisor.enableRulesMany', { n: String(cell.inactiveRules) })}
          </Link>
        ) : (
          <span className="text-xs text-gray-500">{t('coverageAdvisor.nothingToDo')}</span>
        )}
      </td>
    </tr>
  );
}
