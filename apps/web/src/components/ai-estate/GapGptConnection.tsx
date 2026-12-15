"use client";

/**
 * The tenant's AI calls go to GapGPT. The operator picks a model from the
 * catalogue that endpoint publishes, saves it, and copilot plus the
 * contextual actions use that saved model.
 *
 * The key is write-only. A saved row says whether a key exists, never what
 * it is. Leaving the field blank on a later save keeps the stored key.
 */

import { useEffect, useState } from "react";
import { useLocale } from "@/components/i18n/LocaleProvider";
import { ApiError, deploymentApi, type LlmCredentialView } from "@/lib/api";

const GAPGPT_BASE = "https://api.gapgpt.app/v1";

function isGapGpt(credential: LlmCredentialView | null): boolean {
  return (credential?.base_url ?? "").includes("api.gapgpt.app");
}

function detailOf(err: unknown, fallback: string): string {
  if (err instanceof ApiError && err.body) {
    try {
      const parsed = JSON.parse(err.body) as { detail?: unknown };
      if (typeof parsed.detail === "string") return parsed.detail;
    } catch {
      // The body was not JSON.
    }
  }
  return err instanceof Error ? err.message : fallback;
}

const fieldClass =
  "mt-1 w-full rounded-lg border border-surface-border bg-surface-card px-3 py-2 text-sm text-fg-primary placeholder:text-fg-subtle";

export function GapGptConnection() {
  const { t } = useLocale();
  const [credential, setCredential] = useState<LlmCredentialView | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState("");
  const [models, setModels] = useState<{ id: string; name?: string | null }[]>([]);
  const [listing, setListing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    deploymentApi
      .getLlmCredential()
      .then((row) => {
        if (cancelled) return;
        setCredential(row);
        if (isGapGpt(row) && row?.model) setModel(row.model);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(detailOf(err, t("aiEstate.connection.unreachable")));
      });
    return () => {
      cancelled = true;
    };
  }, [t]);

  async function loadModels() {
    setListing(true);
    setError(null);
    setMessage(null);
    try {
      const result = await deploymentApi.discoverLlmModels({
        provider: "custom",
        base_url: GAPGPT_BASE,
        api_key: apiKey.trim() || null,
      });
      if (result.outcome !== "ok") {
        setModels([]);
        setError(result.detail || t("aiEstate.connection.listFailed"));
        return;
      }
      setModels(result.models);
      setModel((current) => current || result.models[0]?.id || "");
      setMessage(
        result.models.length
          ? t("aiEstate.connection.modelsFrom", { n: result.models.length })
          : t("aiEstate.connection.noModels"),
      );
    } catch (err) {
      setError(detailOf(err, t("aiEstate.connection.unreachable")));
    } finally {
      setListing(false);
    }
  }

  async function save() {
    if (!model) {
      setError(t("aiEstate.connection.chooseFirst"));
      return;
    }
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const saved = await deploymentApi.upsertLlmCredential({
        provider: "custom",
        base_url: GAPGPT_BASE,
        model,
        api_key: apiKey.trim() || null,
        enabled: true,
      });
      setCredential(saved);
      setApiKey("");
      setMessage(t("aiEstate.connection.saved", { model: saved.model ?? model }));
    } catch (err) {
      setError(detailOf(err, t("aiEstate.connection.unreachable")));
    } finally {
      setSaving(false);
    }
  }

  const savedHere = isGapGpt(credential);

  return (
    <section className="mb-6 space-y-3 rounded-xl border border-surface-border bg-surface-card p-4">
      <header>
        <h2 className="font-semibold text-fg-primary">{t("aiEstate.connection.title")}</h2>
        <p className="mt-1 text-sm text-fg-muted">{t("aiEstate.connection.intro")}</p>
      </header>

      <label className="block text-sm">
        <span className="text-fg-secondary">{t("aiEstate.connection.provider")}</span>
        <input readOnly value="GapGPT" className={fieldClass} />
        <span dir="ltr" className="mt-1 block text-xs text-fg-subtle">{GAPGPT_BASE}</span>
      </label>

      <label className="block text-sm">
        <span className="text-fg-secondary">
          {t("aiEstate.connection.apiKey")}
          {savedHere && credential?.has_api_key ? t("aiEstate.connection.apiKeyStored") : ""}
        </span>
        <input
          type="password"
          autoComplete="off"
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          placeholder="sk-…"
          className={`${fieldClass} font-mono`}
        />
        <span className="mt-1 block text-xs text-fg-subtle">
          {t("aiEstate.connection.apiKeyHint")}
        </span>
      </label>

      <div className="flex flex-wrap items-end gap-2">
        <label className="block min-w-[16rem] flex-1 text-sm">
          <span className="text-fg-secondary">{t("aiEstate.connection.model")}</span>
          <select value={model} onChange={(e) => setModel(e.target.value)} dir="ltr" className={fieldClass}>
            <option value="">{models.length ? t("aiEstate.connection.selectModel") : t("aiEstate.connection.loadPlaceholder")}</option>
            {model && !models.some((entry) => entry.id === model) ? (
              <option value={model}>{model}</option>
            ) : null}
            {models.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.name && entry.name !== entry.id ? `${entry.name} (${entry.id})` : entry.id}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          onClick={() => void loadModels()}
          disabled={listing}
          className="rounded-lg border border-surface-border bg-surface-subtle px-3 py-2 text-sm text-fg-primary disabled:opacity-50"
        >
          {listing ? t("aiEstate.connection.loading") : t("aiEstate.connection.loadModels")}
        </button>
        <button
          type="button"
          onClick={() => void save()}
          disabled={saving || !model}
          className="rounded-lg bg-brand-600 px-3 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          {saving ? t("aiEstate.connection.saving") : t("aiEstate.connection.save")}
        </button>
      </div>

      {savedHere && credential?.model ? (
        <p className="text-xs text-fg-subtle">{t("aiEstate.connection.currentlySaved", { model: credential.model })}</p>
      ) : null}
      {message ? <p className="text-sm text-fg-secondary">{message}</p> : null}
      {error ? <p className="text-sm text-red-700">{error}</p> : null}
    </section>
  );
}
