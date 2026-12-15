import type { CopilotMessage } from './api';

/** Provenance travels with persisted messages as well as the first response. */
export interface CopilotProvenance {
  source?: 'llm' | 'template' | null;
  notice?: string | null;
  grounding?: { uncited?: string[] } | null;
  data_access?: Array<{ status: string; truncated?: boolean }>;
}

export type PresentedCopilotMessage = CopilotMessage & {
  /** Honesty banners — rendered beside the bubble, never spliced into prose. */
  notices?: string[];
};

/**
 * Collect provenance warnings for the UI without rewriting the model answer.
 *
 * Older builds prepended English notices into `content` with a `---` divider,
 * which broke RTL Persian replies and made every conversational turn look
 * like a failed investigation. Notices stay metadata; the bubble stays prose.
 */
export function presentCopilotReply(
  reply: CopilotMessage & CopilotProvenance,
  metadata: CopilotProvenance = reply,
): PresentedCopilotMessage {
  if (reply.role !== 'assistant') return reply;
  const notices: string[] = [];
  if (metadata.notice) notices.push(metadata.notice);
  if (metadata.source === 'template' && !metadata.notice) {
    notices.push(
      'This reply came from a built-in template, not a language model, and is not analysis of your environment.',
    );
  }
  if (metadata.data_access?.some((read) => read.status !== 'ok')) {
    notices.push(
      'Some data could not be checked. A failed read is not evidence of no activity.',
    );
  }
  if (metadata.data_access?.some((read) => read.truncated)) {
    notices.push(
      'Evidence was truncated. This answer does not cover all matching records.',
    );
  }
  const uncited = metadata.grounding?.uncited ?? [];
  if (uncited.length > 0) {
    notices.push(
      `Not supported by anything this answer was given: ${uncited.join(', ')}. Verify before acting.`,
    );
  }
  // Strip a legacy prepended banner if an older agent already baked one in.
  const content = stripLegacyNoticeBanner(reply.content);
  // Older persisted turns were cut at max_tokens with no length notice —
  // unfinished markdown (a lone ``**``, open fence) is the visible scar.
  if (looksLikeIncompleteMarkdown(content)) {
    notices.push(
      'This reply looks incomplete (stopped mid-formatting). Ask the copilot to continue.',
    );
  }
  const unique = [...new Set(notices)];
  if (unique.length === 0 && content === reply.content) return reply;
  return unique.length > 0
    ? { ...reply, content, notices: unique }
    : { ...reply, content };
}

export function presentCopilotResponse(
  response: { reply: CopilotMessage } & CopilotProvenance,
): PresentedCopilotMessage {
  return presentCopilotReply(response.reply, response);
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
