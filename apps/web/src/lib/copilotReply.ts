import type { CopilotMessage } from './api';

/** Provenance travels with persisted messages as well as the first response. */
export interface CopilotProvenance {
  source?: 'llm' | 'template' | null;
  notice?: string | null;
  /** Structured honesty notices from newer agents builds. */
  notices?: CopilotNoticeInput[];
  grounding?: { uncited?: string[] } | null;
  data_access?: Array<{ status: string; truncated?: boolean }>;
}

/** Wire / stored notice: structured object or legacy English string. */
export type CopilotNoticeInput =
  | string
  | {
      kind: string;
      claims?: string[];
      text?: string;
    };

/**
 * Normalized notice the dock and full page render.
 * ``general_knowledge`` is a muted label; ``unsupported_claim`` is a warning.
 * ``legacy`` keeps older English banner strings working.
 */
export type CopilotNotice =
  | { kind: 'general_knowledge' }
  | { kind: 'unsupported_claim'; claims: string[] }
  | { kind: 'template'; text?: string }
  | { kind: 'data_access_failed' }
  | { kind: 'evidence_truncated' }
  | { kind: 'incomplete' }
  | { kind: 'length'; text: string }
  | { kind: 'legacy'; text: string };

export type PresentedCopilotMessage = CopilotMessage & {
  /** Honesty banners — rendered beside the bubble, never spliced into prose. */
  notices?: CopilotNotice[];
};

const GENERAL_KNOWLEDGE_LEGACY =
  /^No environment data was read for this reply; it is not an investigation of your estate\.?/i;
const UNSUPPORTED_LEGACY =
  /^Not supported by anything this answer was given:\s*(.+?)\.\s*Verify before acting\.?$/i;

/**
 * Collect provenance warnings for the UI without rewriting the model answer.
 *
 * Older builds prepended English notices into `content` with a `---` divider,
 * which broke RTL Persian replies and made every conversational turn look
 * like a failed investigation. Notices stay metadata; the bubble stays prose.
 *
 * Newer agents send structured ``notices`` with a stable ``kind`` so the UI
 * can translate and style them. Legacy string ``notice`` / client-derived
 * banners are still accepted.
 */
export function presentCopilotReply(
  reply: CopilotMessage & CopilotProvenance,
  metadata: CopilotProvenance = reply,
): PresentedCopilotMessage {
  if (reply.role !== 'assistant') {
    return reply as PresentedCopilotMessage;
  }

  const notices: CopilotNotice[] = [];
  const seen = new Set<string>();

  const push = (notice: CopilotNotice) => {
    const key = noticeKey(notice);
    if (seen.has(key)) return;
    seen.add(key);
    notices.push(notice);
  };

  const structured = metadata.notices;
  let usedStructured = false;
  if (Array.isArray(structured) && structured.length > 0) {
    for (const raw of structured) {
      const normalized = normalizeNoticeInput(raw);
      if (normalized) {
        usedStructured = true;
        push(normalized);
      }
    }
  }

  if (!usedStructured) {
    if (metadata.notice) {
      const fromLegacy = normalizeNoticeInput(metadata.notice);
      if (fromLegacy) push(fromLegacy);
    }
    if (metadata.source === 'template' && !metadata.notice) {
      push({
        kind: 'legacy',
        text: 'This reply came from a built-in template, not a language model, and is not analysis of your environment.',
      });
    }
    if (metadata.data_access?.some((read) => read.status !== 'ok')) {
      push({ kind: 'data_access_failed' });
    }
    if (metadata.data_access?.some((read) => read.truncated)) {
      push({ kind: 'evidence_truncated' });
    }
    const uncited = metadata.grounding?.uncited ?? [];
    if (uncited.length > 0) {
      push({ kind: 'unsupported_claim', claims: uncited });
    }
  }

  // Strip a legacy prepended banner if an older agent already baked one in.
  const content = stripLegacyNoticeBanner(reply.content);
  // Older persisted turns were cut at max_tokens with no length notice —
  // unfinished markdown (a lone ``**``, open fence) is the visible scar.
  if (looksLikeIncompleteMarkdown(content)) {
    push({ kind: 'incomplete' });
  }

  if (notices.length === 0 && content === reply.content) {
    return reply as PresentedCopilotMessage;
  }
  const presented: PresentedCopilotMessage = {
    id: reply.id,
    role: reply.role,
    content,
    createdAt: reply.createdAt,
    citations: reply.citations,
    suggestions: reply.suggestions,
    notice: reply.notice,
  };
  if (notices.length > 0) presented.notices = notices;
  return presented;
}

