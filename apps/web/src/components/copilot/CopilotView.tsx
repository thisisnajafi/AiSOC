'use client';

/**
 * AI Copilot — full-page experience.
 *
 * Two-column layout:
 *   left  — recent conversations + suggested prompts
 *   right — active conversation thread + composer
 *
 * Talks to `copilotApi`. In the hosted demo an unreachable backend falls back
 * to a deterministic local reply so the UX is still useful with no LLM key;
 * everywhere else the failure is surfaced as a failure, because a fabricated
 * verdict an analyst cannot distinguish from a real one is the worse outcome.
 * Streaming is preferred when available.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import useSWR from 'swr';
import { clsx } from 'clsx';
import { motion, AnimatePresence } from 'framer-motion';
import Link from 'next/link';
import {
  copilotApi,
  deploymentApi,
  type CopilotConversation,
  type CopilotMessage,
  type LlmStatus,
} from '@/lib/api';
import { presentCopilotResponse } from '@/lib/copilotReply';
import {
  normalizeConversationMessages,
  streamCopilotChat,
} from '@/lib/copilotStream';
import { Skeleton } from '@/components/ui/Skeleton';
import { canUseDemoData } from '@/lib/demoFallback';
import { describeApiFailure } from '@/lib/failure';
import { isLlmNotConfigured, llmStatusIsLive } from '@/lib/llmError';
import { canWriteSettings } from '@/lib/permissions';
import { useLocale } from '@/components/i18n/LocaleProvider';
import { CopilotMarkdown } from '@/components/copilot/CopilotMarkdown';
import {
  AI_ESTATE_HREF,
  LlmNotConfiguredCard,
} from '@/components/ai-estate/LlmNotConfiguredCard';

export { llmStatusIsLive } from '@/lib/llmError';

// ─── Suggested prompts ───────────────────────────────────────────────────────
// Title + body both come from the catalogue; the body is what we send, so the
// model sees Persian when the UI locale is `fa`.

const SUGGESTED_PROMPTS: Array<{
  labelKey: string;
  descKey: string;
}> = [
  {
    labelKey: 'copilot.sugTopCritical',
    descKey: 'copilot.sugTopCriticalDesc',
  },
  {
    labelKey: 'copilot.sugInvestigate',
    descKey: 'copilot.sugInvestigateDesc',
  },
  {
    labelKey: 'copilot.sugExplainAttack',
    descKey: 'copilot.sugExplainAttackDesc',
  },
  {
    labelKey: 'copilot.sugHostRisk',
    descKey: 'copilot.sugHostRiskDesc',
  },
  {
    labelKey: 'copilot.sugHighSeverity',
    descKey: 'copilot.sugHighSeverityDesc',
  },
  {
    labelKey: 'copilot.sugHostHistory',
    descKey: 'copilot.sugHostHistoryDesc',
  },
];

// ─── Demo fallback reply ─────────────────────────────────────────────────────

function buildDemoReply(prompt: string): CopilotMessage {
  const now = new Date().toISOString();
  const lower = prompt.toLowerCase();

  if (lower.includes('mttr')) {
    return {
      id: `demo-${Date.now()}`,
      role: 'assistant',
      createdAt: now,
      content: [
        'MTTR by severity (last 30 days)',
        '',
        '| Severity | MTTR | vs prev 30d |',
        '|---|---|---|',
        '| Critical | 22 min | -18% |',
        '| High | 1h 14m | -9% |',
        '| Medium | 4h 03m | +4% |',
        '| Low | 9h 47m | flat |',
        '',
        'Critical and High are improving, driven by 3 new auto-containment playbooks. Medium is regressing because of a backlog in identity tickets; recommend re-triaging stale items over 6h.',
      ].join('\n'),
      suggestions: [
        'Show me the stale Medium tickets > 6h.',
        'Which playbooks contributed most to the Critical MTTR drop?',
      ],
    };
  }

  if (lower.includes('t1078') || lower.includes('valid accounts')) {
    return {
      id: `demo-${Date.now()}`,
      role: 'assistant',
      createdAt: now,
      content: [
        'T1078 — Valid Accounts',
        '',
        'Adversaries obtain credentials and use them to access systems through legitimate authentication flows. There are four sub-techniques:',
        '- T1078.001 Default Accounts',
        '- T1078.002 Domain Accounts',
        '- T1078.003 Local Accounts',
        '- T1078.004 Cloud Accounts',
        '',
        'How the demo data flags it',
        '1. Impossible travel and geo-velocity (`auth.geo_velocity > 800kph`).',
        '2. New ASN plus new device fingerprint within 24h of a sensitive role assignment.',
        '3. MFA fatigue patterns: 3 or more push denies followed by an approval.',
        '4. Service-account interactive logon outside its baselined hours.',
        '',
        'Coverage in the bundled rules: 74% across the 4 sub-techniques. Gap: limited Cloud Accounts coverage for non-AWS providers.',
      ].join('\n'),
      citations: [
        { label: 'rule:auth-impossible-travel', kind: 'rule' },
        { label: 'rule:mfa-fatigue', kind: 'rule' },
      ],
      suggestions: [
        'Open the rule auth-impossible-travel.',
        'Draft a rule for Azure AD MFA fatigue.',
      ],
    };
  }

  if (lower.includes('investigate')) {
    return {
      id: `demo-${Date.now()}`,
      role: 'assistant',
      createdAt: now,
      content: [
        'Investigation: WIN-FIN-DB01',
        '',
        '- Risk score 92 (top 1% of fleet).',
        '- 3 open alerts: privilege escalation, suspicious PowerShell, outbound to rare ASN.',
        '- Most likely user: `j.harlow@aisoc.example` (4 logon events in last 2h, all from a new device).',
        '- Observed ATT&CK techniques: T1078.002, T1059.001, T1071.001.',
        '',
        'Recommended next steps',
        '1. Isolate the host (EDR action).',
        '2. Force credential reset for `j.harlow`.',
        '3. Block egress to ASN `AS204796` at the perimeter.',
      ].join('\n'),
      citations: [
        { label: 'alert:a-2031', kind: 'alert' },
        { label: 'alert:a-2032', kind: 'alert' },
        { label: 'asset:WIN-FIN-DB01', kind: 'asset' },
      ],
      suggestions: [
        'Open a case from these alerts.',
        'Run the host-isolate playbook on WIN-FIN-DB01.',
      ],
    };
  }

  return {
    id: `demo-${Date.now()}`,
    role: 'assistant',
    createdAt: now,
    content: [
      'Running in demo mode. The LLM backend is not reachable from this session, so this reply is a stub.',
      '',
      'Real prompts will be forwarded to `POST /api/v1/copilot/chat` once the API service is reachable.',
      '',
      `> You said: ${prompt}`,
    ].join('\n'),
    suggestions: [
      'Show me the top critical alerts.',
      'What is our MTTR by severity?',
    ],
  };
}


// ─── Connection status ───────────────────────────────────────────────────────

export type CopilotStatusTone = 'unknown' | 'ok' | 'failed';

export interface CopilotStatus {
  tone: CopilotStatusTone;
  label: string;
  /** Long-form explanation for the `title` attribute; empty when there is none. */
  detail: string;
  /** When tone is failed for missing LLM config, link admins to AI Estate. */
  showAiEstateLink?: boolean;
}

