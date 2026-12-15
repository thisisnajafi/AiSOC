/**
 * Consume `/api/v1/copilot/chat/stream` NDJSON and drive a progressive reply.
 */

import { ApiError, copilotApi, type CopilotChatRequest, type CopilotMessage } from '@/lib/api';
import {
  presentCopilotReply,
  type CopilotProvenance,
  type PresentedCopilotMessage,
} from '@/lib/copilotReply';

export type StreamFrame = {
  delta?: string;
  done?: boolean;
  conversationId?: string;
  messageId?: string;
  source?: CopilotProvenance['source'];
  notice?: string | null;
  notices?: CopilotProvenance['notices'];
  grounding?: CopilotProvenance['grounding'];
  data_access?: CopilotProvenance['data_access'];
  citations?: CopilotMessage['citations'];
  suggestions?: string[];
};

export type StreamHandlers = {
  onMeta?: (meta: CopilotProvenance & { conversationId?: string }) => void;
  onDelta?: (fullText: string, delta: string) => void;
  onDone?: (result: {
    conversationId: string;
    message: PresentedCopilotMessage;
  }) => void;
};

function mapStoredMessage(raw: Record<string, unknown>): CopilotMessage {
  const createdAt =
    (typeof raw.createdAt === 'string' && raw.createdAt) ||
    (typeof raw.timestamp === 'string' && raw.timestamp) ||
    new Date().toISOString();
  return {
    id: String(raw.id ?? `m-${Date.now()}`),
    role: (raw.role as CopilotMessage['role']) || 'assistant',
    content: String(raw.content ?? ''),
    createdAt,
    citations: raw.citations as CopilotMessage['citations'],
    suggestions: raw.suggestions as string[] | undefined,
    notice: typeof raw.notice === 'string' ? raw.notice : null,
  };
}

/** Normalize messages from GET /conversations/:id (timestamp vs createdAt). */
export function normalizeConversationMessages(
  messages: Array<Record<string, unknown> | CopilotMessage>,
): PresentedCopilotMessage[] {
  return messages.map((m) => {
    const base = mapStoredMessage(m as Record<string, unknown>);
    return presentCopilotReply({
      ...base,
      ...(m as CopilotProvenance),
    });
  });
}

export async function streamCopilotChat(
  req: CopilotChatRequest,
  handlers: StreamHandlers,
  signal?: AbortSignal,
): Promise<void> {
  const res = await copilotApi.streamChat(req, signal);
  if (!res.ok) {
    const detail = await res.text().catch(() => res.statusText);
    throw new ApiError(detail || `Copilot stream failed (${res.status})`, res.status, detail);
  }
  if (!res.body) {
    throw new Error('Copilot stream returned no body');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let content = '';
  let conversationId = req.conversationId ?? '';
  let messageId = `a-${Date.now()}`;
  let meta: CopilotProvenance = {};
  let citations: CopilotMessage['citations'];
  let suggestions: string[] | undefined;

  const flushLine = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let frame: StreamFrame;
    try {
      frame = JSON.parse(trimmed) as StreamFrame;
    } catch {
      return;
    }
    if (
      frame.source !== undefined ||
      frame.notice !== undefined ||
      frame.notices !== undefined ||
      frame.grounding !== undefined ||
      frame.data_access !== undefined
    ) {
      meta = {
        source: frame.source ?? meta.source,
        notice: frame.notice ?? meta.notice,
        notices: frame.notices ?? meta.notices,
        grounding: frame.grounding ?? meta.grounding,
        data_access: frame.data_access ?? meta.data_access,
      };
    }
    if (frame.citations) citations = frame.citations;
    if (frame.suggestions) suggestions = frame.suggestions;
    if (frame.conversationId) conversationId = frame.conversationId;
    if (frame.messageId) messageId = frame.messageId;
    if (
      frame.conversationId ||
      frame.source !== undefined ||
      frame.notice !== undefined ||
      frame.notices !== undefined ||
      frame.grounding !== undefined ||
      frame.data_access !== undefined
    ) {
      handlers.onMeta?.({ ...meta, conversationId: conversationId || frame.conversationId });
    }
    if (typeof frame.delta === 'string' && frame.delta.length > 0) {
      content += frame.delta;
      handlers.onDelta?.(content, frame.delta);
    }
    if (frame.done) {
      const reply = presentCopilotReply(
        {
          id: messageId,
          role: 'assistant',
          content,
          createdAt: new Date().toISOString(),
          citations,
          suggestions,
          ...meta,
        },
        meta,
      );
      handlers.onDone?.({
        conversationId: conversationId || req.conversationId || messageId,
        message: reply,
      });
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) flushLine(line);
  }
  if (buffer.trim()) flushLine(buffer);
}
