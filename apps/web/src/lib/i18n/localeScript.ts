/**
 * Render-blocking preamble that sets the document's language and reading
 * direction before first paint.
 *
 * The same reasoning as `themeScript.ts`, and a stronger case for it.
 * Getting the theme wrong for one frame is a flash of the wrong colour;
 * getting the direction wrong for one frame is the entire page laid out
 * left-to-right and then reflowed, which is the single most visible way a
 * right-to-left console announces that it was translated rather than built.
 *
 * It also keeps the server's markup and the client's agreeing. The root
 * layout ships `lang="fa-IR" dir="rtl"` (the product default), this script
 * corrects both from storage before React hydrates, and
 * `suppressHydrationWarning` on `<html>` covers the gap.
 *
 * Intentionally tiny, dependency-free and try/catch-wrapped: localStorage
 * throws in iOS private browsing, and rendering Persian RTL beats crashing
 * the page.
 */
export const LOCALE_STORAGE_KEY = 'aisoc-locale';
export const PERSIAN_DIGITS_STORAGE_KEY = 'aisoc-persian-digits';

/**
 * Duplicated from `locales.ts` on purpose.
 *
 * This string is injected into a `<script>` that runs before any module
 * loads, so it cannot import. The parity is held by a test that reads
 * `LOCALES` and asserts every code and direction in it appears here — the
 * drift this repository keeps finding is the copy nobody checked, not the
 * copy itself.
 *
 * Default is `fa` / `rtl` — the product first-paint locale.
 */
export const localeBootstrapScript = `
(function () {
  try {
    var directions = { en: 'ltr', fa: 'rtl', ar: 'rtl' };
    var bcp47 = { en: 'en', fa: 'fa-IR', ar: 'ar' };
    var stored = window.localStorage.getItem('${LOCALE_STORAGE_KEY}');
    var locale = Object.prototype.hasOwnProperty.call(directions, stored) ? stored : 'fa';
    var root = document.documentElement;
    root.setAttribute('lang', bcp47[locale] || locale);
    root.setAttribute('dir', directions[locale]);
    var digits = window.localStorage.getItem('${PERSIAN_DIGITS_STORAGE_KEY}');
    if (digits === '1') root.setAttribute('data-persian-digits', 'true');
    else root.removeAttribute('data-persian-digits');
  } catch (_) {
    document.documentElement.setAttribute('lang', 'fa-IR');
    document.documentElement.setAttribute('dir', 'rtl');
  }
})();
`.trim();
