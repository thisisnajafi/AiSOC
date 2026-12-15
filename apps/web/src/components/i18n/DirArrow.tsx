'use client';

/**
 * Horizontal arrow that mirrors under RTL.
 *
 * LTR: forward → , back ←
 * RTL: forward ← , back →
 *
 * Prefer this over hard-coding ←/→ in JSX. For SVG chevrons, put
 * `className="rtl-flip"` on the icon instead.
 */

import { useLocale } from '@/components/i18n/LocaleProvider';
import { clsx } from 'clsx';

type Way = 'forward' | 'back';

export function DirArrow({
  way = 'forward',
  className,
}: {
  way?: Way;
  className?: string;
}) {
  const { dir } = useLocale();
  const rtl = dir === 'rtl';
  const glyph =
    way === 'forward' ? (rtl ? '←' : '→') : rtl ? '→' : '←';

  return (
    <span aria-hidden className={clsx('inline-block', className)}>
      {glyph}
    </span>
  );
}

/** Range / mapping separator: keeps chronological LTR order (`A → B`). */
export function DirRangeSep({ className }: { className?: string }) {
  return (
    <span aria-hidden className={clsx('inline-block mx-1 ltr-isolate', className)} dir="ltr">
      →
    </span>
  );
}
