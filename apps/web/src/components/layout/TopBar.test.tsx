import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const pathnameMock = vi.fn(() => '/cases');

vi.mock('next/navigation', () => ({
  usePathname: () => pathnameMock(),
}));

import { authApi } from '@/lib/api';
import { TopBar } from './TopBar';
import { ThemeProvider } from '../theme/ThemeProvider';
import { TimeWindowProvider } from './TimeWindowProvider';
import { TenantProvider } from './TenantProvider';
import { LocaleProvider } from '@/components/i18n/LocaleProvider';
import { translate } from '@/lib/i18n';

// TopBar depends on four React contexts:
//  - <ThemeProvider/>      for the WS-F1 theme toggle (`useTheme`)
//  - <TimeWindowProvider/> for the v1.5 W4 global time-window selector
//  - <TenantProvider/>     for the v1.5 W5 tenant switcher + role badge
//  - <LocaleProvider/>     for route titles (product default is fa)
function renderTopBar() {
  return render(
    <LocaleProvider>
      <ThemeProvider>
        <TimeWindowProvider>
          <TenantProvider>
            <TopBar />
          </TenantProvider>
        </TimeWindowProvider>
      </ThemeProvider>
    </LocaleProvider>,
  );
}

describe('TopBar', () => {
  it('shows the per-route title and description for known paths', () => {
    pathnameMock.mockReturnValue('/cases');
    renderTopBar();

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      translate('fa', 'routes.casesTitle'),
    );
    expect(screen.getByText(translate('fa', 'routes.casesDesc'))).toBeInTheDocument();
  });

  it('matches the most specific nested route first', () => {
    pathnameMock.mockReturnValue('/detection/catalog');
    renderTopBar();

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      translate('fa', 'routes.detectionCatalogTitle'),
    );
  });

  it.each([
    ['/dashboards/soc-insights', translate('fa', 'routes.socInsightsTitle')],
    ['/dashboards/operations', translate('fa', 'routes.socOpsTitle')],
    ['/dashboard-archive', 'Dashboard Archive'],
    ['/cases/INC-123', translate('fa', 'routes.casesTitle')],
  ])('labels %s at route segment boundaries', (pathname, title) => {
    pathnameMock.mockReturnValue(pathname);
    renderTopBar();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(title);
  });

  it('derives a sensible title for unknown routes from the path itself', () => {
    pathnameMock.mockReturnValue('/some-new-page');
    renderTopBar();

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Some New Page');
  });

  it('dispatches a Cmd-K keyboard event when the palette button is clicked', async () => {
    pathnameMock.mockReturnValue('/dashboard');
    renderTopBar();

    const listener = vi.fn();
    window.addEventListener('keydown', listener);

    await userEvent.click(
      screen.getByRole('button', { name: translate('fa', 'routes.openPalette') }),
    );

    expect(listener).toHaveBeenCalled();
    const event = listener.mock.calls[0][0] as KeyboardEvent;
    expect(event.key).toBe('k');
    expect(event.metaKey).toBe(true);

    window.removeEventListener('keydown', listener);
  });
});

describe('account menu (#2150)', () => {
  // This block replaced a styled, clickable <div> that did nothing and
  // rendered a hardcoded "SO / SOC Analyst / Admin" regardless of who was
  // signed in. Every assertion here fails against that implementation.
  const ACCOUNT = {
    id: 'u-1',
    email: 'dana.hale@example.com',
    username: 'dana.hale',
    role: 'analyst',
    tenant_id: 't-1',
  };

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('renders the signed-in account, not an invented identity', async () => {
    vi.spyOn(authApi, 'currentUser').mockReturnValue(ACCOUNT);
    renderTopBar();

    expect(
      await screen.findByRole('button', {
        name: translate('fa', 'topBar.accountMenuFor', { email: ACCOUNT.email }),
      }),
    ).toBeInTheDocument();
    expect(screen.getByText('DH')).toBeInTheDocument();
    expect(screen.queryByText(translate('fa', 'topBar.socAnalyst'))).not.toBeInTheDocument();
    expect(screen.queryByText('SO')).not.toBeInTheDocument();
  });

  it('opens a real menu with the account identity and closes on Escape', async () => {
    vi.spyOn(authApi, 'currentUser').mockReturnValue(ACCOUNT);
    renderTopBar();

    const trigger = await screen.findByRole('button', {
      name: translate('fa', 'topBar.accountMenuFor', { email: ACCOUNT.email }),
    });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    await userEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('menu', { name: translate('fa', 'topBar.account') })).toBeInTheDocument();
    expect(screen.getByText(ACCOUNT.email)).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: translate('fa', 'nav.settings') })).toHaveAttribute(
      'href',
      '/settings',
    );

    await userEvent.keyboard('{Escape}');
    expect(
      screen.queryByRole('menu', { name: translate('fa', 'topBar.account') }),
    ).not.toBeInTheDocument();
  });

  it('signs out: server revocation first, then a full navigation to /login', async () => {
    vi.spyOn(authApi, 'currentUser').mockReturnValue(ACCOUNT);
    const logout = vi.spyOn(authApi, 'logout').mockResolvedValue(undefined);
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    renderTopBar();

    await userEvent.click(
      await screen.findByRole('button', {
        name: translate('fa', 'topBar.accountMenuFor', { email: ACCOUNT.email }),
      }),
    );
    await userEvent.click(screen.getByRole('menuitem', { name: translate('fa', 'topBar.signOut') }));

    await waitFor(() => expect(assign).toHaveBeenCalledWith('/login'));
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it('still navigates to /login when the revocation call itself fails', async () => {
    // An unreachable API must never trap the operator in a signed-in console.
    vi.spyOn(authApi, 'currentUser').mockReturnValue(ACCOUNT);
    vi.spyOn(authApi, 'logout').mockRejectedValue(new Error('api down'));
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    renderTopBar();

    await userEvent.click(
      await screen.findByRole('button', {
        name: translate('fa', 'topBar.accountMenuFor', { email: ACCOUNT.email }),
      }),
    );
    await userEvent.click(screen.getByRole('menuitem', { name: translate('fa', 'topBar.signOut') }));

    await waitFor(() => expect(assign).toHaveBeenCalledWith('/login'));
  });

  it('renders an honest fallback when nobody is stored', async () => {
    vi.spyOn(authApi, 'currentUser').mockReturnValue(null);
    renderTopBar();

    expect(
      await screen.findByRole('button', { name: translate('fa', 'topBar.accountMenu') }),
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: translate('fa', 'topBar.accountMenu') }),
    );
    expect(screen.getByText(translate('fa', 'topBar.notSignedIn'))).toBeInTheDocument();
  });
});
