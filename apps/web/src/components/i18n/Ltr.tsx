import type { HTMLAttributes, ReactNode } from 'react';
import { clsx } from 'clsx';

/**
 * Isolate a left-to-right run inside an RTL document.
 *
 * IPs, hashes, URLs, code and log lines must not inherit the page direction
 * or punctuation/numbers reverse. `unicode-bidi: isolate` keeps surrounding
 * Persian text from being pulled into the LTR span.
 */
export function Ltr({
  children,
  className,
  as: Tag = 'span',
  ...rest
}: {
  children: ReactNode;
  className?: string;
  as?: 'span' | 'code' | 'pre' | 'div';
} & HTMLAttributes<HTMLElement>) {
  return (
    <Tag
      dir="ltr"
      className={clsx('[unicode-bidi:isolate]', className)}
      {...rest}
    >
      {children}
    </Tag>
  );
}
