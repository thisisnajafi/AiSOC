import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

// Mock Next.js routing primitives. The Sidebar reads `usePathname` to decide
// which item is active and uses `<Link>` for navigation; for a smoke test we
// just need both to behave as plain functions/elements.
vi.mock('next/navigation', () => ({
  usePathname: () => '/dashboard',
}));

vi.mock('next/link', () => ({
  default: ({
    children,
    href,
    className,
  }: {
    children: React.ReactNode;
    href: string;
    className?: string;
  }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));

import { Sidebar } from './Sidebar';
// `useLocale()` (and the `t()` it returns) only resolves the product
// default — Persian — inside this provider; outside one it deliberately
// falls back to the base (English) catalogue rather than throwing, see
// `useLocale()`'s own doc comment. A render with no provider is therefore
// not "the console with no language chosen", it is the English fallback
// path, which is a real but different thing from what these tests assert.
import { LocaleProvider } from '@/components/i18n/LocaleProvider';

function renderSidebar() {
  return render(
    <LocaleProvider>
      <Sidebar />
    </LocaleProvider>,
  );
}

beforeEach(() => {
  // No stored choice → `LocaleProvider` resolves to the product default
  // (`fa`), matching a fresh console. A value left behind by another test
  // file would otherwise pick a locale by accident.
  window.localStorage.clear();
});

describe('Sidebar', () => {
  it('renders the FCA AiSOC mark and the major nav sections', () => {
    renderSidebar();

    // Brand mark: three adjacent spans, "FCA ", "Ai", "SOC". Exact (not
    // `/FCA/`): the AI Copilot nav item is itself branded "FCA AI" — a
    // substring match on "FCA" would hit both and this assertion would stop
    // meaning "the brand mark is on screen" the moment nav grew that label.
    expect(screen.getByText('FCA')).toBeInTheDocument();
    expect(screen.getByText('Ai')).toBeInTheDocument();
    expect(screen.getByText('SOC')).toBeInTheDocument();

    // Section headings — Dashboard sits in an unlabelled lead section,
    // everything else is grouped under one of these four titles.
    // Product default locale is Persian (fa).
    expect(screen.getByText('عملیات تهدید')).toBeInTheDocument();
    expect(screen.getByText('اطلاعات تهدید')).toBeInTheDocument();
    expect(screen.getByText('اتوماسیون')).toBeInTheDocument();
    expect(screen.getByText('پلتفرم')).toBeInTheDocument();
  });

  it('exposes the marketplace and compliance entry points', () => {
    renderSidebar();

    const marketplace = screen.getByRole('link', { name: /بازارچه/i });
    expect(marketplace).toHaveAttribute('href', '/marketplace');

    const compliance = screen.getByRole('link', { name: /انطباق/i });
    expect(compliance).toHaveAttribute('href', '/compliance');
  });

  it('renders the AGPL-3.0 license attribution in the footer', () => {
    render(<Sidebar />);

    const license = screen.getByRole('link', { name: /AGPL-3\.0 License/i });
    expect(license).toHaveAttribute('href', 'https://github.com/beenuar/AiSOC');
  });
});
