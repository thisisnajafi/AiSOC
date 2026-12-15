/**
 * CopilotView shows LlmNotConfiguredCard on a 424 llm_not_configured reply.
 */

import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '@/lib/api';

const chat = vi.hoisted(() => vi.fn());
const listConversations = vi.hoisted(() => vi.fn());
const getLlmStatus = vi.hoisted(() => vi.fn());
const currentUser = vi.hoisted(() => vi.fn(() => ({ role: 'admin' })));
const streamCopilotChat = vi.hoisted(() => vi.fn());

vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
  return {
    ...actual,
    authApi: { currentUser },
    copilotApi: {
      chat,
      listConversations,
      getConversation: vi.fn(),
    },
    deploymentApi: {
      getLlmStatus,
    },
  };
});

vi.mock('@/lib/copilotStream', () => ({
  streamCopilotChat,
  normalizeConversationMessages: (msgs: unknown) => msgs,
}));

vi.mock('@/lib/demoFallback', () => ({
  canUseDemoData: () => false,
}));

vi.mock('@/components/i18n/LocaleProvider', () => ({
  useLocale: () => ({
    t: (key: string, values?: Record<string, string | number>) => {
      const map: Record<string, string> = {
        'copilot.title': 'FCA AI',
        'copilot.pageSubtitle': 'Ask about alerts',
        'copilot.emptyHint': 'Ask to get started',
        'copilot.newChat': 'New chat',
        'copilot.recent': 'Recent',
        'copilot.pastEmpty': 'Empty',
        'copilot.placeholderPage': 'Ask…',
        'copilot.send': 'Send',
        'copilot.composerHint': 'Enter to send',
        'copilot.connected': 'Connected',
        'copilot.connectedWithModel': `Connected · ${values?.model ?? ''}`,
        'copilot.notConnected': 'Not connected',
        'copilot.unavailable': 'Copilot unavailable',
        'copilot.statusPending': 'Not yet contacted',
        'copilot.sugTopCritical': 'Top critical',
        'copilot.sugTopCriticalDesc': 'Summarize top critical alerts',
        'copilot.sugInvestigate': 'Investigate',
        'copilot.sugInvestigateDesc': 'Investigate a host',
        'copilot.sugExplainAttack': 'Explain ATT&CK',
        'copilot.sugExplainAttackDesc': 'Explain T1078',
        'copilot.sugHostRisk': 'Host risk',
        'copilot.sugHostRiskDesc': 'Highest risk host',
        'copilot.sugHighSeverity': 'High severity',
        'copilot.sugHighSeverityDesc': 'High severity alerts',
        'copilot.sugHostHistory': 'Host history',
        'copilot.sugHostHistoryDesc': 'Host alert history',
        'common.retry': 'Retry',
        'common.copy': 'Copy',
        'common.copied': 'Copied',
        'aiEstate.connection.llmConfigTitle': 'AI is not available',
        'aiEstate.connection.llmNotConfigured':
          'No LLM credential is saved for this tenant.',
        'aiEstate.connection.llmCredentialUnreadable': 'Unreadable credential',
        'aiEstate.connection.goToAiEstate': 'Go to AI Estate',
        'aiEstate.connection.askAdmin': 'Ask an admin',
      };
      return map[key] ?? key;
    },
    dir: 'ltr' as const,
    locale: 'en' as const,
    setLocale: () => undefined,
  }),
}));

import { CopilotView } from './CopilotView';

describe('CopilotView llm_not_configured', () => {
  beforeEach(() => {
    chat.mockReset();
    listConversations.mockReset();
    getLlmStatus.mockReset();
    streamCopilotChat.mockReset();
    currentUser.mockReturnValue({ role: 'admin' });
    listConversations.mockResolvedValue({ conversations: [] });
    getLlmStatus.mockResolvedValue({
      provider: 'none',
      model: '',
      base_url: '',
      host: '',
      key_set: false,
      airgap_enabled: false,
      airgap_compliant: true,
      is_local: false,
      effective_path: 'fallback',
      policy_note: '',
      recent_health: 'unknown',
      recent_calls: 0,
      recent_failures: 0,
      recent_note: '',
    });
    const notConfigured = new ApiError(
      'API 424',
      424,
      JSON.stringify({ code: 'llm_not_configured' }),
    );
    streamCopilotChat.mockRejectedValue(notConfigured);
    chat.mockRejectedValue(notConfigured);
  });

  it('renders the Go to AI Estate card on a 424 llm_not_configured response', async () => {
    const user = userEvent.setup();
    render(<CopilotView />);

    const input = await screen.findByPlaceholderText('Ask…');
    await user.type(input, 'summarize alerts');
    await user.click(screen.getByRole('button', { name: 'Send' }));

    await waitFor(() => {
      expect(
        screen.getByText('No LLM credential is saved for this tenant.'),
      ).toBeInTheDocument();
    });
    const links = screen.getAllByRole('link', { name: 'Go to AI Estate' });
    expect(links.length).toBeGreaterThanOrEqual(1);
    expect(links[0]).toHaveAttribute('href', '/ai-estate');
  });
});
