import { useEffect, useMemo, useRef, useState } from 'react';
import { Send, ArrowDown, Trash2 } from 'lucide-react';
import type { ChatMessage } from '@krikbuzz/shared';
import { apiRequest, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';

const DRAFT_KEY_PREFIX = 'krikbuzz-chat-draft-';
const CLEARED_KEY_PREFIX = 'krikbuzz-chat-cleared-';
const QUICK_EMOJIS = ['🔥', '👏', '😮', '🏏'];

export function ChatPanel({
  matchId,
  messages,
  isOffline,
  onApprovedMessage,
}: {
  matchId: string;
  messages: ChatMessage[];
  isOffline: boolean;
  onApprovedMessage: (msg: ChatMessage) => void;
}) {
  const { user, token, isAuthenticated, openAuth } = useAuth();
  const [draft, setDraft] = useState<string>(() => {
    try {
      return sessionStorage.getItem(`${DRAFT_KEY_PREFIX}${matchId}`) ?? '';
    } catch {
      return '';
    }
  });
  const [clearedAfterMs, setClearedAfterMs] = useState<number>(() => {
    try {
      const raw = localStorage.getItem(`${CLEARED_KEY_PREFIX}${matchId}`);
      const parsed = raw ? Number(raw) : 0;
      return Number.isFinite(parsed) ? parsed : 0;
    } catch {
      return 0;
    }
  });
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);
  const [clearFeedback, setClearFeedback] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cooldownSec, setCooldownSec] = useState(0);
  const [remaining, setRemaining] = useState<number | null>(null);
  const [scrolledUp, setScrolledUp] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const isAdmin = isAuthenticated && user?.role === 'admin';

  // Reset local clear cutoff when switching matches
  useEffect(() => {
    try {
      const raw = localStorage.getItem(`${CLEARED_KEY_PREFIX}${matchId}`);
      const parsed = raw ? Number(raw) : 0;
      setClearedAfterMs(Number.isFinite(parsed) ? parsed : 0);
    } catch {
      setClearedAfterMs(0);
    }
    setConfirmClearOpen(false);
    setClearFeedback(null);
  }, [matchId]);

  const visibleMessages = useMemo(() => {
    if (clearedAfterMs <= 0) return messages;
    return messages.filter((m) => Date.parse(m.createdAt) > clearedAfterMs);
  }, [messages, clearedAfterMs]);

  const hiddenCount = messages.length - visibleMessages.length;

  useEffect(() => {
    try {
      if (draft) sessionStorage.setItem(`${DRAFT_KEY_PREFIX}${matchId}`, draft);
      else sessionStorage.removeItem(`${DRAFT_KEY_PREFIX}${matchId}`);
    } catch {
      // ignore
    }
  }, [draft, matchId]);

  useEffect(() => {
    if (cooldownSec <= 0) return;
    const t = window.setTimeout(() => setCooldownSec((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [cooldownSec]);

  useEffect(() => {
    if (!scrolledUp && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [visibleMessages.length, scrolledUp]);

  const handleClearMine = () => {
    const now = Date.now();
    setClearedAfterMs(now);
    setConfirmClearOpen(false);
    setClearFeedback('Cleared from your view. New messages will still appear.');
    try {
      localStorage.setItem(`${CLEARED_KEY_PREFIX}${matchId}`, String(now));
    } catch {
      // ignore storage errors
    }
  };

  const handleShowOlder = () => {
    setClearedAfterMs(0);
    setClearFeedback(null);
    try {
      localStorage.removeItem(`${CLEARED_KEY_PREFIX}${matchId}`);
    } catch {
      // ignore
    }
  };

  const handleDeleteAllAdmin = async () => {
    if (!isAdmin || !token || isOffline) return;
    setClearingAll(true);
    setError(null);
    try {
      const res = await apiRequest<{ deleted: number }>(
        `/api/matches/${encodeURIComponent(matchId)}/chat`,
        { method: 'DELETE', token },
      );
      setClearedAfterMs(0);
      try {
        localStorage.removeItem(`${CLEARED_KEY_PREFIX}${matchId}`);
      } catch {
        // ignore
      }
      setConfirmClearOpen(false);
      setClearFeedback(`Deleted ${res.deleted} chat message(s) for everyone.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to delete chat messages.');
    } finally {
      setClearingAll(false);
    }
  };

  const sendMessage = async (textToSend: string) => {
    const trimmed = textToSend.trim();
    if (!trimmed) return;
    if (!isAuthenticated || !token) {
      openAuth('login');
      return;
    }
    if (cooldownSec > 0 || isOffline) return;

    setSending(true);
    setError(null);
    setClearFeedback(null);
    const clientRequestId =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random()}`;
    try {
      const res = await apiRequest<{
        message: ChatMessage;
        remainingQuota: number;
        moderationSource: 'llm' | 'local-fallback';
      }>(`/api/matches/${encodeURIComponent(matchId)}/chat`, {
        method: 'POST',
        token,
        body: { text: trimmed, clientRequestId },
      });
      onApprovedMessage(res.message);
      setRemaining(res.remainingQuota);
      if (textToSend === draft) setDraft('');
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 429) {
          const wait = err.retryAfterSeconds ?? 5;
          setCooldownSec(wait);
          setError(`Rate limit reached (5 messages / 10s). Wait ${wait}s.`);
        } else if (err.status === 422) {
          setError(err.message || 'That message was blocked by moderation. Keep banter friendly.');
        } else if (err.status === 503) {
          setError(err.message || 'Moderation is momentarily unavailable. Please retry.');
        } else {
          setError(err.message);
        }
      } else {
        setError('Could not send message. Your draft is saved.');
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <section className="panel-surface flex flex-col p-4 h-[440px]" aria-label="Fan chat">
      <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-[var(--border)]">
        <div className="min-w-0">
          <h2 className="font-display text-base font-bold">Fan Chat</h2>
          <p className="text-[11px] text-[var(--muted)]">
            Moderated live · 5 msgs / 10s
            {remaining !== null ? ` · ${remaining} left` : ''}
          </p>
        </div>

        {(visibleMessages.length > 0 || hiddenCount > 0) && (
          <div className="flex items-center gap-1.5 shrink-0">
            {hiddenCount > 0 && (
              <button
                type="button"
                onClick={handleShowOlder}
                className="text-[11px] font-semibold text-[var(--accent)] hover:underline whitespace-nowrap"
              >
                Show {hiddenCount}
              </button>
            )}
            {visibleMessages.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setConfirmClearOpen((prev) => !prev);
                  setClearFeedback(null);
                }}
                aria-expanded={confirmClearOpen}
                aria-label="Clear chat"
                className="control-btn inline-flex h-8 items-center gap-1 px-2 text-[11px] font-semibold"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                Clear
              </button>
            )}
          </div>
        )}
      </div>

      {confirmClearOpen && (
        <div
          role="region"
          aria-label="Clear chat options"
          className="mt-2 rounded-xl border border-[var(--border-strong)] bg-[var(--popover-bg)] p-2.5 text-xs space-y-2"
        >
          <p className="text-[11px] text-[var(--muted)]">
            {isAdmin
              ? 'Clear older messages from your view, or permanently delete all chats for everyone.'
              : 'Clear older messages from your browser view? New live messages will still appear.'}
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={handleClearMine}
              className="control-btn min-h-[32px] px-2.5 text-[11px] font-semibold"
            >
              Clear my view
            </button>
            {isAdmin && (
              <button
                type="button"
                disabled={clearingAll || isOffline}
                onClick={() => void handleDeleteAllAdmin()}
                className="min-h-[32px] rounded-lg bg-[var(--wicket)] px-2.5 text-[11px] font-semibold text-white hover:opacity-90 disabled:opacity-50"
              >
                {clearingAll ? 'Deleting…' : 'Delete for all (admin)'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setConfirmClearOpen(false)}
              className="ml-auto px-2 py-1 text-[11px] font-semibold text-[var(--muted)] hover:text-[var(--text)]"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {clearFeedback && (
        <p role="status" className="mt-2 text-[11px] text-[var(--muted)]">
          {clearFeedback}
        </p>
      )}

      <div
        ref={scrollRef}
        onScroll={() => {
          const el = scrollRef.current;
          if (!el) return;
          const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
          setScrolledUp(distFromBottom > 60);
        }}
        className="custom-scroll relative flex-1 overflow-y-auto py-3 space-y-2.5"
      >
        {visibleMessages.length === 0 ? (
          <p className="py-12 text-center text-xs text-[var(--muted)]">
            {hiddenCount > 0
              ? 'Chat cleared from your view. New messages appear here live.'
              : 'No messages yet. Share your take on the match once signed in!'}
          </p>
        ) : (
          visibleMessages.map((m) => (
            <div key={m.id} className="flex items-start gap-2.5">
              <div
                aria-hidden="true"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--control)] text-[10px] font-bold text-[var(--text)]"
              >
                {m.initials}
              </div>
              <div className="min-w-0 flex-1 rounded-xl bg-[var(--control)]/60 px-3 py-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-xs font-semibold text-[var(--text)]">
                    {m.userName}
                  </span>
                  <span className="shrink-0 text-[10px] tabular-nums text-[var(--muted)]">
                    {new Date(m.createdAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
                <p className="mt-0.5 break-words text-sm text-[var(--text)]">{m.text}</p>
              </div>
            </div>
          ))
        )}
      </div>

      {scrolledUp && (
        <button
          type="button"
          onClick={() => {
            if (scrollRef.current) {
              scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
              setScrolledUp(false);
            }
          }}
          className="mb-2 mx-auto inline-flex items-center gap-1 rounded-full bg-[var(--control)] px-3 py-1 text-[11px] font-semibold text-[var(--text)]"
        >
          <ArrowDown className="h-3 w-3" aria-hidden="true" />
          New messages
        </button>
      )}

      {error && (
        <p
          role="alert"
          className="mb-2 rounded-lg bg-[var(--wicket)]/15 px-2.5 py-1.5 text-xs text-[var(--wicket)]"
        >
          {error}
        </p>
      )}

      <div className="mb-2 flex items-center gap-1.5">
        {QUICK_EMOJIS.map((emoji) => (
          <button
            key={emoji}
            type="button"
            disabled={sending || cooldownSec > 0 || isOffline}
            onClick={() => void sendMessage(emoji)}
            aria-label={`Send ${emoji} reaction`}
            className="control-btn h-8 w-9 text-sm flex items-center justify-center disabled:opacity-45"
          >
            {emoji}
          </button>
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendMessage(draft);
        }}
        className="flex items-center gap-2"
      >
        <label htmlFor={`chat-input-${matchId}`} className="sr-only">
          Write a chat message
        </label>
        <input
          id={`chat-input-${matchId}`}
          type="text"
          maxLength={280}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          disabled={isOffline}
          placeholder={
            isAuthenticated ? 'Say something about the game…' : 'Sign in to join fan chat…'
          }
          className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--panel-elevated)] px-3 text-sm text-[var(--text)] placeholder:text-[var(--muted)]"
        />
        <button
          type="submit"
          disabled={sending || cooldownSec > 0 || isOffline || (!isAuthenticated ? false : !draft.trim())}
          aria-label="Send message"
          className="cta-lime min-h-[44px] min-w-[44px] shrink-0 px-3 flex items-center justify-center"
        >
          {cooldownSec > 0 ? (
            <span className="text-xs tabular-nums">{cooldownSec}s</span>
          ) : (
            <Send className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      </form>
    </section>
  );
}
