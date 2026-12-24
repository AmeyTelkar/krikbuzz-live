import { useCallback, useEffect, useReducer, useRef } from 'react';
import type {
  BallEvent,
  ChatMessage,
  InningsSummary,
  LeaderboardRow,
  MatchSnapshotResponse,
  WsEvent,
} from '@krikbuzz/shared';
import { apiRequest, buildWsUrl } from './api';
import { createInitialLiveState, liveMatchReducer, type LiveMatchState } from './liveReducer';

const OFFLINE_CACHE_PREFIX = 'krikbuzz-public-snapshot-';

function saveOfflinePublicSnapshot(matchId: string, snap: MatchSnapshotResponse): void {
  try {
    // Public match scorecard ONLY — never tokens or private chat.
    localStorage.setItem(
      `${OFFLINE_CACHE_PREFIX}${matchId}`,
      JSON.stringify({ snapshot: snap, cachedAt: new Date().toISOString() }),
    );
  } catch {
    // ignore quota errors
  }
}

function readOfflinePublicSnapshot(
  matchId: string,
): { snapshot: MatchSnapshotResponse; cachedAt: string } | null {
  try {
    const raw = localStorage.getItem(`${OFFLINE_CACHE_PREFIX}${matchId}`);
    if (!raw) return null;
    return JSON.parse(raw) as { snapshot: MatchSnapshotResponse; cachedAt: string };
  } catch {
    return null;
  }
}

