'use client';

/**
 * How often the agent and this tenant's own analysts reached the same verdict.
 *
 * Gap-closure Phase 2.2.
 *
 * The rest of this dashboard answers "is the pipeline working". This panel
 * answers the question that decides whether any of it gets trusted with a
 * decision: on the alerts your analysts have closed, how often was the agent
 * right, and how often did it catch the ones that mattered.
 *
 * Three rules this panel follows, each because the obvious alternative
 * misleads in the direction that sells.
 *
 * **A rate with no denominator reads "not measured", never 0.** A zero in the
 * agreement column says the agent was wrong every time. "It has not been
 * asked yet" is a different fact calling for a different response, and on a
 * new deployment it is always the true one.
 *
 * **Every rate is printed with the count behind it.** 100% over four answers
 * is not the claim 100% over four hundred is, and a tile showing only the
 * percentage has thrown that distinction away.
 *
 * **The recent slice is shown beside the window, not instead of it.** A
 * thirty-day average is where a gradual decline hides: an agent that agreed
 * 99% of the time for three weeks and 70% this week still posts about 95%.
 * Showing only the window would make this panel the thing that conceals the
 * problem it exists to reveal.
 */

import useSWR from 'swr';
import { clsx } from 'clsx';
import { autonomyPolicyApi, type AgreementScope } from '@/lib/api';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { useLocale } from '@/components/i18n/LocaleProvider';
import { translate } from '@/lib/i18n';

type TFn = (key: string, values?: Record<string, string | number>) => string;

/** A rate as a percentage, or the words that mean there was no denominator. */
export function formatRate(
  value: number | null | undefined,
  t: TFn = (key, values) => translate('en', key, values),
): string {
  return value === null || value === undefined
    ? t('operations.notMeasured')
    : `${(value * 100).toFixed(1)}%`;
}

/**
 * Progress toward a sample floor, as a fraction a reader can act on.
 *
 * "47 of 100" tells an operator to keep measuring. "47%" invites them to read
 * it as an accuracy figure, on a panel where every other percentage is one.
 */
export function formatProgress(
  have: number,
  need: number,
  t: TFn = (key, values) => translate('en', key, values),
): string {
  return t('operations.ofProgress', { have, need });
}

