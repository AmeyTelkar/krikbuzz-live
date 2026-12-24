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
  refreshSnapshot: () => Promise<void>;
  loadOlderBalls: () => Promise<boolean>;
  addOptimisticApprovedChat: (msg: ChatMessage) => void;
} {
  const [state, dispatch] = useReducer(liveMatchReducer, matchId, createInitialLiveState);
  const lastSeqRef = useRef(0);
  const lastInningsRef = useRef<number | null>(null);
  const lastCycleRef = useRef<number | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const retryAttemptRef = useRef(0);
  const gapFetchingRef = useRef(false);
  const mountedRef = useRef(true);
  const catchingUpRef = useRef(true);

  useEffect(() => {
    lastSeqRef.current = state.lastAppliedSeq;
    lastInningsRef.current = state.snapshot?.innings ?? null;
    lastCycleRef.current = state.snapshot?.cycleId ?? null;
  }, [state.lastAppliedSeq, state.snapshot?.innings, state.snapshot?.cycleId]);

  const refreshSnapshot = useCallback(async () => {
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
      if (!mountedRef.current) return;
      saveOfflinePublicSnapshot(matchId, snap);
      dispatch({ type: 'INIT_SNAPSHOT', snapshot: snap });
      dispatch({ type: 'SET_LEADERBOARD', leaderboard: lb.leaderboard });
      dispatch({ type: 'SET_CHAT', messages: chat.messages });
      dispatch({ type: 'SET_SUMMARIES', summaries: sum.summaries });
    } catch {
      if (!mountedRef.current) return;
      const cached = readOfflinePublicSnapshot(matchId);
      if (cached) {
        dispatch({
          type: 'INIT_SNAPSHOT',
          snapshot: cached.snapshot,
          isOfflineCached: true,
          cachedAt: cached.cachedAt,
        });
      }
      dispatch({ type: 'SET_CONNECTION', state: navigator.onLine ? 'reconnecting' : 'offline' });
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
    mountedRef.current = true;

    const connect = () => {
      if (!mountedRef.current) return;
      if (!navigator.onLine) {
        dispatch({ type: 'SET_CONNECTION', state: 'offline' });
        return;
      }

      catchingUpRef.current = true;
      dispatch({
        type: 'SET_CONNECTION',
        state: retryAttemptRef.current > 0 ? 'reconnecting' : 'catching_up',
      });

      const ws = new WebSocket(buildWsUrl(matchId, lastSeqRef.current));
      wsRef.current = ws;

      ws.onmessage = (evt) => {
        if (!mountedRef.current) return;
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
            if (lastSeqRef.current > 0 && parsed.seq > lastSeqRef.current + 1) {
              dispatch({ type: 'APPLY_BALL', ball: parsed, isCatchUp: catchingUpRef.current });
              void repairGap();
            } else {
              dispatch({ type: 'APPLY_BALL', ball: parsed, isCatchUp: catchingUpRef.current });
            }
            if (crossedBoundary) {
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
        if (!mountedRef.current) return;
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
        reconnectTimerRef.current = window.setTimeout(connect, base + jitter);
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    const init = async () => {
      await refreshSnapshot();
      connect();
    };
    void init();

    const handleOnline = () => {
      retryAttemptRef.current = 0;
      void refreshSnapshot().then(connect);
    };
    const handleOffline = () => {
      dispatch({ type: 'SET_CONNECTION', state: 'offline' });
      wsRef.current?.close();
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      mountedRef.current = false;
      if (reconnectTimerRef.current !== null) window.clearTimeout(reconnectTimerRef.current);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      wsRef.current?.close();
    };
  }, [matchId, refreshSnapshot, repairGap]);

  return { state, refreshSnapshot, loadOlderBalls, addOptimisticApprovedChat };
}
