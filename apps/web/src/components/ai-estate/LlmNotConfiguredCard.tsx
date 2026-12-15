'use client';

/**
 * Shared error card when AI refuses because the tenant has no usable
 * GapGPT credential, or the agents vault key cannot decrypt the saved one.
 */

import Link from 'next/link';
import { clsx } from 'clsx';
import { useLocale } from '@/components/i18n/LocaleProvider';
import {
  LLM_CREDENTIAL_UNREADABLE,
  llmConfigErrorCode,
} from '@/lib/llmError';
import { canWriteSettings } from '@/lib/permissions';

export const AI_ESTATE_HREF = '/ai-estate';

export interface LlmNotConfiguredCardProps {
  /** Optional thrown/ApiError value; used to pick the unreadable vs missing copy. */
  error?: unknown;
  /** Override the body message (already localized). */
  message?: string;
  className?: string;
}

export function LlmNotConfiguredCard({
  error,
  message,
  className,
}: LlmNotConfiguredCardProps) {
  const { t } = useLocale();
  const canEdit = canWriteSettings();
  const code = llmConfigErrorCode(error);
  const body =
    message ??
    (code === LLM_CREDENTIAL_UNREADABLE
      ? t('aiEstate.connection.llmCredentialUnreadable')
      : t('aiEstate.connection.llmNotConfigured'));

  return (
    <div
      role="status"
      className={clsx(
        'w-full rounded-2xl border border-amber-500/30 bg-amber-500/5 px-4 py-3 text-sm text-amber-900 shadow-sm',
        '[[data-theme=dark]_&]:text-amber-100',
        className,
      )}
    >
      <p className="font-semibold text-amber-950 [[data-theme=dark]_&]:text-amber-50">
        {t('aiEstate.connection.llmConfigTitle')}
      </p>
      <p className="mt-1 text-amber-900/90 [[data-theme=dark]_&]:text-amber-100/90">
        {body}
      </p>
      {canEdit ? (
        <Link
          href={AI_ESTATE_HREF}
          className="mt-3 inline-flex items-center rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-emerald-950 transition-colors hover:bg-emerald-400"
        >
          {t('aiEstate.connection.goToAiEstate')}
        </Link>
      ) : (
        <p className="mt-2 text-xs text-amber-800/80 [[data-theme=dark]_&]:text-amber-200/80">
          {t('aiEstate.connection.askAdmin')}
        </p>
      )}
    </div>
  );
}

export default LlmNotConfiguredCard;