export function useMatchSocket(matchId: string): {
  state: LiveMatchState;
  refreshSnapshot: () => Promise<number | null>;
  loadOlderBalls: () => Promise<boolean>;
  addOptimisticApprovedChat: (msg: ChatMessage) => void;
} {
  const [state, dispatch] = useReducer(liveMatchReducer, matchId, createInitialLiveState);
  const lastSeqRef = useRef(0);
  const lastInningsRef = useRef<number | null>(null);
  const lastCycleRef = useRef<number | null>(null);
  const lastBowlerRef = useRef<string | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const retryAttemptRef = useRef(0);
  const gapFetchingRef = useRef(false);
  const mountedRef = useRef(true);
  const catchingUpRef = useRef(true);

  useEffect(() => {
    lastSeqRef.current = Math.max(lastSeqRef.current, state.lastAppliedSeq);
    lastInningsRef.current = state.snapshot?.innings ?? null;
    lastCycleRef.current = state.snapshot?.cycleId ?? null;
    lastBowlerRef.current = state.snapshot?.currentBowler?.name ?? null;
  }, [state.lastAppliedSeq, state.snapshot?.innings, state.snapshot?.cycleId, state.snapshot?.currentBowler?.name]);

  const refreshMatchOnly = useCallback(async () => {
    try {
      const snap = await apiRequest<MatchSnapshotResponse>(
        `/api/matches/${encodeURIComponent(matchId)}`,
      );
      if (!mountedRef.current) return;
      lastSeqRef.current = Math.max(lastSeqRef.current, snap.lastSeq);
      lastInningsRef.current = snap.innings;
      lastCycleRef.current = snap.cycleId;
      lastBowlerRef.current = snap.currentBowler?.name ?? null;
      saveOfflinePublicSnapshot(matchId, snap);
      dispatch({ type: 'INIT_SNAPSHOT', snapshot: snap });
    } catch {
      // silent; full reconnect/refresh handles errors
    }
  }, [matchId]);

  const refreshSnapshot = useCallback(async (): Promise<number | null> => {
    try {
      const [snap, lb, chat, sum] = await Promise.all([
        apiRequest<MatchSnapshotResponse>(`/api/matches/${encodeURIComponent(matchId)}`),
        apiRequest<{ leaderboard: LeaderboardRow[] }>(
          `/api/matches/${encodeURIComponent(matchId)}/leaderboard`,
        ),
        apiRequest<{ messages: ChatMessage[] }>(
          `/api/matches/${encodeURIComponent(matchId)}/chat`,
        ),
        apiRequest<{ summaries: InningsSummary[] }>(
          `/api/matches/${encodeURIComponent(matchId)}/summaries`,
        ),
      ]);
      if (!mountedRef.current) return null;
      lastSeqRef.current = Math.max(lastSeqRef.current, snap.lastSeq);
      lastInningsRef.current = snap.innings;
      lastCycleRef.current = snap.cycleId;
      saveOfflinePublicSnapshot(matchId, snap);
      dispatch({ type: 'INIT_SNAPSHOT', snapshot: snap });
      dispatch({ type: 'SET_LEADERBOARD', leaderboard: lb.leaderboard });
      dispatch({ type: 'SET_CHAT', messages: chat.messages });
      dispatch({ type: 'SET_SUMMARIES', summaries: sum.summaries });
      return snap.lastSeq;
    } catch {
      if (!mountedRef.current) return null;
      const cached = readOfflinePublicSnapshot(matchId);
      if (cached) {
        lastSeqRef.current = Math.max(lastSeqRef.current, cached.snapshot.lastSeq);
        dispatch({
          type: 'INIT_SNAPSHOT',
          snapshot: cached.snapshot,
          isOfflineCached: true,
          cachedAt: cached.cachedAt,
        });
      }
      dispatch({ type: 'SET_CONNECTION', state: navigator.onLine ? 'reconnecting' : 'offline' });
      return cached?.snapshot.lastSeq ?? null;
    }
  }, [matchId]);

  const repairGap = useCallback(async () => {
    if (gapFetchingRef.current) return;
    gapFetchingRef.current = true;
    try {
      const res = await apiRequest<{ balls: BallEvent[] }>(
        `/api/matches/${encodeURIComponent(matchId)}/balls?since=${lastSeqRef.current}`,
      );
      if (mountedRef.current && res.balls.length > 0) {
        dispatch({ type: 'MERGE_BALLS', balls: res.balls });
      }
    } catch {
      // will retry on next reconnect
    } finally {
      gapFetchingRef.current = false;
    }
  }, [matchId]);

  const loadOlderBalls = useCallback(async (): Promise<boolean> => {
    const oldestSeq = state.balls[0]?.seq;
    if (!oldestSeq || oldestSeq <= 1) return false;
    try {
      const res = await apiRequest<{ balls: BallEvent[]; hasMore: boolean }>(
        `/api/matches/${encodeURIComponent(matchId)}/balls/history?before=${oldestSeq}&limit=40`,
      );
      if (res.balls.length > 0) {
        dispatch({ type: 'PREPEND_OLDER_BALLS', balls: res.balls });
      }
      return res.hasMore;
    } catch {
      return false;
    }
  }, [matchId, state.balls]);

  const addOptimisticApprovedChat = useCallback((message: ChatMessage) => {
    dispatch({ type: 'ADD_CHAT', message });
  }, []);

  useEffect(() => {
    let cancelled = false;
    mountedRef.current = true;
    // Reset match-scoped cursors when switching matchId
    lastSeqRef.current = 0;
    lastInningsRef.current = null;
    lastCycleRef.current = null;

    const closeActiveSocket = () => {
      if (wsRef.current) {
        const old = wsRef.current;
        wsRef.current = null;
        old.close();
      }
    };

    const connect = (sinceOverride?: number) => {
      if (cancelled || !mountedRef.current) return;
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (!navigator.onLine) {
        closeActiveSocket();
        dispatch({ type: 'SET_CONNECTION', state: 'offline' });
        return;
      }

      closeActiveSocket();
      catchingUpRef.current = true;
      dispatch({
        type: 'SET_CONNECTION',
        state: retryAttemptRef.current > 0 ? 'reconnecting' : 'catching_up',
      });

      const since = Math.max(sinceOverride ?? 0, lastSeqRef.current);
      const ws = new WebSocket(buildWsUrl(matchId, since));
      wsRef.current = ws;

      ws.onmessage = (evt) => {
        if (cancelled || !mountedRef.current || wsRef.current !== ws) return;
        let parsed: WsEvent;
        try {
          parsed = JSON.parse(String(evt.data)) as WsEvent;
        } catch {
          return;
        }

        switch (parsed.type) {
          case 'ball': {
            const crossedBoundary =
              (lastCycleRef.current !== null && parsed.cycleId !== lastCycleRef.current) ||
              (lastInningsRef.current !== null && parsed.innings !== lastInningsRef.current);
            const bowlerChanged =
              lastBowlerRef.current !== null && parsed.bowler !== lastBowlerRef.current;
            const needsMatchSync =
              crossedBoundary ||
              bowlerChanged ||
              (!catchingUpRef.current &&
                (parsed.wicket !== null || (parsed.legal && parsed.ballInOver === 6)));
            if (lastSeqRef.current > 0 && parsed.seq > lastSeqRef.current + 1) {
              dispatch({ type: 'APPLY_BALL', ball: parsed, isCatchUp: catchingUpRef.current });
              void repairGap();
            } else {
              lastSeqRef.current = Math.max(lastSeqRef.current, parsed.seq);
              lastInningsRef.current = parsed.innings;
              lastCycleRef.current = parsed.cycleId;
              lastBowlerRef.current = parsed.bowler;
              dispatch({ type: 'APPLY_BALL', ball: parsed, isCatchUp: catchingUpRef.current });
            }
            if (needsMatchSync && !catchingUpRef.current) {
              void refreshMatchOnly();
            } else if (crossedBoundary) {
              void refreshSnapshot();
            }
            break;
          }
          case 'caught_up':
            catchingUpRef.current = false;
            retryAttemptRef.current = 0;
            dispatch({ type: 'SET_CONNECTION', state: 'live' });
            // Refresh authoritative scorecard/leaderboards quietly after catch-up
            void refreshSnapshot();
            break;
          case 'commentary':
            dispatch({
              type: 'PATCH_COMMENTARY',
              ballSeq: parsed.ballSeq,
              commentary: parsed.commentary,
              source: parsed.commentarySource,
            });
            break;
          case 'chat':
            dispatch({ type: 'ADD_CHAT', message: parsed.message });
            break;
          case 'chat_cleared':
            dispatch({ type: 'CLEAR_CHAT' });
            break;
          case 'leaderboard':
            dispatch({ type: 'SET_LEADERBOARD', leaderboard: parsed.leaderboard });
            break;
          case 'prediction_state':
            dispatch({
              type: 'SET_PREDICTION_STATE',
              nextPredictableOver: parsed.nextPredictableOver,
              settledWindow: parsed.settledWindow,
            });
            break;
          case 'innings_summary':
            dispatch({ type: 'ADD_SUMMARY', summary: parsed.summary });
            break;
          case 'presence':
            dispatch({ type: 'SET_PRESENCE', connections: parsed.connections });
            break;
        }
      };

      ws.onclose = () => {
        if (cancelled || !mountedRef.current || wsRef.current !== ws) return;
        wsRef.current = null;
        if (!navigator.onLine) {
          dispatch({ type: 'SET_CONNECTION', state: 'offline' });
          return;
        }
        dispatch({ type: 'SET_CONNECTION', state: 'reconnecting' });
        const attempt = retryAttemptRef.current;
        retryAttemptRef.current = Math.min(attempt + 1, 6);
        const base = Math.min(1000 * 2 ** attempt, 12000);
        const jitter = Math.random() * 400;
        reconnectTimerRef.current = window.setTimeout(() => connect(), base + jitter);
      };

      ws.onerror = () => {
        if (wsRef.current === ws) ws.close();
      };
    };

    const init = async () => {
      const snapSeq = await refreshSnapshot();
      if (cancelled) return;
      connect(snapSeq ?? lastSeqRef.current);
    };
    void init();

    const handleOnline = () => {
      if (cancelled) return;
      retryAttemptRef.current = 0;
      void refreshSnapshot().then((seq) => {
        if (!cancelled) connect(seq ?? lastSeqRef.current);
      });
    };
    const handleOffline = () => {
      if (cancelled) return;
      dispatch({ type: 'SET_CONNECTION', state: 'offline' });
      closeActiveSocket();
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      cancelled = true;
      mountedRef.current = false;
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      closeActiveSocket();
    };
  }, [matchId, refreshSnapshot, refreshMatchOnly, repairGap]);

  return { state, refreshSnapshot, loadOlderBalls, addOptimisticApprovedChat };
}
