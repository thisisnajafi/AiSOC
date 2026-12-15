import { describe, expect, it } from 'vitest';
import {
  isWarningNotice,
  presentCopilotReply,
  type CopilotNotice,
} from './copilotReply';
import type { CopilotMessage } from './api';

const reply: CopilotMessage = {
  id: 'r',
  role: 'assistant',
  content: 'The model answer.',
  createdAt: '2026-11-11',
};

describe('copilot provenance shared by the dock and full page', () => {
  it('keeps a no-data-read notice as metadata, not inside the answer prose', () => {
    const presented = presentCopilotReply(reply, {
      source: 'llm',
      notice: 'No environment data was read for this reply; it is not an investigation of your estate.',
    });
    expect(presented.notices).toEqual(
      expect.arrayContaining([{ kind: 'general_knowledge' }]),
    );
    expect(presented.content).toBe(reply.content);
  });

  it('accepts a structured general_knowledge kind from the backend', () => {
    const presented = presentCopilotReply(reply, {
      source: 'llm',
      notices: [{ kind: 'general_knowledge' }],
    });
    expect(presented.notices).toEqual([{ kind: 'general_knowledge' }]);
    expect(isWarningNotice(presented.notices![0])).toBe(false);
  });

  it('labels a template response without rewriting the body', () => {
    const presented = presentCopilotReply(reply, { source: 'template' });
    expect(presented.notices?.some((n) => n.kind === 'legacy' || n.kind === 'template')).toBe(
      true,
    );
    expect(presented.content).toBe(reply.content);
  });

  it('does not lose failed reads, truncation or uncited claims', () => {
    const presented = presentCopilotReply(reply, {
      source: 'llm',
      grounding: { uncited: ['198.51.100.5'] },
      data_access: [{ status: 'could_not_check' }, { status: 'ok', truncated: true }],
    });
    const kinds = (presented.notices ?? []).map((n) => n.kind);
    expect(kinds).toContain('data_access_failed');
    expect(kinds).toContain('evidence_truncated');
    expect(kinds).toContain('unsupported_claim');
    const unsupported = presented.notices?.find(
      (n): n is Extract<CopilotNotice, { kind: 'unsupported_claim' }> =>
        n.kind === 'unsupported_claim',
    );
    expect(unsupported?.claims).toContain('198.51.100.5');
    expect(presented.content).toBe(reply.content);
    expect(isWarningNotice(unsupported!)).toBe(true);
  });

  it('also accepts persisted per-message provenance', () => {
    const presented = presentCopilotReply({
      ...reply,
      notice: 'No environment data was read for this reply; it is not an investigation of your estate.',
    });
    expect(presented.notices).toEqual(
      expect.arrayContaining([{ kind: 'general_knowledge' }]),
    );
    expect(presented.content).toBe(reply.content);
  });

  it('strips a legacy banner that older agents baked into content', () => {
    const legacy = {
      ...reply,
      content:
        'No environment data was read for this reply; it is not an investigation of your estate.\n\n---\n\nپرسش بعدی.',
    };
    const presented = presentCopilotReply(legacy);
    expect(presented.content).toBe('پرسش بعدی.');
  });

  it('leaves ordinary or user messages unchanged', () => {
    expect(presentCopilotReply(reply)).toBe(reply);
    const user = { ...reply, role: 'user' as const, notice: 'not an assistant warning' };
    expect(presentCopilotReply(user)).toBe(user);
  });

  it('flags replies that stop mid-markdown from an older length limit', () => {
    const cut = {
      ...reply,
      content: '- کاربر / IP: j.reyes\n- فیلدهای ساختاری\n- **',
    };
    const presented = presentCopilotReply(cut);
    expect(presented.notices?.some((n) => n.kind === 'incomplete')).toBe(true);
    expect(presented.content).toBe(cut.content);
  });

  it('prefers structured notices over re-deriving from grounding', () => {
    const presented = presentCopilotReply(reply, {
      source: 'llm',
      notices: [{ kind: 'general_knowledge' }],
      grounding: { uncited: ['t9999'] },
    });
    expect(presented.notices).toEqual([{ kind: 'general_knowledge' }]);
  });
});
