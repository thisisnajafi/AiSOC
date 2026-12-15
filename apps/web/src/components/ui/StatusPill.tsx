/**
 * T3.8 — AiSOC console StatusPill primitive.
 *
 * Compact status indicator with an animated dot for live states. Used
 * in the runs panel, connector cards, ingest health bar, etc.
 */
import { clsx } from 'clsx';
import type { HTMLAttributes } from 'react';

export type StatusKind =
  | 'pending'
  | 'running'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'unknown';

const STATUS_META: Record<StatusKind, { label: string; classes: string; pulse: boolean }> = {
  pending: {
    label: 'Pending',
    classes:
      'text-amber-800 bg-amber-500/15 border-amber-500/40 [[data-theme=dark]_&]:text-yellow-300 [[data-theme=dark]_&]:bg-yellow-900/30 [[data-theme=dark]_&]:border-yellow-800',
    pulse: false,
  },
  running: {
    label: 'Running',
    classes:
      'text-blue-800 bg-blue-500/15 border-blue-500/40 [[data-theme=dark]_&]:text-blue-300 [[data-theme=dark]_&]:bg-blue-900/30 [[data-theme=dark]_&]:border-blue-800',
    pulse: true,
  },
  completed: {
    label: 'Completed',
    classes:
      'text-emerald-800 bg-emerald-500/15 border-emerald-500/40 [[data-theme=dark]_&]:text-green-300 [[data-theme=dark]_&]:bg-green-900/30 [[data-theme=dark]_&]:border-green-800',
    pulse: false,
  },
  failed: {
    label: 'Failed',
    classes:
      'text-red-800 bg-red-500/15 border-red-500/40 [[data-theme=dark]_&]:text-red-300 [[data-theme=dark]_&]:bg-red-900/30 [[data-theme=dark]_&]:border-red-800',
    pulse: false,
  },
  cancelled: {
    label: 'Cancelled',
    classes: 'text-fg-muted bg-surface-hover border-surface-border',
    pulse: false,
  },
  unknown: {
    label: 'Unknown',
    classes: 'text-fg-subtle bg-surface-card border-surface-border',
    pulse: false,
  },
};

export interface StatusPillProps extends HTMLAttributes<HTMLSpanElement> {
  status: StatusKind;
  /** Override the rendered label (defaults to the canonical name). */
  label?: string;
}

export function StatusPill({ status, label, className, ...rest }: StatusPillProps) {
  const meta = STATUS_META[status];
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium',
        meta.classes,
        className,
      )}
      {...rest}
    >
      <span
        aria-hidden="true"
        className={clsx(
          'h-1.5 w-1.5 rounded-full bg-current',
          meta.pulse && 'animate-pulse',
        )}
      />
      {label ?? meta.label}
    </span>
  );
}