/**
 * What the header pill is entitled to claim.
 *
 * Prefer the tenant LLM status (usable credential + model) over "a chat
 * request once succeeded". A saved AI Estate credential that agents cannot
 * decrypt is "Not connected", not a green Connected pill.
 */
export function copilotStatus(args: {
  sendError: unknown;
  conversationsError: unknown;
  conversationsLoaded: boolean;
  everSucceeded: boolean;
  demo: boolean;
  notConfiguredDetail?: string;
  llm?: LlmStatus | null;
  llmLoaded?: boolean;
}): CopilotStatus {
  const {
    sendError,
    conversationsError,
    conversationsLoaded,
    everSucceeded,
    demo,
    llm,
    llmLoaded,
  } = args;

  if (sendError) {
    const notConfigured = isLlmNotConfigured(sendError);
    const failure = notConfigured
      ? (args.notConfiguredDetail ?? 'Connect GapGPT in AI Estate before using AI.')
      : describeApiFailure(sendError, { subject: 'copilot reply' });
    return {
      tone: 'failed',
      label: demo ? 'Demo reply shown' : notConfigured ? 'Not connected' : 'Last message failed',
      detail: demo
        ? `The backend did not answer, so the reply below came from a built-in demo script. ${failure}`
        : failure,
      showAiEstateLink: notConfigured,
    };
  }
  if (conversationsError) {
    return {
      tone: 'failed',
      label: 'History unavailable',
      detail: describeApiFailure(conversationsError, { subject: 'conversation history' }),
    };
  }
  if (llmLoaded) {
    if (llmStatusIsLive(llm)) {
      const model = (llm?.model || '').trim();
      return {
        tone: 'ok',
        label: model ? `Connected · ${model}` : 'Connected',
        detail: 'A usable tenant LLM credential is configured for AI Estate.',
      };
    }
    return {
      tone: 'failed',
      label: 'Not connected',
      detail: 'No usable LLM credential for this tenant. Connect GapGPT in AI Estate.',
      showAiEstateLink: true,
    };
  }
  if (everSucceeded || conversationsLoaded) {
    return { tone: 'ok', label: 'Connected', detail: 'The last request to the copilot succeeded.' };
  }
  return {
    tone: 'unknown',
    label: 'Not yet contacted',
    detail: 'No request has completed yet, so connectivity is untested.',
  };
}

