import { useEffect, useState } from 'react';
import { CheckCircle2, Lock, Trophy } from 'lucide-react';
import type {
  NextPredictableOver,
  PredictionBucket,
  UserPredictionState,
} from '@krikbuzz/shared';
import { apiRequest, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';

const OPTIONS: Array<{ value: PredictionBucket; label: string }> = [
  { value: '0-5', label: '0–5' },
  { value: '6-10', label: '6–10' },
  { value: '11+', label: '11+' },
];

export function PredictionCard({
  matchId,
  nextPredictableOver,
  lastSettledBanner,
  isOffline,
  onPointsUpdated,
  onPickStatusChange,
}: {
  matchId: string;
  nextPredictableOver: NextPredictableOver | null;
  lastSettledBanner: {
    innings: 1 | 2;
    over: number;
    actualRuns: number | null;
    settlementId: string;
  } | null;
  isOffline: boolean;
  onPointsUpdated: () => void;
  onPickStatusChange?: (hasPickedCurrentWindow: boolean) => void;
}) {
  const { token, isAuthenticated, openAuth } = useAuth();
  const [selected, setSelected] = useState<PredictionBucket | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [myState, setMyState] = useState<UserPredictionState | null>(null);

  const windowKey = nextPredictableOver
    ? `${nextPredictableOver.cycleId}:${nextPredictableOver.innings}:${nextPredictableOver.over}`
    : 'none';

  useEffect(() => {
    setSelected(null);
    setError(null);
  }, [windowKey]);

  useEffect(() => {
    if (!isAuthenticated || !token) {
      setMyState(null);
      return;
    }
    let cancelled = false;
    apiRequest<UserPredictionState>(
      `/api/matches/${encodeURIComponent(matchId)}/predictions/me`,
      { token },
    )
      .then((data) => {
        if (!cancelled) setMyState(data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [matchId, token, isAuthenticated, windowKey, lastSettledBanner?.settlementId]);

  const handleSubmit = async () => {
    if (!nextPredictableOver || !selected) return;
    if (!isAuthenticated || !token) {
      // Never auto-submit a stale pick after login; just open auth
      openAuth('signup');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await apiRequest(`/api/matches/${encodeURIComponent(matchId)}/predictions`, {
        method: 'POST',
        token,
        body: {
          innings: nextPredictableOver.innings,
          over: nextPredictableOver.over,
          bucket: selected,
          cycleId: nextPredictableOver.cycleId,
        },
      });
      const updated = await apiRequest<UserPredictionState>(
        `/api/matches/${encodeURIComponent(matchId)}/predictions/me`,
        { token },
      );
      setMyState(updated);
      setSelected(null);
      onPointsUpdated();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Could not save your prediction. Please try again.');
      }
    } finally {
      setSaving(false);
    }
  };

  const lockedPick = myState?.currentPick ?? null;
  const inProgressPick = myState?.inProgressPick ?? null;
  const lastSettled = myState?.lastSettled ?? null;

  useEffect(() => {
    onPickStatusChange?.(Boolean(lockedPick));
  }, [lockedPick, onPickStatusChange]);

  return (
    <section className="panel-surface p-4 space-y-3" aria-label="Next over prediction">
      <div className="flex items-start justify-between gap-2">
        <div>
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--connected)]">
            Over Prediction
          </span>
          <h2 className="font-display text-lg font-bold leading-tight mt-0.5">
            {nextPredictableOver
              ? `How many runs in over ${nextPredictableOver.over}?`
              : 'No upcoming over open'}
          </h2>
        </div>
        {nextPredictableOver && (
          <span className="shrink-0 rounded-full bg-[var(--control)] px-2.5 py-1 text-[11px] font-semibold tabular-nums text-[var(--muted)]">
            Inn {nextPredictableOver.innings}
          </span>
        )}
      </div>

      {/* Previous settlement result stays visible while next over opens */}
      {lastSettled && lastSettled.status === 'settled' && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--connected)]/35 bg-[var(--connected)]/10 px-3 py-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <Trophy className="h-4 w-4 shrink-0 text-[var(--connected)]" aria-hidden="true" />
            <span className="truncate">
              Inn {lastSettled.innings} Ov {lastSettled.over}: actual{' '}
              <strong className="tabular-nums">{lastSettled.actualRuns}</strong> (picked{' '}
              {lastSettled.bucket})
            </span>
          </div>
          <span className="shrink-0 font-bold tabular-nums text-[var(--connected)]">
            +{lastSettled.points} pts
          </span>
        </div>
      )}

      {/* Distinguish "over in progress" from "your pick is saved for next over" */}
      {inProgressPick && (
        <div className="flex items-center gap-2 rounded-xl bg-[var(--control)]/70 px-3 py-2 text-xs text-[var(--muted)]">
          <Lock className="h-3.5 w-3.5 shrink-0 text-[var(--extra)]" aria-hidden="true" />
          <span>
            Over {inProgressPick.over} in progress · your pick{' '}
            <strong className="text-[var(--text)]">{inProgressPick.bucket}</strong> is locked
          </span>
        </div>
      )}

      {!nextPredictableOver ? (
        <p className="rounded-xl bg-[var(--control)]/60 p-3 text-xs text-[var(--muted)]">
          The current innings or match is wrapping up. A fresh prediction window opens as soon as
          the next innings or game starts.
        </p>
      ) : lockedPick ? (
        <div className="rounded-xl border border-[var(--accent)]/40 bg-[var(--accent)]/10 p-3 space-y-1">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text)]">
            <CheckCircle2 className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
            Your pick is saved for over {lockedPick.over}
          </div>
          <p className="text-xs text-[var(--muted)]">
            Selected range: <strong className="text-[var(--text)]">{lockedPick.bucket}</strong> ·
            settles when over {lockedPick.over} ends.
          </p>
        </div>
      ) : (
        <>
          <div
            className="grid grid-cols-3 gap-2"
            role="radiogroup"
            aria-label={`Runs range for over ${nextPredictableOver.over}`}
          >
            {OPTIONS.map((opt) => {
              const active = selected === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => {
                    setSelected(opt.value);
                    setError(null);
                  }}
                  className={`min-h-[52px] rounded-xl border font-display text-base font-bold tabular-nums transition ${
                    active
                      ? 'border-[var(--accent)] bg-[var(--accent)]/18 text-[var(--text)] ring-2 ring-[var(--accent)]/60'
                      : 'border-[var(--border)] bg-[var(--control)] text-[var(--text)] hover:bg-[var(--control-hover)]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            disabled={isOffline || saving || !selected}
            onClick={() => void handleSubmit()}
            className="cta-lime min-h-[46px] w-full text-sm flex items-center justify-center gap-2"
          >
            {saving
              ? 'Locking…'
              : !isAuthenticated
                ? 'Sign in to lock prediction'
                : 'Lock prediction'}
          </button>

          <p className="text-[11px] text-[var(--muted)]">
            10 points for exact, 3 for adjacent. Closes automatically on the first delivery of over{' '}
            {nextPredictableOver.over} (including wides &amp; no-balls).
          </p>
        </>
      )}

      {error && (
        <p role="alert" className="rounded-lg bg-[var(--wicket)]/15 px-3 py-2 text-xs text-[var(--wicket)]">
          {error}
        </p>
      )}

      {/* Personal accuracy micro-summary */}
      {isAuthenticated && myState && myState.summary.settledCount > 0 && (
        <div className="flex items-center justify-between border-t border-[var(--border)] pt-2.5 text-xs text-[var(--muted)]">
          <span>
            Your score:{' '}
            <strong className="tabular-nums text-[var(--text)]">{myState.summary.points} pts</strong>
          </span>
          <span className="tabular-nums">
            {myState.summary.exactHits}/{myState.summary.settledCount} exact (
            {myState.summary.accuracyPct ?? 0}%)
          </span>
        </div>
      )}
    </section>
  );
}
