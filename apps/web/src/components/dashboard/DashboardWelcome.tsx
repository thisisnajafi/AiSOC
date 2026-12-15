'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import clsx from 'clsx';
import { CONNECTOR_COUNT } from '@/data/connectorCount';
import { demoDeeplink, isDemoMode } from '@/lib/demoMode';
import { useLocale } from '@/components/i18n/LocaleProvider';

/**
 * Empty-state coaching banner shown after the "Skip & explore" CTA on the
 * onboarding root page (WS-A2). Triggered by `?welcome=1`.
 *
 * The banner explains the highest-leverage next steps an operator can take
 * from a cold dashboard, then self-clears the querystring so a refresh doesn't
 * re-trigger it. We deliberately keep this lightweight — WS-F5 owns the deep
 * empty-state polish for every list view.
 *
 * Two things the copy is not allowed to do, both of which it did.
 *
 * It claimed "26 vendors" and "25 named runbooks". The first was wrong by a
 * factor of three; the second happened to be right and had no mechanism to
 * stay that way. The connector figure now comes from `CONNECTOR_COUNT`, which
 * is generated from the connector registry and held to it by
 * `scripts/generate_connector_count.py --check` in CI, so it cannot drift. The
 * playbook figure has no such source, so the number is gone rather than
 * guessed — the tip reads fine without it.
 *
 * And it linked to `/cases/INC-RT-001`, a case that only exists once the demo
 * seed has run. On any other deployment the banner's own CTA was a 404, so the
 * whole tip is now gated on demo mode and takes its href from `demoDeeplink()`
 * rather than hard-coding the seeded id.
 */
export function DashboardWelcome() {
  const { t } = useLocale();
  const router = useRouter();
  const params = useSearchParams();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (params?.get('welcome') === '1') setOpen(true);
  }, [params]);

  const dismiss = () => {
    setOpen(false);
    // Drop the querystring so a refresh / share-link doesn't keep re-mounting
    // the banner. We keep the path intact and use a shallow replace so the
    // dashboard doesn't re-fetch its SWR data.
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.delete('welcome');
      router.replace(`${url.pathname}${url.search ? `?${url.searchParams.toString()}` : ''}`);
    }
  };

  if (!open) return null;

  const tips: TipContent[] = [
    {
      title: t('dashboard.tipConnectTitle'),
      body: t('dashboard.tipConnectBody', { count: CONNECTOR_COUNT }),
      cta: { label: t('dashboard.tipConnectCta'), href: '/onboarding' },
    },
    // Seeded data, and a link that only resolves once it has been seeded.
    ...(isDemoMode()
      ? [
          {
            title: t('dashboard.tipSampleTitle'),
            body: t('dashboard.tipSampleBody'),
            cta: { label: t('dashboard.tipSampleCta'), href: demoDeeplink() },
          },
        ]
      : []),
    {
      title: t('dashboard.tipPlaybooksTitle'),
      body: t('dashboard.tipPlaybooksBody'),
      cta: { label: t('dashboard.tipPlaybooksCta'), href: '/playbooks' },
    },
  ];

  return (
    <section
      role="region"
      aria-label={t('dashboard.welcomeAria')}
      data-testid="dashboard-welcome"
      className="rounded-xl border border-brand-400/30 bg-gradient-to-br from-brand-500/10 to-brand-700/5 p-5"
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-brand-300">
            {t('dashboard.welcomeEyebrow')}
          </p>
          <h2 className="mt-1 text-lg font-semibold text-fg-primary">
            {t('dashboard.welcomeTitle')}
          </h2>
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label={t('dashboard.welcomeDismiss')}
          className="rounded-md p-1.5 text-fg-muted transition hover:bg-surface-hover hover:text-fg-primary"
        >
          <svg viewBox="0 0 20 20" className="h-4 w-4" fill="currentColor" aria-hidden="true">
            <path d="M6.28 5.22a.75.75 0 011.06 0L10 7.88l2.66-2.66a.75.75 0 111.06 1.06L11.06 8.94l2.66 2.66a.75.75 0 11-1.06 1.06L10 10l-2.66 2.66a.75.75 0 11-1.06-1.06l2.66-2.66-2.66-2.66a.75.75 0 010-1.06z" />
          </svg>
        </button>
      </div>

      <ul className={clsx('mt-4 grid gap-3', tips.length === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2')}>
        {tips.map((tip, i) => (
          <Tip key={tip.title} step={String(i + 1)} {...tip} />
        ))}
      </ul>
    </section>
  );
}

interface TipContent {
  title: string;
  body: string;
  cta: { label: string; href: string };
}

function Tip({ step, title, body, cta }: TipContent & { step: string }) {
  return (
    <li className="rounded-lg border border-surface-border bg-surface-card/60 p-4">
      <div className="flex items-center gap-2">
        <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-brand-500/20 text-xs font-bold text-brand-200">
          {step}
        </span>
        <h3 className="text-sm font-semibold text-fg-primary">{title}</h3>
      </div>
      <p className="mt-2 text-xs leading-relaxed text-fg-muted">{body}</p>
      <Link href={cta.href} className="mt-3 inline-block text-xs font-semibold text-brand-300 hover:text-brand-200">
        {cta.label}
      </Link>
    </li>
  );
}
