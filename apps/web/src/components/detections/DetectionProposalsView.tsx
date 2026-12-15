'use client';

// Wave 2 — w2-dac. Lightweight queue for the detection-as-code lifecycle:
// propose → review (comment / attach eval report) → eval-gated → promote.
// Backend at /api/v1/detection-proposals enforces the ≥ 1pp MITRE
// regression gate against the active baseline; this UI is a thin operator
// surface for that pipeline.

import { useState } from 'react';
import Link from 'next/link';
import useSWR from 'swr';
import { clsx } from 'clsx';
import { formatDistanceToNow } from 'date-fns';
import toast from 'react-hot-toast';
import {
  detectionProposalsApi,
  type DetectionProposal,
  type DetectionProposalStatus,
} from '@/lib/api';
import { Skeleton } from '@/components/ui/Skeleton';
import { ErrorState } from '@/components/ui/ErrorState';
import { EmptyState } from '@/components/ui/EmptyState';
import { useLocale } from '@/components/i18n/LocaleProvider';

const STATUS_TONE: Record<DetectionProposalStatus, string> = {
  proposed: 'bg-gray-700/40 text-gray-200',
  in_review: 'bg-blue-500/20 text-blue-200',
  eval_passed: 'bg-emerald-500/20 text-emerald-200',
  eval_failed: 'bg-red-500/20 text-red-200',
  approved: 'bg-emerald-500/20 text-emerald-200',
  rejected: 'bg-red-500/20 text-red-200',
  promoted: 'bg-violet-500/20 text-violet-200',
};

function statusLabel(
  status: DetectionProposalStatus,
  t: (key: string) => string,
): string {
  switch (status) {
    case 'proposed':
      return t('detectionProposals.statusProposed');
    case 'in_review':
      return t('detectionProposals.statusInReview');
    case 'eval_passed':
      return t('detectionProposals.statusEvalPassed');
    case 'eval_failed':
      return t('detectionProposals.statusEvalFailed');
    case 'approved':
      return t('detectionProposals.statusApproved');
    case 'rejected':
      return t('detectionProposals.statusRejected');
    case 'promoted':
      return t('detectionProposals.statusPromoted');
    default:
      return status;
  }
}

function fmtPct(n?: number): string {
  if (n === undefined || n === null || Number.isNaN(n)) return '—';
  return `${(n * 100).toFixed(1)}%`;
}

/**
 * The loop, measured (depth 3.7). Each tile renders its figure only when
 * its denominator exists; otherwise it says "not measured" with the
 * backend's reason — a 0.0% acceptance over zero decisions would read as
 * "everything was rejected".
 */
function ProposalMetricsStrip() {
  const { t } = useLocale();
  const { data, error } = useSWR('detection-proposal-metrics', () =>
    detectionProposalsApi.metrics(),
  );
  if (error) {
    return (
      <div className="rounded-lg border border-gray-800 bg-gray-900/40 px-4 py-3 text-xs text-gray-500">
        {t('detectionProposals.metricsUnavailable', {
          error: String((error as Error).message ?? error),
        })}
      </div>
    );
  }
  if (!data) return <Skeleton className="h-16 w-full" />;

  const acc = data.acceptance;
  const lat = data.decision_latency_hours;
  const noise = data.backtest_noise;
  const notMeasured = t('detectionProposals.notMeasured');

  const tile = (label: string, value: string, sub: string) => (
    <div className="flex-1 min-w-[160px] rounded-lg border border-gray-800 bg-gray-900/40 px-4 py-3">
      <div className="text-[11px] uppercase tracking-wide text-gray-500">{label}</div>
      <div className="mt-0.5 text-lg font-semibold text-gray-100" dir="auto">
        {value}
      </div>
      <div className="text-[11px] text-gray-500" dir="auto">
        {sub}
      </div>
    </div>
  );

  return (
    <div className="flex flex-wrap gap-3" data-testid="proposal-metrics">
      {tile(
        t('detectionProposals.metricAcceptance'),
        acc.rate === null ? notMeasured : fmtPct(acc.rate),
        acc.rate === null
          ? acc.not_measured ?? ''
          : t('detectionProposals.acceptedDecided', {
              accepted: acc.accepted,
              decided: acc.decided,
            }),
      )}
      {tile(
        t('detectionProposals.metricDecisionLatency'),
        lat.median === null ? notMeasured : t('detectionProposals.medianHours', { n: lat.median }),
        lat.median === null
          ? lat.not_measured ?? ''
          : t('detectionProposals.p90Over', { p90: lat.p90 ?? '', decided: lat.decided }),
      )}
      {tile(
        t('detectionProposals.metricBacktestNoise'),
        noise.median_hit_rate === null ? notMeasured : fmtPct(noise.median_hit_rate),
        noise.median_hit_rate === null
          ? noise.not_measured ?? ''
          : t('detectionProposals.backtestSummary', {
              max: fmtPct(noise.max_hit_rate ?? undefined),
              n: noise.proposals_with_backtest,
            }),
      )}
      {tile(
        t('detectionProposals.metricGapToProposal'),
        notMeasured,
        data.gap_to_proposal.not_measured,
      )}
    </div>
  );
}

