'use client';

import { clsx } from 'clsx';
import { useLocale } from '@/components/i18n/LocaleProvider';

/**
 * The user's *organisation-level* role, surfaced in the TopBar so operators
 * always know what permissions they're operating under. Tone is tuned per
 * role so an `admin` badge visually outranks a `viewer` badge.
 *
 * Unknown roles fall back to a neutral slate styling — a future RBAC
 * iteration could add bespoke colours, but we'd rather render *something*
 * informative than a confident-but-wrong label.
 */
const ROLE_STYLES: Record<string, { labelKey: string; classes: string }> = {
  admin: {
    labelKey: 'topBar.roleAdmin',
    classes:
      'bg-rose-600/15 text-rose-800 border-rose-600/50 [[data-theme=dark]_&]:bg-rose-500/15 [[data-theme=dark]_&]:text-rose-200 [[data-theme=dark]_&]:border-rose-500/30',
  },
  responder: {
    labelKey: 'topBar.roleResponder',
    classes:
      'bg-amber-500/15 text-amber-800 border-amber-500/40 [[data-theme=dark]_&]:text-amber-200',
  },
  analyst: {
    labelKey: 'topBar.roleAnalyst',
    classes:
      'bg-brand-500/15 text-brand-700 border-brand-500/40 [[data-theme=dark]_&]:text-brand-200',
  },
  viewer: {
    labelKey: 'topBar.roleViewer',
    classes:
      'bg-slate-500/15 text-slate-700 border-slate-500/40 [[data-theme=dark]_&]:text-slate-200',
  },
  auditor: {
    labelKey: 'topBar.roleAuditor',
    classes:
      'bg-emerald-500/15 text-emerald-800 border-emerald-500/40 [[data-theme=dark]_&]:text-emerald-200',
  },
};

const FALLBACK = {
  labelKey: 'topBar.roleUser',
  classes:
    'bg-slate-500/15 text-slate-700 border-slate-500/40 [[data-theme=dark]_&]:text-slate-300',
};

interface RoleBadgeProps {
  role: string | null | undefined;
  /** Visible label override, e.g. "Admin · Acme Corp". */
  label?: string;
  className?: string;
  /** Optional tooltip (title attribute). */
  tooltip?: string;
}

/**
 * W5 — Role badge surfaced in the TopBar.
 *
 * Renders the user's role with role-specific styling. We intentionally use
 * `border-*` + a translucent background instead of solid fills so the badge
 * sits cleanly against both light- and dark-mode chrome.
 */
export function RoleBadge({ role, label, className, tooltip }: RoleBadgeProps) {
  const { t } = useLocale();
  const norm = (role ?? '').toLowerCase();
  const style = ROLE_STYLES[norm] ?? FALLBACK;
  const displayLabel = label ?? t(style.labelKey);
  return (
    <span
      title={tooltip}
      className={clsx(
        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide',
        style.classes,
        className,
      )}
    >
      <span
        aria-hidden
        className="h-1.5 w-1.5 rounded-full bg-current opacity-80"
      />
      {displayLabel}
    </span>
  );
}
