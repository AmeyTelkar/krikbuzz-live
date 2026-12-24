import { useEffect, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';

export function SwUpdateBanner() {
  const [waitingReg, setWaitingReg] = useState<ServiceWorkerRegistration | null>(null);
  const [reloading, setReloading] = useState(false);

  useEffect(() => {
    const onUpdate = (evt: Event) => {
      const detail = (evt as CustomEvent<ServiceWorkerRegistration>).detail;
      if (detail?.waiting) {
        setWaitingReg(detail);
      }
    };
    window.addEventListener('krikbuzz:sw-update', onUpdate);
    return () => window.removeEventListener('krikbuzz:sw-update', onUpdate);
  }, []);

  if (!waitingReg) return null;

  const handleReload = () => {
    setReloading(true);
    let refreshed = false;
    navigator.serviceWorker?.addEventListener('controllerchange', () => {
      if (refreshed) return;
      refreshed = true;
      window.location.reload();
    });
    waitingReg.waiting?.postMessage({ type: 'SKIP_WAITING' });
    // Fallback reload if controllerchange does not fire quickly
    window.setTimeout(() => {
      if (!refreshed) window.location.reload();
    }, 1500);
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className="border-b border-[var(--border-strong)] bg-[var(--accent)] text-[var(--accent-ink)]"
    >
      <div className="mx-auto flex max-w-[1260px] flex-wrap items-center justify-between gap-2 px-4 py-2 text-xs font-semibold sm:px-6">
        <span className="inline-flex items-center gap-1.5">
          <RefreshCw className={`h-3.5 w-3.5 ${reloading ? 'animate-spin' : ''}`} aria-hidden="true" />
          Update available for Krikbuzz Live.
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={reloading}
            onClick={handleReload}
            className="rounded-lg bg-black/20 px-3 py-1 text-xs font-bold hover:bg-black/30"
          >
            {reloading ? 'Updating…' : 'Reload'}
          </button>
          <button
            type="button"
            onClick={() => setWaitingReg(null)}
            aria-label="Dismiss update notification"
            className="rounded-md p-1 hover:bg-black/20"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
