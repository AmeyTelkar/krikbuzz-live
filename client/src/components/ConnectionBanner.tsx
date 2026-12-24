import { Wifi, WifiOff, RefreshCw, Database } from 'lucide-react';
import type { ConnectionState } from '../lib/liveReducer';

export function ConnectionPill({ state }: { state: ConnectionState }) {
  const map: Record<ConnectionState, { label: string; dot: string; text: string; icon: typeof Wifi }> = {
    live: {
      label: 'Live',
      dot: 'bg-[var(--connected)]',
      text: 'text-[var(--connected)]',
      icon: Wifi,
    },
    catching_up: {
      label: 'Catching up',
      dot: 'bg-[var(--extra)] animate-pulse',
      text: 'text-[var(--extra)]',
      icon: RefreshCw,
    },
    reconnecting: {
      label: 'Reconnecting',
      dot: 'bg-[var(--extra)] animate-pulse',
      text: 'text-[var(--extra)]',
      icon: RefreshCw,
    },
    connecting: {
      label: 'Connecting',
      dot: 'bg-[var(--muted)] animate-pulse',
      text: 'text-[var(--muted)]',
      icon: RefreshCw,
    },
    offline: {
      label: 'Offline',
      dot: 'bg-[var(--wicket)]',
      text: 'text-[var(--wicket)]',
      icon: WifiOff,
    },
  };

  const info = map[state];
  const Icon = info.icon;
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--panel)] px-2.5 py-1 text-xs font-medium"
      role="status"
      aria-live="polite"
    >
      <span className={`h-2 w-2 rounded-full ${info.dot}`} aria-hidden="true" />
      <Icon className={`h-3.5 w-3.5 ${info.text}`} aria-hidden="true" />
      <span className="text-[var(--text)]">{info.label}</span>
    </span>
  );
}

export function ConnectionBanner({
  state,
  isOfflineCached,
  cachedAt,
  lastSeq,
}: {
  state: ConnectionState;
  isOfflineCached: boolean;
  cachedAt: string | null;
  lastSeq?: number;
}) {
  if (state === 'live' && !isOfflineCached) return null;
  if (state === 'connecting') return null;

  return (
    <div
      className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--panel-elevated)] px-3.5 py-2 text-xs text-[var(--text)]"
      role="status"
    >
      {state === 'offline' || isOfflineCached ? (
        <>
          <Database className="h-4 w-4 text-[var(--extra)]" aria-hidden="true" />
          <span>
            Offline
            {lastSeq && lastSeq > 0 ? ` · last updated at seq ${lastSeq}` : ''}
            {cachedAt ? ` (${new Date(cachedAt).toLocaleTimeString()})` : ''}. Showing public
            scorecard — live updates and writes resume when back online.
          </span>
        </>
      ) : state === 'catching_up' ? (
        <>
          <RefreshCw className="h-3.5 w-3.5 animate-spin text-[var(--extra)]" aria-hidden="true" />
          <span>Catching up missed deliveries in exact order…</span>
        </>
      ) : (
        <>
          <RefreshCw className="h-3.5 w-3.5 animate-spin text-[var(--extra)]" aria-hidden="true" />
          <span>Connection interrupted. Reconnecting from your last applied ball…</span>
        </>
      )}
    </div>
  );
}
