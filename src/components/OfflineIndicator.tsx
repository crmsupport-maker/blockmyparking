import { CloudOff, RefreshCw } from 'lucide-react';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';

/**
 * Connectivity banner. Firestore queues reads/writes while offline and syncs
 * on reconnect, so the copy explains what still works instead of blocking the
 * portal. Announced politely for screen readers.
 */
export function OfflineIndicator() {
  const online = useOnlineStatus();
  if (online) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-start gap-2.5 border-b border-sun-200 bg-sun-50 px-4 py-2 text-[12.5px] leading-relaxed text-sun-900 sm:px-6"
    >
      <CloudOff className="mt-0.5 h-4 w-4 shrink-0 text-sun-700" aria-hidden />
      <p>
        <span className="font-bold">You are offline.</span> Cached pages and your last-loaded parking data stay readable. Requests you
        submit are queued by the app and sent automatically when the connection returns.
      </p>
      <span className="ml-auto hidden shrink-0 items-center gap-1 text-[11px] font-semibold opacity-70 sm:inline-flex">
        <RefreshCw className="h-3 w-3" aria-hidden /> reconnecting…
      </span>
    </div>
  );
}
