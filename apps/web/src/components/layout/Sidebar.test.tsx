import { describe, expect, it, vi } from 'vitest';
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

describe('Sidebar', () => {
  it('renders the FCA AiSOC mark and the major nav sections', () => {
    render(<Sidebar />);

    // Brand
    expect(screen.getByText(/FCA/)).toBeInTheDocument();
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
    render(<Sidebar />);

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
