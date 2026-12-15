'use client';

import Link from 'next/link';

import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { ThemeToggle } from '@/components/theme/ThemeToggle';
import { authApi, type AuthUser } from '@/lib/api';
import { TimeWindowSelector } from './TimeWindowSelector';
import { TenantSwitcher } from './TenantSwitcher';
import { RoleBadge } from './RoleBadge';
import { useTenant } from './TenantProvider';
import { useSidebarChrome } from './SidebarChrome';
import { useLocale } from '@/components/i18n/LocaleProvider';
import { bcp47 } from '@/lib/i18n';
import { clsx } from 'clsx';

/** Two uppercase initials from whatever identity fields the account has. */
function initialsFor(user: AuthUser | null): string {
  const source = user?.username?.trim() || user?.email?.split('@')[0] || '';
  if (!source) return '·';
  const parts = source.split(/[.\s_-]+/).filter(Boolean);
  const letters = parts.length >= 2 ? parts[0][0] + parts[1][0] : source.slice(0, 2);
  return letters.toUpperCase();
}

// Order matters: longer/more specific paths first so startsWith() picks
// the right label for nested routes (e.g. /detection/catalog before /detection).
const ROUTE_KEYS: ReadonlyArray<{ path: string; titleKey: string; descKey: string }> = [
  { path: '/detection/catalog', titleKey: 'routes.detectionCatalogTitle', descKey: 'routes.detectionCatalogDesc' },
  { path: '/settings/rbac', titleKey: 'routes.rbacTitle', descKey: 'routes.rbacDesc' },
  { path: '/settings/mfa', titleKey: 'routes.mfaTitle', descKey: 'routes.mfaDesc' },
  { path: '/settings/users', titleKey: 'routes.usersTitle', descKey: 'routes.usersDesc' },
  { path: '/dashboards/soc-insights', titleKey: 'routes.socInsightsTitle', descKey: 'routes.socInsightsDesc' },
  { path: '/dashboards/operations', titleKey: 'routes.socOpsTitle', descKey: 'routes.socOpsDesc' },
  { path: '/dashboard', titleKey: 'routes.dashboardTitle', descKey: 'routes.dashboardDesc' },
  { path: '/alerts', titleKey: 'routes.alertsTitle', descKey: 'routes.alertsDesc' },
  { path: '/queue', titleKey: 'routes.queueTitle', descKey: 'routes.queueDesc' },
  { path: '/cases', titleKey: 'routes.casesTitle', descKey: 'routes.casesDesc' },
  { path: '/hunt', titleKey: 'routes.huntTitle', descKey: 'routes.huntDesc' },
  { path: '/detection', titleKey: 'routes.detectionTitle', descKey: 'routes.detectionDesc' },
  { path: '/threat-intel', titleKey: 'routes.threatIntelTitle', descKey: 'routes.threatIntelDesc' },
  { path: '/graph', titleKey: 'routes.graphTitle', descKey: 'routes.graphDesc' },
  { path: '/copilot', titleKey: 'routes.copilotTitle', descKey: 'routes.copilotDesc' },
  { path: '/playbooks', titleKey: 'routes.playbooksTitle', descKey: 'routes.playbooksDesc' },
  { path: '/marketplace', titleKey: 'routes.marketplaceTitle', descKey: 'routes.marketplaceDesc' },
  { path: '/honeytokens', titleKey: 'routes.honeytokensTitle', descKey: 'routes.honeytokensDesc' },
  { path: '/ai-estate', titleKey: 'routes.aiEstateTitle', descKey: 'routes.aiEstateDesc' },
  { path: '/purple-team', titleKey: 'routes.purpleTeamTitle', descKey: 'routes.purpleTeamDesc' },
  { path: '/connectors', titleKey: 'routes.connectorsTitle', descKey: 'routes.connectorsDesc' },
  { path: '/compliance', titleKey: 'routes.complianceTitle', descKey: 'routes.complianceDesc' },
  { path: '/sla', titleKey: 'routes.slaTitle', descKey: 'routes.slaDesc' },
  { path: '/audit', titleKey: 'routes.auditTitle', descKey: 'routes.auditDesc' },
  { path: '/settings', titleKey: 'routes.settingsTitle', descKey: 'routes.settingsDesc' },
  { path: '/', titleKey: 'routes.dashboardTitle', descKey: 'routes.dashboardDesc' },
];

interface TopBarProps {
  /**
   * When true, the demo banner is rendered above this bar so we shift the
   * fixed-position TopBar down by its height (h-9 = 36px). Driven by
   * `AppShell` which reads `isDemoMode()` once at render.
   */
  demoOffset?: boolean;
}

