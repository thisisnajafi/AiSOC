'use client';

import { Toaster } from 'react-hot-toast';
import { useLocale } from '@/components/i18n/LocaleProvider';

/**
 * `react-hot-toast` positions are physical. Mirror bottom-right for LTR into
 * bottom-left for RTL so toasts sit on the reading-end corner.
 */
export function LocaleToaster() {
  const { dir } = useLocale();
  return (
    <Toaster
      position={dir === 'rtl' ? 'bottom-left' : 'bottom-right'}
      toastOptions={{
        duration: 4000,
        style: {
          background: 'var(--surface-raised)',
          color: 'var(--fg-primary)',
          border: '1px solid var(--surface-border)',
          fontSize: '0.875rem',
        },
        success: {
          iconTheme: { primary: '#22c55e', secondary: '#0a0d14' },
        },
        error: {
          iconTheme: { primary: '#ef4444', secondary: '#0a0d14' },
        },
      }}
    />
  );
}