export function presentCopilotResponse(
  response: { reply: CopilotMessage } & CopilotProvenance,
): PresentedCopilotMessage {
  return presentCopilotReply(response.reply, response);
}

function noticeKey(notice: CopilotNotice): string {
  if (notice.kind === 'unsupported_claim') {
    return `${notice.kind}:${notice.claims.join(',')}`;
  }
  if (notice.kind === 'legacy' || notice.kind === 'length' || notice.kind === 'template') {
    return `${notice.kind}:${'text' in notice ? notice.text ?? '' : ''}`;
  }
  return notice.kind;
}

export function normalizeNoticeInput(raw: CopilotNoticeInput): CopilotNotice | null {
  if (typeof raw === 'string') {
    const text = raw.trim();
    if (!text) return null;
    if (GENERAL_KNOWLEDGE_LEGACY.test(text)) {
      return { kind: 'general_knowledge' };
    }
    const unsupported = text.match(UNSUPPORTED_LEGACY);
    if (unsupported) {
      const claims = unsupported[1]
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean);
      return { kind: 'unsupported_claim', claims };
    }
    if (/could not be checked/i.test(text)) {
      return { kind: 'data_access_failed' };
    }
    if (/Evidence was truncated/i.test(text)) {
      return { kind: 'evidence_truncated' };
    }
    if (/built-in template/i.test(text)) {
      return { kind: 'template', text };
    }
    return { kind: 'legacy', text };
  }
  if (!raw || typeof raw !== 'object' || typeof raw.kind !== 'string') {
    return null;
  }
  switch (raw.kind) {
    case 'general_knowledge':
      return { kind: 'general_knowledge' };
    case 'unsupported_claim':
      return {
        kind: 'unsupported_claim',
        claims: Array.isArray(raw.claims) ? raw.claims.map(String) : [],
      };
    case 'data_access_failed':
      return { kind: 'data_access_failed' };
    case 'evidence_truncated':
      return { kind: 'evidence_truncated' };
    case 'incomplete':
      return { kind: 'incomplete' };
    case 'template':
      return { kind: 'template', text: raw.text };
    case 'length':
      return raw.text ? { kind: 'length', text: raw.text } : null;
    case 'legacy':
      return raw.text ? { kind: 'legacy', text: raw.text } : null;
    default:
      return raw.text
        ? { kind: 'legacy', text: raw.text }
        : { kind: 'legacy', text: raw.kind };
  }
}

/** True when the notice should use warning (amber) chrome rather than muted. */
export function isWarningNotice(notice: CopilotNotice): boolean {
  return (
    notice.kind === 'unsupported_claim' ||
    notice.kind === 'data_access_failed' ||
    notice.kind === 'evidence_truncated' ||
    notice.kind === 'incomplete' ||
    notice.kind === 'template' ||
    notice.kind === 'length' ||
    notice.kind === 'legacy'
  );
}

const LEGACY_BANNER =
  /^No environment data was read for this reply; it is not an investigation of your estate\.\s*(?:\n+---\n+)?/i;

function stripLegacyNoticeBanner(content: string): string {
  const trimmed = content.replace(LEGACY_BANNER, '').trimStart();
  // Also drop a leading --- block if the notice was already removed upstream.
  if (trimmed.startsWith('---\n')) return trimmed.slice(4).trimStart();
  return trimmed;
}

/** Heuristic for answers that stopped mid-token / mid-markdown markup. */
function looksLikeIncompleteMarkdown(content: string): boolean {
  const trimmed = content.trimEnd();
  if (!trimmed) return false;
  if (/(?:^|\n)\s*[-*]\s+\*\*\s*$/.test(trimmed)) return true;
  if (/\*\*\s*$/.test(trimmed) && (trimmed.match(/\*\*/g) ?? []).length % 2 === 1) {
    return true;
  }
  const fences = trimmed.match(/```/g) ?? [];
  return fences.length % 2 === 1;
}
