/**
 * Translation lookup, locale-aware formatting, and direction.
 *
 * Wave 2, Phase 9.3 — extended for Persian (fa) as the product default.
 *
 * The decisions worth stating
 * ---------------------------
 * **A missing key renders the key, not a blank.** A blank label looks like a
 * layout bug and gets filed as one; `alerts.loadFailedHint` on screen tells
 * whoever sees it exactly what to add, and is impossible to mistake for
 * finished copy. The same reasoning as the honest-state rule for panels: the
 * failure must be legible as a failure.
 *
 * **Fallback is to the base locale, then to the key.** A partially
 * translated locale is the normal state of every real deployment, so the
 * fallback path is not an edge case — the pilot locale deliberately leaves
 * `settings.*` untranslated so it is exercised by a real locale on a real
 * surface rather than only in a test.
 *
 * **Formatting goes through `Intl`, never through string templates.**
 * `${n.toFixed(1)}%` is a decimal point an Arabic or German reader does not
 * use, and a date built by concatenation is a month order that means a
 * different day somewhere else. These are the bugs that make a translated
 * console feel machine-made.
 */

import { BASE_LOCALE, LOCALES, type LocaleCode } from './locales';
import { en } from './messages/en';
import { fa } from './messages/fa';
import { ar } from './messages/ar';

const CATALOGUES: Record<LocaleCode, unknown> = { en, fa, ar };

