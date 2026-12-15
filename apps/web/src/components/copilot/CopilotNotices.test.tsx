import { beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { LocaleProvider } from '@/components/i18n/LocaleProvider';
import { CopilotNotices } from './CopilotNotices';
import type { CopilotNotice } from '@/lib/copilotReply';
import { LOCALE_STORAGE_KEY, translate } from '@/lib/i18n';

function renderNotices(notices: CopilotNotice[], locale: 'en' | 'fa' = 'en') {
  window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  return render(
    <LocaleProvider>
      <CopilotNotices notices={notices} />
    </LocaleProvider>,
  );
}

describe('CopilotNotices', () => {
  beforeEach(() => {
    cleanup();
    window.localStorage.clear();
  });

  it('renders general knowledge as a muted label, not a warning', () => {
    renderNotices([{ kind: 'general_knowledge' }], 'en');
    const el = screen.getByTestId('copilot-notice-general_knowledge');
    expect(el).toHaveAttribute('data-notice-tone', 'muted');
    expect(el).toHaveTextContent(
      translate('en', 'copilot.noticeGeneralKnowledge'),
    );
    expect(el.className).toMatch(/text-fg-muted/);
    expect(el.className).not.toMatch(/text-amber/);
  });

  it('renders unsupported claims as a warning with LTR claim ids', () => {
    renderNotices(
      [{ kind: 'unsupported_claim', claims: ['t9999', '203.0.113.9'] }],
      'en',
    );
    const el = screen.getByTestId('copilot-notice-unsupported_claim');
    expect(el).toHaveAttribute('data-notice-tone', 'warning');
    expect(el).toHaveAttribute('dir', 'ltr');
    expect(el).toHaveTextContent('t9999');
    expect(el).toHaveTextContent('203.0.113.9');
    expect(el.className).toMatch(/text-amber/);
  });

  it('translates notice copy to Persian while keeping claim ids', () => {
    renderNotices([{ kind: 'unsupported_claim', claims: ['T9999'] }], 'fa');
    const el = screen.getByTestId('copilot-notice-unsupported_claim');
    expect(el).toHaveTextContent('T9999');
    expect(el.textContent).toBe(
      translate('fa', 'copilot.noticeUnsupportedClaim', { claims: 'T9999' }),
    );
  });

  it('translates the muted general-knowledge label to Persian', () => {
    renderNotices([{ kind: 'general_knowledge' }], 'fa');
    expect(screen.getByTestId('copilot-notice-general_knowledge')).toHaveTextContent(
      translate('fa', 'copilot.noticeGeneralKnowledge'),
    );
  });
});