/**
 * Ranked coverage gaps — the reason to start a proposal, surfaced where
 * proposals are made. Read-only by design: ranking a gap and drafting a
 * rule are different authorities.
 */
function CoverageGapsPanel() {
  const { t } = useLocale();
  const { data, error } = useSWR('detection-coverage-gaps', () =>
    detectionProposalsApi.coverageGaps(8),
  );
  if (error) {
    return (
      <div className="rounded-lg border border-gray-800 bg-gray-900/40 px-4 py-3 text-xs text-gray-500">
        {t('detectionProposals.gapsUnavailable', {
          error: String((error as Error).message ?? error),
        })}
      </div>
    );
  }
  if (!data) return <Skeleton className="h-20 w-full" />;

  const gapsRankedLabel =
    data.total_gaps === 1 && data.connected_connectors.length === 1
      ? t('detectionProposals.gapsRankedOne', {
          gaps: data.total_gaps,
          sources: data.connected_connectors.length,
        })
      : t('detectionProposals.gapsRanked', {
          gaps: data.total_gaps,
          sources: data.connected_connectors.length,
        });

  return (
    <div
      className="rounded-lg border border-gray-800 bg-gray-900/40 px-4 py-3"
      data-testid="coverage-gaps"
    >
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-medium text-gray-200">
          {t('detectionProposals.gapsTitle')}
        </h2>
        <span className="text-[11px] text-gray-500">{gapsRankedLabel}</span>
      </div>
      {data.gaps.length === 0 ? (
        <p className="mt-2 text-xs text-gray-500" dir="auto">
          {data.note}
        </p>
      ) : (
        <ul className="mt-2 divide-y divide-gray-800/60">
          {data.gaps.map((g) => (
            <li
              key={`${g.connector_id}:${g.family}:${g.kind}`}
              className="flex items-start gap-3 py-2"
            >
              <span
                className="mt-0.5 rounded bg-gray-800 px-1.5 py-0.5 text-[10px] text-gray-300"
                dir="ltr"
              >
                {g.product}
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-sm text-gray-200" dir="auto">
                  {g.family}
                </div>
                <div className="text-[11px] text-gray-500" dir="auto">
                  {g.reason}
                </div>
              </div>
              <Link
                href="/detection/new"
                className="shrink-0 rounded border border-blue-800 px-2 py-1 text-[11px] text-blue-300 hover:bg-blue-900/30"
                title={t('detectionProposals.openRuleEditorTitle', {
                  product: g.product,
                  family: g.family,
                })}
              >
                {t('detectionProposals.openRuleEditor')}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function DetectionProposalsView() {
  const { t } = useLocale();
  const [filter, setFilter] = useState<DetectionProposalStatus | 'all'>('all');

  const { data, error, isLoading, mutate } = useSWR(
    ['detection-proposals', filter],
    () =>
      detectionProposalsApi.list(
        filter === 'all' ? undefined : { status: filter },
      ),
  );

  const proposals = data ?? [];

  /**
   * Run the candidate rule against its own fixtures.
   *
   * `/decide` with `approve` answers HTTP 412 unless `eval_result
   * .candidate_rule` exists, and `/evaluate-rule` is the only thing that
   * writes it. The console had no caller for that route, so Approve could
   * not succeed from the UI at all — the button rendered, the request
   * went out, and the operator got a precondition failure naming a gate
   * they had no way to run.
   */
  const evaluateRule = async (p: DetectionProposal) => {
    const positives = (p.positive_fixtures ?? []) as Array<Record<string, unknown>>;
    const negatives = (p.negative_fixtures ?? []) as Array<Record<string, unknown>>;
    if (positives.length === 0) {
      toast.error(t('detectionProposals.toastNoFixtures'));
      return false;
    }
    try {
      await detectionProposalsApi.evaluateRule(p.id, {
        positive_fixtures: positives,
        negative_fixtures: negatives,
      });
      return true;
    } catch (err) {
      console.warn('Candidate-rule evaluation failed', err);
      toast.error(t('detectionProposals.toastEvalFailed'));
      return false;
    }
  };

  const decide = async (
    p: DetectionProposal,
    decision: 'approve' | 'reject',
  ) => {
    // Approval requires the fixture gate; rejection does not, because
    // refusing a rule needs no proof that it works.
    if (decision === 'approve' && !p.eval_result?.candidate_rule) {
      const passed = await evaluateRule(p);
      if (!passed) return;
    }
    try {
      await detectionProposalsApi.decide(p.id, { decision });
      toast.success(
        decision === 'approve'
          ? t('detectionProposals.toastApproved')
          : t('detectionProposals.toastRejected'),
      );
      mutate();
    } catch (err) {
      console.warn(`Decide ${decision} failed`, err);
      toast.error(t('detectionProposals.toastDecideFailed', { decision }));
    }
  };

  const promote = async (p: DetectionProposal) => {
    try {
      const result = await detectionProposalsApi.promote(p.id);
      // WS-B4: git PR path — Author: Beenu - beenu@cyble.com
      // If a GitHub PR was created, surface the URL in the success toast so
      // the operator can jump directly to the PR without hunting for it.
      if (result?.github_pr_url) {
        toast.success(
          <span>
            {t('detectionProposals.toastPromotedPr')}{' '}
            <a
              href={result.github_pr_url}
              target="_blank"
              rel="noopener noreferrer"
              className="underline"
            >
              {t('detectionProposals.openPr')}
            </a>
          </span>,
        );
      } else {
        toast.success(t('detectionProposals.toastPromoted'));
      }
      mutate();
    } catch (err) {
      console.warn('Promote failed', err);
      toast.error(t('detectionProposals.toastPromoteBlocked'));
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-gray-100">
            {t('detectionProposals.title')}
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-gray-500">
            {t('detectionProposals.subtitleLead')}{' '}
            <code className="rounded bg-gray-800 px-1 py-0.5 text-xs text-gray-300">
              run_evals.py
            </code>{' '}
            {t('detectionProposals.subtitleTail')}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/detection"
            className="rounded-md border border-gray-800 px-3 py-2 text-sm text-gray-300 hover:bg-gray-800"
          >
            {t('detectionProposals.activeRules')}
          </Link>
        </div>
      </div>

      <ProposalMetricsStrip />

      <CoverageGapsPanel />

      <div className="flex flex-wrap gap-2">
        {(['all', ...(Object.keys(STATUS_TONE) as DetectionProposalStatus[])] as Array<
          DetectionProposalStatus | 'all'
        >).map((opt) => (
          <button
            key={opt}
            onClick={() => setFilter(opt)}
            className={clsx(
              'rounded-md border px-3 py-1.5 text-xs transition-colors',
              filter === opt
                ? 'border-blue-500/40 bg-blue-500/10 text-blue-200'
                : 'border-gray-800 text-gray-400 hover:bg-gray-800/50',
            )}
          >
            {opt === 'all'
              ? t('detectionProposals.filterAll')
              : statusLabel(opt, t)}
          </button>
        ))}
      </div>

      {isLoading ? (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-28 w-full" />
          ))}
        </div>
      ) : error ? (
        <ErrorState
          title={t('detectionProposals.loadFailed')}
          description={t('detectionProposals.loadFailedHint')}
          error={error}
          onRetry={() => mutate()}
        />
      ) : proposals.length === 0 ? (
        <EmptyState
          title={t('detectionProposals.emptyTitle')}
          description={t('detectionProposals.emptyHint')}
        />
      ) : (
        <ul className="space-y-3">
          {proposals.map((p) => (
            <li
              key={p.id}
              className="rounded-lg border border-gray-800 bg-gray-900/40 p-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={clsx(
                        'rounded px-2 py-0.5 text-[11px] font-medium uppercase tracking-wide',
                        STATUS_TONE[p.status],
                      )}
                    >
                      {statusLabel(p.status, t)}
                    </span>
                    <h3 className="truncate text-base font-medium text-gray-100">
                      {p.name}
                    </h3>
                    <span className="text-xs text-gray-500">
                      {p.rule_language.toUpperCase()} · {p.severity}
                    </span>
                  </div>
                  {p.description && (
                    <p className="mt-1 text-sm text-gray-400">
                      {p.description}
                    </p>
                  )}
                  <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-gray-500">
                    <span suppressHydrationWarning>
                      {t('detectionProposals.updated')}{' '}
                      {formatDistanceToNow(new Date(p.updated_at), {
                        addSuffix: true,
                      })}
                    </span>
                    {p.mitre_techniques?.length > 0 && (
                      <span>MITRE: {p.mitre_techniques.join(', ')}</span>
                    )}
                  </div>
                  {p.eval_result && 'candidate' in p.eval_result && (
                    <div className="mt-3 grid grid-cols-2 gap-3 rounded-md border border-gray-800 bg-gray-950/60 p-3 text-xs sm:grid-cols-4">
                      <div>
                        <div className="text-gray-500">
                          {t('detectionProposals.candidateMitre')}
                        </div>
                        <div className="font-mono text-gray-200">
                          {fmtPct(p.eval_result.candidate?.mitre_accuracy)}
                        </div>
                      </div>
                      <div>
                        <div className="text-gray-500">
                          {t('detectionProposals.baselineMitre')}
                        </div>
                        <div className="font-mono text-gray-200">
                          {fmtPct(p.eval_result.baseline?.mitre_accuracy)}
                        </div>
                      </div>
                      <div>
                        <div className="text-gray-500">
                          {t('detectionProposals.regression')}
                        </div>
                        <div
                          className={clsx(
                            'font-mono',
                            p.eval_result.regressed
                              ? 'text-red-300'
                              : 'text-emerald-300',
                          )}
                        >
                          {p.eval_result.drop_pp !== undefined
                            ? `${(p.eval_result.drop_pp * 100).toFixed(2)}pp`
                            : '—'}
                        </div>
                      </div>
                      <div>
                        <div className="text-gray-500">
                          {t('detectionProposals.gate')}
                        </div>
                        <div
                          className={clsx(
                            'font-medium',
                            p.eval_result.passed
                              ? 'text-emerald-300'
                              : 'text-red-300',
                          )}
                        >
                          {p.eval_result.passed
                            ? t('detectionProposals.gatePass')
                            : t('detectionProposals.gateFail')}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
                <div className="flex shrink-0 flex-col gap-2">
                  {p.status === 'eval_passed' || p.status === 'in_review' ? (
                    <>
                      <button
                        onClick={() => decide(p, 'approve')}
                        className="rounded-md bg-emerald-500/20 px-3 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-500/30"
                      >
                        {t('detectionProposals.approve')}
                      </button>
                      <button
                        onClick={() => decide(p, 'reject')}
                        className="rounded-md border border-red-500/40 px-3 py-1.5 text-xs text-red-300 hover:bg-red-500/10"
                      >
                        {t('detectionProposals.reject')}
                      </button>
                    </>
                  ) : null}
                  {p.status === 'approved' && (
                    <button
                      onClick={() => promote(p)}
                      className="rounded-md bg-violet-500/20 px-3 py-1.5 text-xs font-medium text-violet-200 hover:bg-violet-500/30"
                    >
                      {t('detectionProposals.promote')}
                    </button>
                  )}
                  {/* WS-B4: git PR path — Author: Beenu - beenu@cyble.com
                      For already-promoted proposals that have an associated GitHub PR,
                      surface a direct link in the card footer so operators don't need
                      to re-trigger promotion to find the PR. */}
                  {p.github_pr_url && (
                    <a
                      href={p.github_pr_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-md bg-sky-500/10 px-3 py-1.5 text-xs font-medium text-sky-300 hover:bg-sky-500/20"
                    >
                      <svg
                        className="h-3.5 w-3.5"
                        viewBox="0 0 16 16"
                        fill="currentColor"
                        aria-hidden="true"
                      >
                        <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
                      </svg>
                      {t('detectionProposals.viewPr')}
                    </a>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
