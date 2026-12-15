import { ApiError, type LlmStatus } from "@/lib/api";

/** Stable code returned when the tenant has no AI Estate credential. */
export const LLM_NOT_CONFIGURED = "llm_not_configured";

/** True when /llm/status says a live call is possible (usable credential). */
export function llmStatusIsLive(llm: LlmStatus | undefined | null): boolean {
  return Boolean(llm && llm.effective_path === "live");
}

/** Credential row exists but AISOC_CREDENTIAL_KEY is missing/mismatched. */
export const LLM_CREDENTIAL_UNREADABLE = "llm_credential_unreadable";

const LLM_CONFIG_CODES = new Set([LLM_NOT_CONFIGURED, LLM_CREDENTIAL_UNREADABLE]);

function codeOf(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const record = value as { code?: unknown; detail?: { code?: unknown } };
  if (typeof record.code === "string" && LLM_CONFIG_CODES.has(record.code)) {
    return record.code;
  }
  if (
    typeof record.detail?.code === "string" &&
    LLM_CONFIG_CODES.has(record.detail.code)
  ) {
    return record.detail.code;
  }
  return null;
}

/** True when a response body (object or JSON text) is a missing/unreadable credential state. */
export function isLlmNotConfiguredPayload(value: unknown): boolean {
  if (typeof value === "string") {
    try {
      return codeOf(JSON.parse(value)) !== null;
    } catch {
      return (
        value.includes(LLM_NOT_CONFIGURED) ||
        value.includes(LLM_CREDENTIAL_UNREADABLE)
      );
    }
  }
  return codeOf(value) !== null;
}

/** True for an ApiError or thrown value that carries llm_not_configured / llm_credential_unreadable. */
export function isLlmNotConfigured(error: unknown): boolean {
  if (error instanceof ApiError) {
    if (isLlmNotConfiguredPayload(error.body)) return true;
    if (
      (error.status === 424 || error.status === 409) &&
      (error.message.includes(LLM_NOT_CONFIGURED) ||
        error.message.includes(LLM_CREDENTIAL_UNREADABLE))
    ) {
      return true;
    }
  }
  return isLlmNotConfiguredPayload(error);
}

/** Extract the stable refusal code when present. */
export function llmConfigErrorCode(error: unknown): string | null {
  if (error instanceof ApiError) {
    const fromBody = codeOf(
      (() => {
        if (!error.body) return null;
        try {
          return JSON.parse(error.body);
        } catch {
          return { code: error.body.includes(LLM_CREDENTIAL_UNREADABLE)
            ? LLM_CREDENTIAL_UNREADABLE
            : error.body.includes(LLM_NOT_CONFIGURED)
              ? LLM_NOT_CONFIGURED
              : undefined };
        }
      })(),
    );
    if (fromBody) return fromBody;
    if (error.message.includes(LLM_CREDENTIAL_UNREADABLE)) {
      return LLM_CREDENTIAL_UNREADABLE;
    }
    if (error.message.includes(LLM_NOT_CONFIGURED)) {
      return LLM_NOT_CONFIGURED;
    }
  }
  return codeOf(error);
}
