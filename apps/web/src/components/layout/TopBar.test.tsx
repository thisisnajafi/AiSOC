import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const pathnameMock = vi.fn(() => '/cases');

vi.mock('next/navigation', () => ({
  usePathname: () => pathnameMock(),
}));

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
