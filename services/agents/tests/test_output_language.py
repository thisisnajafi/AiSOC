"""AISOC_OUTPUT_LANGUAGE appends a Persian instruction without touching the lock."""

from __future__ import annotations

import pytest

from app.llm.output_language import (
    apply_output_language,
    output_language,
    output_language_instruction,
)


@pytest.mark.parametrize("value", [None, "", "en", "EN", "english", "en-US"])
def test_english_or_unset_is_a_no_op(monkeypatch: pytest.MonkeyPatch, value: str | None) -> None:
    if value is None:
        monkeypatch.delenv("AISOC_OUTPUT_LANGUAGE", raising=False)
    else:
        monkeypatch.setenv("AISOC_OUTPUT_LANGUAGE", value)
    base = "You are a triage agent."
    assert output_language() is None
    assert output_language_instruction() == ""
    assert apply_output_language(base) is base or apply_output_language(base) == base


@pytest.mark.parametrize("value", ["fa", "fa-IR", "persian", "Farsi"])
def test_persian_appends_instruction(monkeypatch: pytest.MonkeyPatch, value: str) -> None:
    monkeypatch.setenv("AISOC_OUTPUT_LANGUAGE", value)
    assert output_language() == "fa"
    instruction = output_language_instruction()
    assert "Persian" in instruction
    assert "JSON keys" in instruction
    assert "verdict" in instruction.lower()
    assert "{" not in instruction
    assert "}" not in instruction
    out = apply_output_language("BASE")
    assert out.startswith("BASE")
    assert "Persian" in out


def test_unknown_code_fails_open_to_english(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AISOC_OUTPUT_LANGUAGE", "de")
    assert output_language() is None
    assert apply_output_language("x") == "x"


def test_call_time_env_read(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("AISOC_OUTPUT_LANGUAGE", raising=False)
    assert "Persian" not in apply_output_language("s")
    monkeypatch.setenv("AISOC_OUTPUT_LANGUAGE", "fa")
    assert "Persian" in apply_output_language("s")