export function TopBar({ demoOffset = false }: TopBarProps) {
  const pathname = usePathname();
  const [now, setNow] = useState<Date | null>(null);
  const [shortcut, setShortcut] = useState<'⌘K' | 'Ctrl K'>('Ctrl K');
  const { userRole } = useTenant();
  const { topBarStartClass } = useSidebarChrome();
  const { t, locale } = useLocale();
  const tag = bcp47(locale);
  // Read client-side only (same pattern as the clock): the stored identity
  // lives in localStorage, which the server render cannot see.
  const [user, setUser] = useState<AuthUser | null>(null);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setUser(authApi.currentUser());
  }, []);

  useEffect(() => {
    if (!accountMenuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(event.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setAccountMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [accountMenuOpen]);

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await authApi.logout();
    } catch {
      /* best-effort revocation — never trap the operator in a session */
    } finally {
      // A full navigation, deliberately: it tears down every provider's
      // in-memory state along with the cleared storage.
      window.location.assign('/login');
    }
  };

  useEffect(() => {
    setNow(new Date());
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (typeof navigator === 'undefined') return;
    const isMac = /Mac|iPod|iPhone|iPad/.test(navigator.platform);
    setShortcut(isMac ? '⌘K' : 'Ctrl K');
  }, []);

  const matched = ROUTE_KEYS.find(
    (entry) =>
      entry.path !== '/' && (pathname === entry.path || pathname.startsWith(`${entry.path}/`)),
  ) || (pathname === '/' ? ROUTE_KEYS[ROUTE_KEYS.length - 1] : null);

  const fallbackFromPath = (() => {
    const segment = pathname.split('/').filter(Boolean)[0] ?? '';
    const title = segment
      ? segment
          .split('-')
          .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
          .join(' ')
      : 'FCA AiSOC';
    return { title, description: '' };
  })();

  const routeInfo = matched
    ? { title: t(matched.titleKey), description: t(matched.descKey) }
    : fallbackFromPath;

  const openPalette = () => {
    const event = new KeyboardEvent('keydown', {
      key: 'k',
      metaKey: true,
      ctrlKey: true,
      bubbles: true,
    });
    window.dispatchEvent(event);
  };

  const timeStr = now
    ? now.toLocaleTimeString(tag, {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      })
    : '—';
  const dateStr = now
    ? now.toLocaleDateString(tag, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
    : '';

  return (
    <header
      className={clsx(
        // `start`/`end` are generated; `inset-inline-*` is not — without these
        // the fixed bar shrink-wraps and leaves grey gutters on both sides.
        'fixed start-0 end-0 h-16 z-20 min-w-0 w-auto overflow-hidden bg-surface-raised/90 backdrop-blur-sm border-b border-surface-border',
        topBarStartClass,
        demoOffset ? 'top-9' : 'top-0',
      )}
    >
      {/*
        Inner row owns padding so overflow cannot paint past the viewport
        edge (RTL: avatar sits on the physical left / inline-end).
      */}
      <div className="flex h-full min-w-0 w-full items-center gap-2 md:gap-3 ps-4 pe-4 md:ps-6 md:pe-6">
        <div className="shrink-0 min-w-0 max-w-[9rem] sm:max-w-[14rem] lg:max-w-[16rem]">
          <h1 className="text-base font-semibold text-fg-primary leading-tight truncate">
            {routeInfo.title}
          </h1>
          {routeInfo.description ? (
            <p className="text-xs text-fg-subtle truncate hidden sm:block">
              {routeInfo.description}
            </p>
          ) : null}
        </div>

        <div className="flex-1 min-w-0 max-w-md xl:max-w-xl">
          <button
            type="button"
            onClick={openPalette}
            aria-label={t('routes.openPalette')}
            className="group relative flex w-full min-w-0 items-center gap-2 rounded-lg border border-surface-border bg-surface-card/60 px-3 py-2 text-start text-sm text-fg-muted transition-all hover:border-brand-500/40 hover:bg-surface-card focus:border-brand-500/60 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
          >
            <svg
              className="h-4 w-4 shrink-0 text-fg-subtle transition-colors group-hover:text-fg-secondary"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
              />
            </svg>
            <span className="flex-1 truncate text-fg-muted group-hover:text-fg-secondary">
              {t('routes.searchPlaceholder')}
            </span>
            <kbd className="pointer-events-none hidden sm:inline shrink-0 rounded bg-surface-hover px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wide text-fg-secondary">
              {shortcut}
            </kbd>
          </button>
        </div>

        <div className="flex min-w-0 shrink items-center justify-end gap-1.5 md:gap-2">
          <div className="hidden xl:block">
            <TimeWindowSelector />
          </div>
          {/*
            v1.5 W5: Tenant switcher. For MSSP parents this is a dropdown of
            tenants they can pivot into; for standalone tenants this collapses
            into a read-only badge.
          */}
          <div className="hidden lg:block">
            <TenantSwitcher />
          </div>
          {/*
            v1.5 W5: Role badge — surfaces the operator's effective role
            (analyst / analyst-lead / admin / viewer / mssp-admin) so
            permission boundaries are visible at a glance. The badge intentionally
            renders even when userRole is null so the slot doesn't reflow as it
            resolves.
          */}
          <div className="hidden xl:block">
            <RoleBadge role={userRole} />
          </div>
          <div className="hidden xl:block h-6 w-px bg-surface-border" aria-hidden />
          <div className="hidden xl:block text-start">
            <p
              className="text-sm font-mono text-fg-secondary tabular-nums ltr-isolate"
              suppressHydrationWarning
            >
              {timeStr}
            </p>
            <p className="text-xs text-fg-subtle" suppressHydrationWarning>
              {dateStr}
            </p>
          </div>
          <ThemeToggle />
          {/* Notifications — the alert inbox is the notification surface;
              the bell deep-links there instead of opening a dead dropdown. */}
          <Link
            href="/alerts"
            aria-label={t('routes.alertsTitle')}
            className="relative shrink-0 p-1.5 text-fg-muted hover:text-fg-primary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/50 rounded"
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M14.857 17.082a23.848 23.848 0 005.454-1.31A8.967 8.967 0 0118 9.75v-.7V9A6 6 0 006 9v.75a8.967 8.967 0 01-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 01-5.714 0m5.714 0a3 3 0 11-5.714 0" />
            </svg>
            <span aria-hidden className="absolute top-1 end-1 w-2 h-2 bg-red-500 rounded-full ring-2 ring-surface-raised" />
          </Link>
          {/*
            Account menu. This block used to be a styled <div> with a
            cursor-pointer and a hardcoded "SO / SOC Analyst / Admin" — a dead
            control wearing an invented identity (#2150), the same class the
            bell above was cured of. It now renders the signed-in account and
            opens a real menu whose Sign out revokes the session server-side
            before clearing the client.
          */}
          <div className="relative" ref={accountMenuRef}>
            <button
              type="button"
              onClick={() => setAccountMenuOpen((v) => !v)}
              aria-haspopup="menu"
              aria-expanded={accountMenuOpen}
              aria-label={
                user
                  ? t('topBar.accountMenuFor', { email: user.email })
                  : t('topBar.accountMenu')
              }
              className="flex items-center gap-2 rounded p-1 -m-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/50"
            >
              <span className="w-8 h-8 shrink-0 rounded-full bg-brand-600 flex items-center justify-center text-xs font-bold text-white">
                {initialsFor(user)}
              </span>
              <span className="hidden 2xl:block text-start">
                <span className="block text-xs font-medium text-fg-secondary">
                  {user ? user.username || user.email.split('@')[0] : t('topBar.socAnalyst')}
                </span>
                {user && (
                  <span className="block text-xs text-fg-subtle" dir="auto">
                    {userRole ?? user.role}
                  </span>
                )}
              </span>
            </button>

            {accountMenuOpen && (
              <div
                role="menu"
                aria-label={t('topBar.account')}
                className="absolute end-0 top-full mt-2 w-64 rounded-lg border border-surface-border bg-surface-raised shadow-xl z-50 py-1"
              >
                <div className="px-3 py-2 border-b border-surface-border">
                  <p className="text-sm font-medium text-fg-primary truncate" dir="auto">
                    {user?.email ?? t('topBar.notSignedIn')}
                  </p>
                  {user && (
                    <p className="text-xs text-fg-subtle" dir="auto">
                      {userRole ?? user.role}
                    </p>
                  )}
                </div>
                <Link
                  href="/settings"
                  role="menuitem"
                  onClick={() => setAccountMenuOpen(false)}
                  className="block px-3 py-2 text-sm text-fg-secondary hover:bg-surface-hover hover:text-fg-primary"
                >
                  {t('nav.settings')}
                </Link>
                <button
                  type="button"
                  role="menuitem"
                  onClick={handleSignOut}
                  disabled={signingOut}
                  className="block w-full text-start px-3 py-2 text-sm text-fg-secondary hover:bg-surface-hover hover:text-fg-primary disabled:opacity-60"
                >
                  {signingOut ? t('topBar.signingOut') : t('topBar.signOut')}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
