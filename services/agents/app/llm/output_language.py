"""Runtime language instruction for LLM system prompts.

``AISOC_OUTPUT_LANGUAGE`` asks the model to write analyst-facing prose in a
configured language without changing the locked prompt registry. The
instruction is composed at call time — the same shape as the triage
injection ``system_rule(nonce)`` — so prompt hashes, versions and the lock
file stay untouched.

When unset, empty, or English, callers receive their system prompt unchanged.
When set to Persian (``fa`` / ``fa-IR`` / ``persian`` / ``farsi``), a standing
block is appended that keeps technical terms, field names, JSON keys and
verdict enums in English so downstream parsers do not break.
"""

from __future__ import annotations

import os

# Brace-free on purpose: some callers still run ``str.format`` on assembled
# system text (``report_writer.system``). A ``{case_id}``-style placeholder
# here would raise or silently corrupt the prompt.
_FA_INSTRUCTION = (
    "Output language: Write all analyst-facing prose in Persian (Farsi). "
    "Keep technical and security terms in English "
    "(SIEM, SOAR, alert, incident, triage, MITRE ATT&CK, IOC, playbook, Sigma, Kafka, and similar). "
    "Keep field names, JSON keys, verdict enum literals, Markdown section headings the application parses, "
    "and MITRE technique IDs exactly as specified in English so structured parsing does not break."
)

_PERSIAN_ALIASES = frozenset({"fa", "fa-ir", "persian", "farsi"})
_ENGLISH_ALIASES = frozenset({"", "en", "en-us", "en-gb", "english"})


def output_language() -> str | None:
    """Return a normalized language code, or None when English/default applies."""
    raw = (os.environ.get("AISOC_OUTPUT_LANGUAGE") or "").strip().lower()
    if raw in _ENGLISH_ALIASES:
        return None
    if raw in _PERSIAN_ALIASES:
        return "fa"
    # Unknown values: fail open to English rather than injecting a language
    # the model was never instructed for. Operators can set a known code.
    return None


def output_language_instruction() -> str:
    """Empty when no override; otherwise a short standing system block."""
    code = output_language()
    if code == "fa":
        return _FA_INSTRUCTION
    return ""


def apply_output_language(system: str) -> str:
    """Append the language instruction when configured; otherwise return ``system``."""
    instruction = output_language_instruction()
    if not instruction:
        return system
    if not system:
        return instruction
    return f"{system}\n\n{instruction}"
