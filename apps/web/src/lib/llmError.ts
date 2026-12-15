import { ApiError } from "@/lib/api";

/** Stable code returned when the tenant has no AI Estate credential. */
export const LLM_NOT_CONFIGURED = "llm_not_configured";

function codeOf(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const record = value as { code?: unknown; detail?: { code?: unknown } };
  if (record.code === LLM_NOT_CONFIGURED) return LLM_NOT_CONFIGURED;
  if (record.detail?.code === LLM_NOT_CONFIGURED) return LLM_NOT_CONFIGURED;
  return null;
}

/** True when a response body (object or JSON text) is the missing-credential state. */
export function isLlmNotConfiguredPayload(value: unknown): boolean {
  if (typeof value === "string") {
    try {
      return codeOf(JSON.parse(value)) === LLM_NOT_CONFIGURED;
    } catch {
      return value.includes(LLM_NOT_CONFIGURED);
    }
  }
  return codeOf(value) === LLM_NOT_CONFIGURED;
}

/** True for an ApiError or thrown value that carries llm_not_configured. */
export function isLlmNotConfigured(error: unknown): boolean {
  if (error instanceof ApiError) {
    if (isLlmNotConfiguredPayload(error.body)) return true;
    if (
      (error.status === 424 || error.status === 409) &&
      error.message.includes(LLM_NOT_CONFIGURED)
    ) {
      return true;
    }
  }
  return isLlmNotConfiguredPayload(error);
}