const STATUS_DOT: Record<CopilotStatusTone, string> = {
  unknown: 'bg-slate-500',
  ok: 'bg-emerald-400',
  failed: 'bg-amber-400',
};

// ─── Component ───────────────────────────────────────────────────────────────

export function CopilotView() {
  const { t, dir } = useLocale();
  const [messages, setMessages] = useState<CopilotMessage[]>([]);
  const [conversationId, setConversationId] = useState<string | undefined>();
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [loadingThread, setLoadingThread] = useState(false);
  const [error, setError] = useState<unknown>(null);
  // The prompt whose request failed, so the retry re-issues *that* request
  // rather than making the operator retype it.
  const [failedPrompt, setFailedPrompt] = useState<string | null>(null);
  const [everSucceeded, setEverSucceeded] = useState(false);
  const [streamingId, setStreamingId] = useState<string | null>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const conversationsState = useSWR(
    'copilot.conversations',
    () => copilotApi.listConversations(),
    { revalidateOnFocus: false, shouldRetryOnError: false },
  );
  const llmState = useSWR('copilot.llm-status', () => deploymentApi.getLlmStatus(), {
    revalidateOnFocus: true,
    shouldRetryOnError: false,
  });
  const { mutate: mutateConversations } = conversationsState;
  const conversations: CopilotConversation[] =
    conversationsState.data?.conversations ?? [];
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const titleFromPrompt = useCallback((prompt: string) => {
    const trimmed = prompt.trim().replace(/\s+/g, ' ');
    return trimmed.length > 60 ? `${trimmed.slice(0, 60)}…` : trimmed;
  }, []);

  /** Pin / refresh a chat in the Recent list as soon as we know its id. */
  const upsertSidebarConversation = useCallback(
    (entry: Pick<CopilotConversation, 'id' | 'title'> & Partial<CopilotConversation>) => {
      const next: CopilotConversation = {
        id: entry.id,
        title: entry.title,
        updatedAt: entry.updatedAt ?? new Date().toISOString(),
        messageCount: entry.messageCount ?? 2,
      };
      void mutateConversations(
        (current) => {
          const list = current?.conversations ?? [];
          return {
            conversations: [next, ...list.filter((c) => c.id !== next.id)],
          };
        },
        { revalidate: true, populateCache: true, rollbackOnError: true },
      );
    },
    [mutateConversations],
  );

  // Auto-scroll thread to bottom on new messages / stream deltas.
  useEffect(() => {
    const el = scrollerRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, sending, streamingId]);

  const openConversation = async (id: string) => {
    if (loadingThread || sending) return;
    abortRef.current?.abort();
    setLoadingThread(true);
    setError(null);
    setFailedPrompt(null);
    setStreamingId(null);
    try {
      const detail = await copilotApi.getConversation(id);
      setConversationId(detail.id);
      setMessages(
        normalizeConversationMessages(
          (detail.messages ?? []) as unknown as Array<Record<string, unknown>>,
        ),
      );
      setEverSucceeded(true);
    } catch (err) {
      setError(err);
    } finally {
      setLoadingThread(false);
    }
  };

  /**
   * `replay` re-issues a prompt already in the thread (the retry after a
   * failure) without appending a second identical user bubble.
   */
  const send = async (prompt: string, { replay = false }: { replay?: boolean } = {}) => {
    const trimmed = prompt.trim();
    if (!trimmed || sending) return;

    if (!replay) {
      const userMsg: CopilotMessage = {
        id: `u-${Date.now()}`,
        role: 'user',
        content: trimmed,
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, userMsg]);
    }
    setInput('');
    setSending(true);
    setError(null);
    setFailedPrompt(null);

    const assistantId = `a-${Date.now()}`;
    const startedNew = !conversationId;
    const sidebarTitle = startedNew
      ? titleFromPrompt(trimmed)
      : conversations.find((c) => c.id === conversationId)?.title ?? titleFromPrompt(trimmed);
    setStreamingId(assistantId);
    setMessages((prev) => [
      ...prev,
      {
        id: assistantId,
        role: 'assistant',
        content: '',
        createdAt: new Date().toISOString(),
      },
    ]);

    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;

    try {
      let finished = false;
      let pinnedId: string | undefined = conversationId;
      const pin = (cid: string) => {
        pinnedId = cid;
        setConversationId(cid);
        upsertSidebarConversation({ id: cid, title: sidebarTitle });
      };
      await streamCopilotChat(
        {
          conversationId,
          message: trimmed,
          context: { page: 'copilot' },
        },
        {
          onMeta: (meta) => {
            if (meta.conversationId && meta.conversationId !== pinnedId) {
              pin(meta.conversationId);
            }
          },
          onDelta: (fullText) => {
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, content: fullText } : m)),
            );
          },
          onDone: ({ conversationId: cid, message }) => {
            finished = true;
            pin(cid);
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...message, id: assistantId } : m)),
            );
            setEverSucceeded(true);
          },
        },
        ac.signal,
      );
      if (!finished) {
        // Stream ended without a done frame — keep whatever text arrived.
        setEverSucceeded(true);
        if (pinnedId) pin(pinnedId);
        else void mutateConversations();
      }
    } catch (err) {
      if (ac.signal.aborted) return;
      // Roll back the empty/partial streaming bubble, then fall back.
      setMessages((prev) => prev.filter((m) => m.id !== assistantId));
      try {
        const res = await copilotApi.chat({
          conversationId,
          message: trimmed,
          context: { page: 'copilot' },
        });
        setConversationId(res.conversationId);
        setMessages((prev) => [...prev, presentCopilotResponse(res)]);
        setEverSucceeded(true);
        upsertSidebarConversation({
          id: res.conversationId,
          title: sidebarTitle,
        });
      } catch (fallbackErr) {
        if (canUseDemoData()) {
          setMessages((prev) => [...prev, buildDemoReply(trimmed)]);
        }
        setError(fallbackErr);
        setFailedPrompt(trimmed);
      }
    } finally {
      setSending(false);
      setStreamingId(null);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void send(input);
    }
  };

  const startNew = () => {
    abortRef.current?.abort();
    setMessages([]);
    setConversationId(undefined);
    setError(null);
    setFailedPrompt(null);
    setStreamingId(null);
  };

  const empty = messages.length === 0;
  const demo = canUseDemoData();
  const notConfigured = t('aiEstate.connection.llmNotConfigured');
  const status = copilotStatus({
    sendError: error,
    conversationsError: conversationsState.error,
    conversationsLoaded: conversationsState.data !== undefined,
    everSucceeded,
    demo,
    notConfiguredDetail: notConfigured,
    llm: llmState.data ?? null,
    llmLoaded: llmState.data !== undefined || llmState.error !== undefined,
  });

  const statusLabel =
    status.tone === 'ok'
      ? llmStatusIsLive(llmState.data) && (llmState.data?.model || '').trim()
        ? t('copilot.connectedWithModel', { model: llmState.data!.model })
        : t('copilot.connected')
      : status.tone === 'failed' && (status.showAiEstateLink || status.label === 'Not connected')
        ? t('copilot.notConnected')
        : status.tone === 'failed'
          ? t('copilot.unavailable')
          : t('copilot.statusPending');

  const copyAssistant = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1500);
    } catch {
      /* clipboard may be denied */
    }
  };

  return (
    <div className="grid h-[calc(100vh-7rem)] grid-cols-1 gap-4 lg:grid-cols-[18rem_1fr]">
      {/* Sidebar */}
      <aside className="hidden flex-col gap-3 rounded-xl border border-surface-border bg-surface-card p-3 shadow-sm lg:flex">
        <button
          onClick={startNew}
          className="flex items-center justify-center gap-2 rounded-lg bg-emerald-500 px-3 py-2 text-sm font-semibold text-emerald-950 shadow-sm transition-colors hover:bg-emerald-400"
        >
          {t('copilot.newChat')}
        </button>

        <div className="mt-2 flex-1 overflow-y-auto">
          <h3 className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-wider text-fg-subtle">
            {t('copilot.recent')}
          </h3>
          {conversationsState.isLoading ? (
            <div className="space-y-2 px-1">
              <Skeleton className="h-8" />
              <Skeleton className="h-8" />
              <Skeleton className="h-8" />
            </div>
          ) : conversations.length === 0 ? (
            <p className="px-2 text-xs text-fg-subtle">
              {t('copilot.pastEmpty')}
            </p>
          ) : (
            <ul className="space-y-1">
              {conversations.slice(0, 8).map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    dir="auto"
                    disabled={loadingThread || sending}
                    className={clsx(
                      'block w-full truncate rounded-md px-2 py-1.5 text-start text-sm transition-colors',
                      c.id === conversationId
                        ? 'bg-surface-hover text-fg-primary'
                        : 'text-fg-secondary hover:bg-surface-hover',
                      (loadingThread || sending) && 'opacity-60',
                    )}
                    onClick={() => void openConversation(c.id)}
                    title={c.title}
                  >
                    {c.title}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </aside>

      {/* Chat panel */}
      <section className="flex min-h-0 flex-col rounded-xl border border-surface-border bg-surface-card shadow-sm">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-surface-border px-4 py-3">
          <div className="min-w-0">
            <h1 className="text-base font-semibold text-fg-primary">
              {t('copilot.title')}
            </h1>
            <p className="text-xs text-fg-muted">
              {t('copilot.pageSubtitle')}
            </p>
          </div>
          <div
            className="flex shrink-0 items-center gap-2 text-xs text-fg-muted"
            title={status.detail}
          >
            <span className={clsx('inline-block h-2 w-2 rounded-full', STATUS_DOT[status.tone])} />
            {statusLabel}
            {status.showAiEstateLink && canWriteSettings() ? (
              <Link
                href={AI_ESTATE_HREF}
                className="text-emerald-700 underline-offset-2 hover:underline [[data-theme=dark]_&]:text-emerald-300"
              >
                {t('aiEstate.connection.goToAiEstate')}
              </Link>
            ) : null}
          </div>
        </div>

        {/* Thread */}
        <div ref={scrollerRef} className="min-h-0 flex-1 overflow-y-auto p-4">
          {loadingThread ? (
            <div className="mx-auto flex max-w-3xl flex-col gap-3 py-8">
              <Skeleton className="h-16" />
              <Skeleton className="h-28" />
              <Skeleton className="h-20" />
            </div>
          ) : empty ? (
            <div className="mx-auto flex min-h-full max-w-2xl flex-col items-center justify-start py-8 text-center sm:justify-center">
              <h2 className="text-lg font-semibold text-fg-primary">
                {t('copilot.title')}
              </h2>
              <p className="mt-1 max-w-md text-sm text-fg-muted">
                {t('copilot.emptyHint')}
              </p>
              <div className="mt-6 grid w-full max-w-2xl grid-cols-1 gap-2 pb-4 sm:grid-cols-2">
                {SUGGESTED_PROMPTS.map((p) => (
                  <button
                    key={p.labelKey}
                    type="button"
                    onClick={() => void send(t(p.descKey))}
                    className="flex items-start gap-3 rounded-lg border border-surface-border bg-surface-subtle p-3 text-start transition-colors hover:border-emerald-500/40 hover:bg-surface-hover"
                  >
                    <span className="min-w-0">
                      <span className="block text-sm font-medium text-fg-primary">
                        {t(p.labelKey)}
                      </span>
                      <span className="mt-0.5 block text-xs text-fg-muted text-start">
                        {t(p.descKey)}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <ul className="mx-auto max-w-3xl space-y-4">
              <AnimatePresence initial={false}>
                {messages.map((m) => (
                  <motion.li
                    key={m.id}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    className={clsx(
                      'flex gap-3',
                      m.role === 'user' ? 'justify-end' : 'justify-start',
                    )}
                  >
                    {m.role === 'assistant' && (
                      <div className="flex h-8 w-8 flex-none items-center justify-center rounded-full bg-emerald-500/15 text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
                        ai
                      </div>
                    )}
                    <div
                      dir="auto"
                      className={clsx(
                        'max-w-[85%] min-w-0 overflow-visible rounded-2xl shadow-sm text-start',
                        m.role === 'user'
                          ? 'bg-emerald-500/15 px-4 py-3 text-fg-primary ring-1 ring-emerald-500/30'
                          : 'bg-surface-subtle px-5 py-4 sm:px-6 sm:py-5 text-fg-primary ring-1 ring-surface-border',
                      )}
                    >
                      {m.role === 'assistant' && m.notices && m.notices.length > 0 ? (
                        <ul className="mb-2 space-y-1 border-b border-surface-border pb-2">
                          {m.notices.map((n) => (
                            <li
                              key={n}
                              dir="ltr"
                              className="text-[11px] leading-snug text-amber-800 [[data-theme=dark]_&]:text-amber-200 ltr-isolate"
                            >
                              {n}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                      {m.role === 'assistant' ? (
                        <div className="overflow-visible pb-1">
                          {m.content ? (
                            <CopilotMarkdown text={m.content} dir={dir} />
                          ) : streamingId === m.id ? (
                            <TypingDots />
                          ) : null}
                          {streamingId === m.id && m.content ? (
                            <span
                              aria-hidden
                              className="ms-0.5 inline-block h-4 w-0.5 translate-y-0.5 animate-pulse bg-emerald-500 align-middle"
                            />
                          ) : null}
                          {m.content && streamingId !== m.id ? (
                            <div className="mt-2 flex justify-end">
                              <button
                                type="button"
                                onClick={() => void copyAssistant(m.id, m.content)}
                                className="rounded-md px-2 py-0.5 text-[11px] text-fg-muted transition-colors hover:bg-surface-hover hover:text-fg-primary"
                              >
                                {copiedId === m.id ? t('common.copied') : t('common.copy')}
                              </button>
                            </div>
                          ) : null}
                        </div>
                      ) : (
                        <p className="whitespace-pre-wrap break-words text-sm text-fg-primary">
                          {m.content}
                        </p>
                      )}

                      {m.citations && m.citations.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-1.5">
                          {m.citations.map((c, idx) => (
                            <span
                              key={idx}
                              className="inline-flex items-center gap-1 rounded-full border border-slate-700/70 bg-slate-900/60 px-2 py-0.5 text-[11px] text-slate-300"
                            >
                              <span className="text-slate-500">
                                {c.kind ?? 'ref'}:
                              </span>
                              {c.label}
                            </span>
                          ))}
                        </div>
                      )}

                      {m.suggestions && m.suggestions.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-2">
                          {m.suggestions.map((s, idx) => (
                            <button
                              key={idx}
                              dir="ltr"
                              onClick={() => void send(s)}
                              className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs text-emerald-800 [[data-theme=dark]_&]:text-emerald-200 transition-colors hover:bg-emerald-500/20 ltr-isolate"
                            >
                              {s}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    {m.role === 'user' && (
                      <div className="flex h-8 w-8 flex-none items-center justify-center rounded-full bg-slate-700 text-xs font-semibold text-slate-200">
                        You
                      </div>
                    )}
                  </motion.li>
                ))}
              </AnimatePresence>
              {sending && !streamingId && (
                <li className="flex justify-start gap-3">
                  <div className="flex h-8 w-8 flex-none items-center justify-center rounded-full bg-emerald-500/15 text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
                    ai
                  </div>
                  <div className="rounded-2xl bg-surface-hover px-4 py-3 ring-1 ring-surface-border">
                    <TypingDots />
                  </div>
                </li>
              )}
              {/* Outside the hosted demo a failed send produced no reply at
                  all: the analyst's question sat in the thread unanswered,
                  and the only signal anywhere was a header pill reading
                  "Demo mode". In the demo a scripted reply *was* substituted,
                  so "No answer" would be its own small lie — the pill
                  discloses that case instead. */}
              {error != null && !sending && !demo && (
                <li role="status" className="flex justify-start">
                  {isLlmNotConfigured(error) ? (
                    <div className="w-full space-y-2">
                      <LlmNotConfiguredCard error={error} />
                      {failedPrompt ? (
                        <button
                          type="button"
                          onClick={() => void send(failedPrompt, { replay: true })}
                          className="rounded border border-amber-400/40 px-2 py-1 text-xs font-medium text-amber-900 transition-colors hover:bg-amber-400/10 [[data-theme=dark]_&]:text-amber-100"
                        >
                          {t('common.retry')}
                        </button>
                      ) : null}
                    </div>
                  ) : (
                    <div className="w-full rounded-2xl border border-amber-500/30 bg-amber-500/5 px-4 py-3 text-sm text-amber-900 [[data-theme=dark]_&]:text-amber-200">
                      <p>
                        <span className="font-semibold">No answer:</span>{' '}
                        {describeApiFailure(error, { subject: 'copilot reply' })}
                      </p>
                      {failedPrompt && (
                        <button
                          type="button"
                          onClick={() => void send(failedPrompt, { replay: true })}
                          className="mt-2 rounded border border-amber-400/40 px-2 py-1 text-xs font-medium transition-colors hover:bg-amber-400/10"
                        >
                          {t('common.retry')}
                        </button>
                      )}
                    </div>
                  )}
                </li>
              )}
            </ul>
          )}
        </div>

        {/* Composer */}
        <div className="border-t border-surface-border p-3">
          <div className="mx-auto flex max-w-3xl items-end gap-2 rounded-xl border border-surface-border bg-surface-subtle p-2 focus-within:border-emerald-500/50">
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={onKeyDown}
              rows={1}
              placeholder={t('copilot.placeholderPage')}
              className="flex-1 resize-none bg-transparent px-2 py-2 text-sm text-fg-primary placeholder:text-fg-subtle outline-none text-start"
            />
            <button
              onClick={() => void send(input)}
              disabled={!input.trim() || sending}
              className={clsx(
                'flex-none rounded-lg px-3 py-2 text-sm font-semibold transition-colors',
                input.trim() && !sending
                  ? 'bg-emerald-500 text-emerald-950 hover:bg-emerald-400'
                  : 'bg-surface-hover text-fg-subtle',
              )}
            >
              {sending ? '…' : t('copilot.send')}
            </button>
          </div>
          <p className="mx-auto mt-1.5 max-w-3xl px-1 text-[11px] text-fg-subtle text-start">
            {t('copilot.composerHint')}
          </p>
        </div>
      </section>
    </div>
  );
}

function TypingDots() {
  return (
    <span className="inline-flex items-center gap-1" aria-label="Assistant is typing">
      {[0, 1, 2].map((i) => (
        <motion.span
          key={i}
          className="block h-1.5 w-1.5 rounded-full bg-slate-400"
          animate={{ opacity: [0.2, 1, 0.2] }}
          transition={{ duration: 1.1, repeat: Infinity, delay: i * 0.18 }}
        />
      ))}
    </span>
  );
}
