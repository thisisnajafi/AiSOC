/**
 * Locales the console ships, and which way they read.
 *
 * Wave 2, Phase 9.3 — extended for Persian (fa) as the product default.
 *
 * Deliberately no i18n library. The console needs a lookup, a fallback and a
 * direction; a runtime dependency for that would add a resolution chain,
 * a provider and a bundle cost to replace about forty lines. If pluralisation
 * rules or message interpolation grow past what `Intl` gives, that is the
 * point to reconsider — and it is a smaller change than removing a library
 * already wired through every component.
 *
 * `dir` is metadata rather than a guess from the language tag, because the
 * mapping is not derivable: Kurdish is written both ways depending on script.
 *
 * **BASE_LOCALE vs DEFAULT_LOCALE.** `en` remains the catalogue source of
 * truth (every key exists there; coverage is measured against it). `fa` is
 * the first-paint / no-preference default so a fresh console is Persian RTL.
 */

export type LocaleCode = 'en' | 'fa' | 'ar';

export interface LocaleMeta {
  code: LocaleCode;
  /** Endonym: what speakers call the language, which is what they look for. */
  label: string;
  dir: 'ltr' | 'rtl';
  /** BCP 47 tag used for `Intl` and `<html lang>`. */
  bcp47: string;
}

export const LOCALES: Record<LocaleCode, LocaleMeta> = {
  en: { code: 'en', label: 'English', dir: 'ltr', bcp47: 'en' },
  /**
   * Product default. Full catalogue; RTL. Technical SOC terms stay in
   * English inside the Persian sentences (SIEM, alert, triage, …).
   */
  fa: { code: 'fa', label: 'فارسی', dir: 'rtl', bcp47: 'fa-IR' },
  /**
   * The original RTL pilot locale — kept as a deep partial so the fallback
   * path stays exercised on a real surface (`settings.*` untranslated).
   */
  ar: { code: 'ar', label: 'العربية', dir: 'rtl', bcp47: 'ar' },
};

/** Catalogue source of truth — every key exists here. */
export const BASE_LOCALE: LocaleCode = 'en';

/** First-paint / no-preference locale. */
export const DEFAULT_LOCALE: LocaleCode = 'fa';

export function isLocaleCode(value: string): value is LocaleCode {
  return Object.prototype.hasOwnProperty.call(LOCALES, value);
}

/**
 * Pick the best supported locale for a list of preferences.
 *
 * Matches on the primary subtag, so `fa-IR` resolves to `fa`. Unknown
 * preferences fall through to the product default rather than to an
 * arbitrary supported locale.
 */
export function negotiateLocale(preferred: readonly string[]): LocaleCode {
  for (const candidate of preferred) {
    const primary = candidate.toLowerCase().split('-')[0];
    if (isLocaleCode(primary)) return primary;
  }
  return DEFAULT_LOCALE;
}
