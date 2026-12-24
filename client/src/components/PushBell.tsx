import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, BellOff, BellRing, Send, X } from 'lucide-react';
import { apiRequest, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';

type PushState = 'loading' | 'unsupported' | 'unconfigured' | 'denied' | 'idle' | 'subscribed';

interface PushConfigResponse {
  enabled: boolean;
  publicKey: string | null;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function isBrowserPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export function PushBell({ matchId = 'demo' }: { matchId?: string }) {
  const { user, token, isAuthenticated, openAuth } = useAuth();
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<PushState>('loading');
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const syncState = useCallback(async () => {
    if (!isBrowserPushSupported()) {
      setState('unsupported');
      return;
    }

    try {
      const cfg = await apiRequest<PushConfigResponse>('/api/push/config');
      if (!cfg.enabled || !cfg.publicKey) {
        setPublicKey(null);
        setState('unconfigured');
        return;
      }
      setPublicKey(cfg.publicKey);
    } catch {
      setState('unconfigured');
      return;
    }

    if (Notification.permission === 'denied') {
      setState('denied');
      return;
    }

    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      setState(Notification.permission === 'granted' && sub ? 'subscribed' : 'idle');
    } catch {
      setState('idle');
    }
  }, []);

  useEffect(() => {
    void syncState();
  }, [syncState]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClick);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onClick);
    };
  }, [open]);

  const handleEnable = async () => {
    if (!isAuthenticated || !token) {
      setOpen(false);
      openAuth('login');
      return;
    }
    if (!publicKey) return;
    setBusy(true);
    setFeedback(null);
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        setState(perm === 'denied' ? 'denied' : 'idle');
        setFeedback(
          perm === 'denied'
            ? 'Notifications are blocked in your browser settings.'
            : 'Notification permission dismissed.',
        );
        return;
      }

      const reg =
        (await navigator.serviceWorker.getRegistration()) ??
        (await navigator.serviceWorker.register('/sw.js'));
      await navigator.serviceWorker.ready;

      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        const keyBytes = urlBase64ToUint8Array(publicKey);
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: keyBytes.buffer as ArrayBuffer,
        });
      }

      const json = sub.toJSON();
      if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
        throw new Error('Browser returned an incomplete push subscription.');
      }

      await apiRequest('/api/push/subscribe', {
        method: 'POST',
        token,
        body: {
          matchId,
          subscription: {
            endpoint: json.endpoint,
            keys: {
              p256dh: json.keys.p256dh,
              auth: json.keys.auth,
            },
          },
        },
      });
      setState('subscribed');
      setFeedback('Wicket alerts enabled for this device.');
    } catch (err) {
      setFeedback(
        err instanceof ApiError
          ? err.message
          : 'Could not enable push alerts. Verify HTTPS/localhost and service worker support.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDisable = async () => {
    if (!token) return;
    setBusy(true);
    setFeedback(null);
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      if (sub) {
        await apiRequest('/api/push/unsubscribe', {
          method: 'POST',
          token,
          body: { endpoint: sub.endpoint },
        });
        await sub.unsubscribe();
      }
      setState('idle');
      setFeedback('Wicket alerts turned off for this device.');
    } catch (err) {
      setFeedback(err instanceof ApiError ? err.message : 'Unable to disable alerts right now.');
    } finally {
      setBusy(false);
    }
  };

  const handleSendTest = async () => {
    if (!token || user?.role !== 'admin') return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ subscriptions: number; sent: number; pruned: number }>(
        '/api/push/test',
        {
          method: 'POST',
          token,
          body: { matchId },
        },
      );
      if (res.subscriptions === 0) {
        setFeedback('No subscription saved for your account yet. Click Enable alerts first.');
      } else {
        setFeedback(
          `Test push sent to ${res.sent}/${res.subscriptions} device(s)${res.pruned > 0 ? ` (${res.pruned} expired pruned)` : ''}.`,
        );
      }
    } catch (err) {
      setFeedback(err instanceof ApiError ? err.message : 'Test push failed.');
    } finally {
      setBusy(false);
    }
  };

  const label =
    state === 'subscribed'
      ? 'Wicket alerts enabled'
      : state === 'denied'
        ? 'Wicket alerts blocked'
        : state === 'unsupported'
          ? 'Wicket alerts unsupported in this browser'
          : state === 'unconfigured'
            ? 'Wicket alerts not configured on server'
            : 'Enable wicket alerts';

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => {
          setOpen((prev) => !prev);
          setFeedback(null);
          void syncState();
        }}
        aria-label={label}
        aria-expanded={open}
        aria-haspopup="dialog"
        className={`control-btn relative h-9 w-9 flex items-center justify-center ${
          state === 'subscribed'
            ? 'text-[var(--connected)] border-[var(--connected)]/50'
            : state === 'denied'
              ? 'text-[var(--wicket)]'
              : ''
        }`}
      >
        {state === 'subscribed' ? (
          <BellRing className="h-4 w-4" aria-hidden="true" />
        ) : state === 'denied' || state === 'unsupported' || state === 'unconfigured' ? (
          <BellOff className="h-4 w-4" aria-hidden="true" />
        ) : (
          <Bell className="h-4 w-4" aria-hidden="true" />
        )}
        {state === 'subscribed' && (
          <span
            className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[var(--connected)]"
            aria-hidden="true"
          />
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Wicket push notifications"
          className="absolute right-0 top-11 z-50 w-[min(90vw,280px)] rounded-2xl border border-[var(--border-strong)] bg-[var(--header-bg)] p-3.5 shadow-2xl backdrop-blur-xl space-y-2.5 text-xs"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="font-display text-sm font-bold text-[var(--text)]">Wicket Alerts</p>
              <p className="text-[11px] text-[var(--muted)]">
                Opt-in Web Push built directly from ball data (no AI).
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close notifications menu"
              className="rounded-md p-1 text-[var(--muted)] hover:bg-[var(--control)] hover:text-[var(--text)]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          {state === 'unsupported' && (
            <p className="rounded-xl border border-[var(--border)] bg-[var(--panel)] p-2.5 text-[11px] text-[var(--muted)]">
              This browser does not support Web Push. On iPhone, add Krikbuzz Live to your Home
              Screen first.
            </p>
          )}

          {state === 'unconfigured' && (
            <p className="rounded-xl border border-[var(--border)] bg-[var(--panel)] p-2.5 text-[11px] text-[var(--muted)]">
              Push VAPID keys are not configured on this server yet.
            </p>
          )}

          {state === 'denied' && (
            <p className="rounded-xl border border-[var(--wicket)]/35 bg-[var(--wicket)]/10 p-2.5 text-[11px] text-[var(--text)]">
              Notifications are blocked by browser settings. Allow notifications for this site in
              your browser address bar, then reload.
            </p>
          )}

          {state === 'idle' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleEnable()}
              className="cta-lime w-full min-h-[40px] px-3 text-xs font-semibold"
            >
              {!isAuthenticated ? 'Sign in to enable alerts' : busy ? 'Enabling…' : 'Enable wicket alerts'}
            </button>
          )}

          {state === 'subscribed' && (
            <div className="space-y-2">
              <p className="rounded-xl border border-[var(--connected)]/30 bg-[var(--connected)]/10 px-2.5 py-1.5 text-[11px] font-medium text-[var(--text)]">
                Active · one alert per live wicket
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleDisable()}
                className="control-btn w-full min-h-[38px] px-3 text-xs font-semibold"
              >
                {busy ? 'Turning off…' : 'Disable alerts'}
              </button>
            </div>
          )}

          {isAuthenticated && user?.role === 'admin' && state !== 'unsupported' && state !== 'unconfigured' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSendTest()}
              className="control-btn w-full min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 text-xs font-semibold"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              {busy ? 'Sending…' : 'Send test push (admin)'}
            </button>
          )}

          {feedback && (
            <p role="status" className="text-[11px] leading-snug text-[var(--muted)]">
              {feedback}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