export function AgreementPanel() {
  const { t } = useLocale();
  const { data, error, isLoading } = useSWR(
    'ops-shadow-agreement',
    () => autonomyPolicyApi.agreement(),
    { refreshInterval: 60_000, revalidateOnFocus: false },
  );

  if (error) {
    return (
      <Shell>
        <ErrorState
          title={t('operations.agreementUnavailable')}
          description={t('operations.agreementUnavailableHint')}
          error={error}
        />
      </Shell>
    );
  }

  if (isLoading || !data) {
    return (
      <Shell>
        <p className="text-sm text-fg-muted">{t('operations.agreementLoading')}</p>
      </Shell>
    );
  }

  const { window: w, recent, thresholds } = data;

  if (w.resolved === 0) {
    return (
      <Shell>
        <EmptyState
          title={t('operations.agreementEmpty')}
          description={t('operations.agreementEmptyHint')}
        />
      </Shell>
    );
  }

  return (
    <Shell>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Metric
          label={t('operations.agreementMetric')}
          value={formatRate(w.agreement_rate, t)}
          detail={t('operations.ofAnswered', { have: w.agreed, need: w.answered })}
          meets={meets(w.agreement_rate, thresholds.min_agreement)}
        />
        <Metric
          label={t('operations.recallMalicious')}
          value={formatRate(w.malicious_recall, t)}
          detail={t('operations.ofTruePositives', {
            have: w.malicious_caught,
            need: w.malicious_support,
          })}
          meets={meets(w.malicious_recall, thresholds.min_malicious_recall)}
        />
        <Metric
          label={t('operations.abstained')}
          value={formatRate(w.abstention_rate, t)}
          detail={t('operations.ofLabelled', { have: w.abstained, need: w.labelled })}
          /* The only metric here where lower is better: an agent can lift its
             agreement rate by declining the hard cases, and this is the column
             where that shows up. */
          meets={w.abstention_rate === null ? null : w.abstention_rate <= thresholds.max_abstention_rate}
        />
        <Metric
          label={t('operations.sample')}
          value={formatProgress(w.labelled, thresholds.min_decisions, t)}
          detail={t('operations.ofMalicious', {
            have: w.malicious_support,
            need: thresholds.min_malicious,
          })}
          meets={w.labelled >= thresholds.min_decisions && w.malicious_support >= thresholds.min_malicious}
        />
      </dl>

      <p className="mt-3 text-xs text-fg-muted">
        {t('operations.windowNote', {
          days: thresholds.window_days,
          unlabeled: w.unlabeled,
          plural: w.unlabeled === 1 ? '' : 's',
          verb: w.unlabeled === 1 ? 'is' : 'are',
        })}
      </p>

      <div className="mt-4 rounded-md border border-surface-border bg-surface-subtle p-3">
        <p className="text-[11px] uppercase tracking-wide text-fg-muted">
          {t('operations.recentDecisions', {
            n: recent.labelled,
            plural: recent.labelled === 1 ? '' : 's',
          })}
        </p>
        <p className="mt-1 text-sm text-fg-secondary">
          {t('operations.recentSummary', {
            agreement: formatRate(recent.agreement_rate, t),
            agreed: recent.agreed,
            answered: recent.answered,
            recall: formatRate(recent.malicious_recall, t),
            caught: recent.malicious_caught,
            support: recent.malicious_support,
          })}
        </p>
        <p className="mt-1 text-xs text-fg-muted">{t('operations.recentHint')}</p>
      </div>

      <Breakdown title={t('operations.byAlertClass')} rows={data.by_alert_class} />
      <Breakdown title={t('operations.bySource')} rows={data.by_source} />
    </Shell>
  );
}

function meets(value: number | null, floor: number): boolean | null {
  return value === null ? null : value >= floor;
}

function Shell({ children }: { children: React.ReactNode }) {
  const { t } = useLocale();
  return (
    <section
      className="rounded-lg border border-surface-border bg-surface-subtle p-4"
      aria-label={t('operations.agreementTitle')}
    >
      <header className="mb-3">
        <h2 className="text-sm font-semibold text-fg-primary">{t('operations.agreementTitle')}</h2>
        <p className="mt-0.5 text-xs text-fg-muted">{t('operations.agreementHint')}</p>
      </header>
      {children}
    </section>
  );
}

function Metric({
  label,
  value,
  detail,
  meets: met,
}: {
  label: string;
  value: string;
  detail: string;
  meets: boolean | null;
}) {
  return (
    <div>
      <dt className="text-[11px] uppercase tracking-wide text-fg-muted">{label}</dt>
      <dd
        className={clsx(
          'font-mono text-lg tabular-nums',
          // No colour at all when there is nothing to judge. Painting an
          // unmeasured figure red would read as a failing one.
          met === null ? 'text-fg-muted' : met ? 'text-emerald-300' : 'text-amber-300',
        )}
      >
        {value}
      </dd>
      <p className="text-[11px] text-fg-muted">{detail}</p>
    </div>
  );
}

function Breakdown({ title, rows }: { title: string; rows: AgreementScope[] }) {
  const { t } = useLocale();
  if (rows.length === 0) return null;
  return (
    <div className="mt-4">
      <p className="text-[11px] uppercase tracking-wide text-fg-muted">{title}</p>
      <ul className="mt-1 divide-y divide-gray-800/70">
        {rows.slice(0, 6).map((row) => (
          <li key={row.key} className="flex items-baseline justify-between gap-3 py-1.5 text-sm">
            <span className="truncate text-fg-secondary">{row.key}</span>
            <span className="shrink-0 font-mono text-xs tabular-nums text-fg-muted">
              {formatRate(row.window.agreement_rate, t)} ·{' '}
              {t('operations.answeredSuffix', { n: row.window.answered })}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default AgreementPanel;
