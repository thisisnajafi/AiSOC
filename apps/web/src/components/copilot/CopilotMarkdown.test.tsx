import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { CopilotMarkdown } from './CopilotMarkdown';

describe('CopilotMarkdown', () => {
  it('renders ## headings instead of leaving the hashes literal', () => {
    render(<CopilotMarkdown text={'## هاست با بیشترین ریسک: WIN-FIN-01\n\nمتن.'} />);
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent(
      /هاست با بیشترین ریسک/,
    );
    expect(screen.queryByText(/##/)).not.toBeInTheDocument();
  });

  it('keeps label:value colons readable for mixed Persian/English rows', () => {
    render(<CopilotMarkdown text={'- عنوان: Encoded PowerShell from Office'} />);
    expect(screen.getByText(/عنوان/)).toBeInTheDocument();
    expect(screen.getByText(/Encoded PowerShell/)).toBeInTheDocument();
  });

  it('isolates inline code as LTR', () => {
    const { container } = render(
      <CopilotMarkdown text={'ریسک از `entity_risk:host:WIN-FIN-01` خوانده شد.'} />,
    );
    const code = container.querySelector('code');
    expect(code).toHaveAttribute('dir', 'ltr');
    expect(code).toHaveTextContent('entity_risk:host:WIN-FIN-01');
  });
});
