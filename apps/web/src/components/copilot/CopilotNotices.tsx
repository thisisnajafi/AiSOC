'use client';

import clsx from 'clsx';
import { useLocale } from '@/components/i18n/LocaleProvider';
import {
  isWarningNotice,
  type CopilotNotice,
} from '@/lib/copilotReply';

/**
 * Honesty banners beside a Copilot answer.
 *
 * ``general_knowledge`` is a small muted label (not a yellow warning).
 * Unsupported / failed-read notices keep warning chrome. Offending claim
 * IDs stay LTR inside the translated sentence.
 */
export function CopilotNotices({ notices }: { notices: CopilotNotice[] }) {
  const { t } = useLocale();
  if (!notices.length) return null;

  return (
    <ul className="mb-2 space-y-1 border-b border-surface-border pb-2">
      {notices.map((notice) => {
        const warning = isWarningNotice(notice);
        const key =
          notice.kind === 'unsupported_claim'
            ? `${notice.kind}:${notice.claims.join(',')}`
            : notice.kind === 'legacy' || notice.kind === 'length' || notice.kind === 'template'
              ? `${notice.kind}:${notice.text ?? ''}`
              : notice.kind;
        return (
          <li
            key={key}
            dir={notice.kind === 'unsupported_claim' ? 'ltr' : undefined}
            data-testid={`copilot-notice-${notice.kind}`}
            data-notice-tone={warning ? 'warning' : 'muted'}
            className={clsx(
              'text-[11px] leading-snug',
              warning
                ? 'text-amber-800 [[data-theme=dark]_&]:text-amber-200'
                : 'text-fg-muted',
              notice.kind === 'unsupported_claim' && 'ltr-isolate',
            )}
          >
            {formatNotice(notice, t)}
          </li>
        );
      })}
    </ul>
  );
}

function formatNotice(
  notice: CopilotNotice,
  t: (key: string, values?: Record<string, string | number>) => string,
): string {
  switch (notice.kind) {
    case 'general_knowledge':
      return t('copilot.noticeGeneralKnowledge');
    case 'unsupported_claim':
      return t('copilot.noticeUnsupportedClaim', {
        claims: notice.claims.join(', '),
      });
    case 'data_access_failed':
      return t('copilot.noticeDataAccessFailed');
    case 'evidence_truncated':
      return t('copilot.noticeEvidenceTruncated');
    case 'incomplete':
      return t('copilot.noticeIncomplete');
    case 'template':
      return notice.text?.trim() || t('copilot.noticeTemplate');
    case 'length':
    case 'legacy':
      return notice.text;
    default:
      return '';
  }
}