/** Walk a dotted path, returning a string only if the leaf is one. */
function lookup(catalogue: unknown, path: string): string | undefined {
  let current: unknown = catalogue;
  for (const part of path.split('.')) {
    if (typeof current !== 'object' || current === null || !(part in current)) return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return typeof current === 'string' ? current : undefined;
}

/**
 * Substitute `{name}` placeholders.
 *
 * Values are inserted as text and never parsed, so a translated string can
 * never become markup. A placeholder with no value is left **as written**
 * rather than blanked, so the gap is visible in the sentence instead of
 * producing a confident claim with a hole in it.
 */
function interpolate(template: string, values?: Record<string, string | number>): string {
  if (!values) return template;
  return template.replace(/\{(\w+)\}/g, (whole, key: string) =>
    Object.prototype.hasOwnProperty.call(values, key) ? String(values[key]) : whole,
  );
}

export function translate(
  locale: LocaleCode,
  key: string,
  values?: Record<string, string | number>,
): string {
  if (!key.trim()) {
    // A blank key is a caller bug, and returning "" would render nothing at
    // all — the one outcome indistinguishable from correct empty copy. Found
    // by a test asserting this function never returns an empty string.
    return '[missing key]';
  }

  const direct = lookup(CATALOGUES[locale], key);
  if (direct !== undefined) return interpolate(direct, values);

  const base = lookup(CATALOGUES[BASE_LOCALE], key);
  if (base !== undefined) return interpolate(base, values);

  // Neither catalogue has it. Render the key: a blank reads as a layout bug
  // and gets filed as one, while the key names exactly what is missing.
  return key;
}

/** Whether `key` exists in `locale` itself, as opposed to falling back. */
export function hasTranslation(locale: LocaleCode, key: string): boolean {
  return lookup(CATALOGUES[locale], key) !== undefined;
}

export function direction(locale: LocaleCode): 'ltr' | 'rtl' {
  return LOCALES[locale].dir;
}

/**
 * Flip decorative ←/→ at the edges of a string for RTL UIs.
 *
 * Internal arrows in pipelines (`ingest → fuse`) stay put — those read as
 * LTR technical sequences. Edge arrows are CTA chrome ("← Back", "Open →").
 */
export function mirrorEdgeArrows(text: string): string {
  let out = text;
  const start = /^(←|→)(\s*)/;
  const end = /(\s*)(←|→)$/;
  const sm = out.match(start);
  if (sm) {
    out = `${sm[1] === '←' ? '→' : '←'}${sm[2]}${out.slice(sm[0].length)}`;
  }
  const em = out.match(end);
  if (em) {
    out = `${out.slice(0, out.length - em[0].length)}${em[1]}${em[2] === '←' ? '→' : '←'}`;
  }
  return out;
}

/** BCP 47 tag for `Intl` / `<html lang>` — prefers the meta table. */
export function bcp47(locale: LocaleCode): string {
  return LOCALES[locale].bcp47;
}

// ─── Formatting ───────────────────────────────────────────────────────────

export function formatNumber(
  locale: LocaleCode,
  value: number,
  options?: Intl.NumberFormatOptions & { persianDigits?: boolean },
): string {
  const { persianDigits, ...intlOptions } = options ?? {};
  const tag =
    persianDigits && locale === 'fa'
      ? 'fa-IR-u-nu-arabext'
      : LOCALES[locale].bcp47;
  return new Intl.NumberFormat(tag, intlOptions).format(value);
}

/**
 * A percentage, from a 0–1 fraction.
 *
 * Takes a fraction rather than an already-multiplied number on purpose: the
 * recorded `2100%` defect came from two surfaces disagreeing about whether a
 * confidence was 0–1 or 0–100, and a formatter that accepts either cannot
 * tell them apart.
 */
export function formatPercent(locale: LocaleCode, fraction: number, digits = 0): string {
  return new Intl.NumberFormat(LOCALES[locale].bcp47, {
    style: 'percent',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(fraction);
}

export function formatDate(locale: LocaleCode, value: Date | string, options?: Intl.DateTimeFormatOptions): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) {
    // An unparseable timestamp is not rendered as an epoch or as today.
    return translate(locale, 'common.unknown');
  }
  return new Intl.DateTimeFormat(LOCALES[locale].bcp47, options ?? { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

// ─── Coverage ─────────────────────────────────────────────────────────────

/** Every dotted key under `catalogue`, in no particular order. */
function flatten(catalogue: unknown, prefix = ''): string[] {
  if (typeof catalogue !== 'object' || catalogue === null) return [];
  const keys: string[] = [];
  for (const [name, value] of Object.entries(catalogue)) {
    const path = prefix ? `${prefix}.${name}` : name;
    if (typeof value === 'string') keys.push(path);
    else keys.push(...flatten(value, path));
  }
  return keys;
}

export interface Coverage {
  /** Keys the base catalogue defines for this scope. */
  total: number;
  /** Of those, how many this locale translates itself. */
  translated: number;
}

/**
 * How much of a surface a locale carries, counted from the catalogues.
 *
 * `surface` is a top-level group — `alerts`, `cases`, `hunt`. A surface the
 * base catalogue has never heard of returns `{ total: 0 }`, which is the
 * honest answer for a console page with no keys at all and is rendered as
 * "not translated" rather than as 100%: zero of zero is not full coverage,
 * and a percentage over an empty denominator is the confident-zero defect
 * in another costume.
 */
export function surfaceCoverage(locale: LocaleCode, surface: string): Coverage {
  const prefix = `${surface}.`;
  const keys = flatten(CATALOGUES[BASE_LOCALE]).filter((key) => key.startsWith(prefix));
  return {
    total: keys.length,
    translated: keys.filter((key) => hasTranslation(locale, key)).length,
  };
}

/** The same count across the whole catalogue. */
export function localeCoverage(locale: LocaleCode): Coverage {
  const keys = flatten(CATALOGUES[BASE_LOCALE]);
  return {
    total: keys.length,
    translated: keys.filter((key) => hasTranslation(locale, key)).length,
  };
}

export { BASE_LOCALE, DEFAULT_LOCALE, LOCALES, isLocaleCode, negotiateLocale } from './locales';
export type { LocaleCode, LocaleMeta } from './locales';
export { LOCALE_STORAGE_KEY, PERSIAN_DIGITS_STORAGE_KEY, localeBootstrapScript } from './localeScript';
