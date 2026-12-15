'use client';

/**
 * Open a chat war room for a case, and show whether it is still mirroring.
 *
 * Depth 9.4. The one action the plan asks for, and the honest reporting
 * around it:
 *
 * - **The button performs a real write and fails loudly.** The API returns
 *   502 with the vendor's own reason when the bot is not deployed or Slack
 *   refuses, and that sentence is what the analyst reads. A toast saying
 *   "opening…" over a request that failed is the control this console is not
 *   allowed to ship.
 * - **"Never synced" and "synced with nothing to say" render differently.**
 *   `last_synced_at: null` means the sweep has not run for this room yet,
 *   which is a different fact from a quiet case, and collapsing them would
 *   let an analyst read a broken mirror as a calm one.
 * - **A stalled mirror is shown, not hidden.** `last_error` is rendered in
 *   full. A war room that has silently stopped following the case is worse
 *   than one that was never opened.
 * - **No `fallbackData` and no mock.** First paint is a loading state.
 */

import { useCallback, useState } from 'react';
import useSWR from 'swr';

import { ApiError, warRoomApi, type WarRoom } from '@/lib/api';
import { useLocale } from '@/components/i18n/LocaleProvider';

function SyncState({
  room,
  t,
}: {
  room: WarRoom;
  t: (key: string, values?: Record<string, string | number>) => string;
}) {
  if (room.last_error) {
    return (
      <span className="text-red-400" role="alert">
        {t('warRoom.notMirroring', { error: room.last_error })}
      </span>
    );
  }
  if (!room.last_synced_at) {
    // Distinct from "synced and had nothing to say". An analyst must be able
    // to tell a room nobody has swept from a case nobody has touched.
    return <span className="text-gray-500">{t('warRoom.waitingFirstSync')}</span>;
  }
  return (
    <span className="text-emerald-400">
      {t('warRoom.mirroring', {
        when: new Date(room.last_synced_at).toLocaleTimeString(),
      })}
    </span>
  );
}

export function WarRoomPanel({ caseId }: { caseId: string }) {
  const { t } = useLocale();
  const { data, error, isLoading, mutate } = useSWR(['war-rooms', caseId], () => warRoomApi.forCase(caseId), {
    refreshInterval: 30_000,
  });
  const [opening, setOpening] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const open = useCallback(
    async (provider: 'slack' | 'teams') => {
      setOpening(true);
      setFailure(null);
      try {
        await warRoomApi.open(caseId, provider);
        await mutate();
      } catch (err) {
        // The vendor's own reason, verbatim. "Something went wrong" sends an
        // operator to debug the wrong thing; "the slack bot is not
        // configured" tells them exactly what to do.
        setFailure(
          err instanceof ApiError ? err.body || err.message : err instanceof Error ? err.message : 'Open failed.',
        );
      } finally {
        setOpening(false);
      }
    },
    [caseId, mutate],
  );

  const rooms = data ?? [];

  return (
    <section
      className="space-y-3 rounded-xl border border-gray-800/60 bg-gray-900/60 p-4"
      aria-label={t('warRoom.ariaLabel')}
    >
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-gray-200">{t('warRoom.title')}</h2>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={opening}
            onClick={() => void open('slack')}
            className="rounded-md border border-blue-500/40 bg-blue-500/10 px-3 py-1.5 text-xs text-blue-300 hover:bg-blue-500/20 disabled:opacity-50"
          >
            {opening ? t('warRoom.opening') : t('warRoom.openSlack')}
          </button>
          <button
            type="button"
            disabled={opening}
            onClick={() => void open('teams')}
            className="rounded-md border border-gray-700 px-3 py-1.5 text-xs text-gray-300 hover:bg-gray-800 disabled:opacity-50"
          >
            {t('warRoom.openTeams')}
          </button>
        </div>
      </div>

      {failure && (
        <p className="text-xs text-red-400" role="alert" dir="auto">
          {failure}
        </p>
      )}

      {isLoading ? (
        <p className="text-xs text-gray-500">{t('warRoom.loading')}</p>
      ) : error ? (
        <p className="text-xs text-red-400" role="alert">
          {t('warRoom.loadFailed')}
        </p>
      ) : rooms.length === 0 ? (
        <p className="text-xs text-gray-500">{t('warRoom.empty')}</p>
      ) : (
        <ul className="space-y-2">
          {rooms.map((room) => (
            <li key={room.id} className="flex items-center justify-between gap-3 text-xs">
              <span className="truncate text-gray-300" dir="ltr">
                <span className="me-2 text-[10px] uppercase text-gray-500">{room.provider}</span>
                {room.channel_name || room.channel_id}
                {room.state === 'closed' && (
                  <span className="ms-2 text-gray-600">{t('warRoom.closed')}</span>
                )}
              </span>
              <SyncState room={room} t={t} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
