/**
 * LlmNotConfiguredCard — admin CTA vs ask-an-admin, and Copilot wiring.
 */

import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ApiError } from '@/lib/api';
import { LlmNotConfiguredCard, AI_ESTATE_HREF } from './LlmNotConfiguredCard';

const currentUser = vi.hoisted(() => vi.fn<() => { role: string } | null>(() => null));

vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
  return {
    ...actual,
    authApi: { currentUser },
  };
});

vi.mock('@/components/i18n/LocaleProvider', () => ({
  useLocale: () => ({
    t: (key: string) => {
      const map: Record<string, string> = {
        'aiEstate.connection.llmConfigTitle': 'AI is not available',
        'aiEstate.connection.llmNotConfigured':
          'No LLM credential is saved for this tenant.',
        'aiEstate.connection.llmCredentialUnreadable':
          'A tenant LLM credential is saved, but cannot be decrypted.',
        'aiEstate.connection.goToAiEstate': 'Go to AI Estate',
        'aiEstate.connection.askAdmin': 'Ask an admin to connect GapGPT in AI Estate',
      };
      return map[key] ?? key;
    },
    dir: 'ltr' as const,
    locale: 'en' as const,
    setLocale: () => undefined,
  }),
}));

describe('LlmNotConfiguredCard', () => {
  beforeEach(() => {
    currentUser.mockReset();
    currentUser.mockReturnValue(null);
  });

  it('shows Go to AI Estate with the right href for an admin', () => {
    currentUser.mockReturnValue({ role: 'admin' });
    render(<LlmNotConfiguredCard />);
    const link = screen.getByRole('link', { name: 'Go to AI Estate' });
    expect(link).toHaveAttribute('href', AI_ESTATE_HREF);
    expect(AI_ESTATE_HREF).toBe('/ai-estate');
  });

  it('shows ask-an-admin copy and no button for a non-admin', () => {
    currentUser.mockReturnValue({ role: 'analyst' });
    render(<LlmNotConfiguredCard />);
    expect(screen.queryByRole('link', { name: 'Go to AI Estate' })).toBeNull();
    expect(
      screen.getByText('Ask an admin to connect GapGPT in AI Estate'),
    ).toBeInTheDocument();
  });

  it('renders the unreadable message when the error carries that code', () => {
    currentUser.mockReturnValue({ role: 'admin' });
    const err = new ApiError('API 424', 424, JSON.stringify({ code: 'llm_credential_unreadable' }));
    render(<LlmNotConfiguredCard error={err} />);
    expect(
      screen.getByText('A tenant LLM credential is saved, but cannot be decrypted.'),
    ).toBeInTheDocument();
  });
});
