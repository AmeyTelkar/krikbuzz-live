import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Shield, Play, RefreshCw } from 'lucide-react';
import { apiRequest, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';

interface AdminMetrics {
  instanceId: string;
  dbOk: boolean;
  redisConnected: boolean | null;
  connectedSockets: number;
  demoConnections: number;
  demo: {
    status: string;
    cycleId: number;
    lastSeq: number;
    intervalMs: number;
    lastBallAgeMs: number | null;
  } | null;
  llm: {
    configured: boolean;
    model: string;
    calls: number;
    budget: number;
    commentaryBudgetUsed: number;
    commentaryBudget: number;
    reservedBudgetUsed: number;
    reservedBudget: number;
    commentaryCalls: number;
    moderationCalls: number;
    askCalls: number;
    summaryCalls: number;
    failures: number;
    circuitOpen: boolean;
  };
  commentaryJobs: Record<string, number | null>;
  archives: {
    cycles: number;
    balls: number;
    uncompressedBytes: number;
    compressedBytes: number;
  };
  chatModeration: Record<string, number>;
  measurementNote: string;
}

export function AdminPage() {
  const { user, token, isAuthenticated, openAuth } = useAuth();
  const [stepMsg, setStepMsg] = useState<string | null>(null);
  const [stepping, setStepping] = useState(false);

  const isAdmin = isAuthenticated && user?.role === 'admin';

  const metrics = useQuery({
    queryKey: ['admin-metrics'],
    enabled: isAdmin,
    refetchInterval: 4000,
    queryFn: () => apiRequest<AdminMetrics>('/api/admin/metrics', { token }),
  });

  if (!isAuthenticated) {
    return (
      <main id="main-content" className="mx-auto max-w-xl px-4 py-12 text-center">
        <div className="panel-surface p-6 space-y-4">
          <Shield className="mx-auto h-8 w-8 text-[var(--accent)]" aria-hidden="true" />
          <h1 className="font-display text-2xl font-bold">Admin Console</h1>
          <p className="text-sm text-[var(--muted)]">
            Sign in with an admin account to view live diagnostics and trigger a safe single-ball
            step on the demo match.
          </p>
          <button
            type="button"
            onClick={() => openAuth('login')}
            className="cta-lime min-h-[44px] px-5 text-sm"
          >
            Sign in
          </button>
        </div>
      </main>
    );
  }

  if (!isAdmin) {
    return (
      <main id="main-content" className="mx-auto max-w-xl px-4 py-12 text-center">
        <div className="panel-surface p-6 space-y-2">
          <h1 className="font-display text-2xl font-bold">Forbidden</h1>
          <p className="text-sm text-[var(--muted)]">
            Your account has role <strong>{user?.role}</strong>. Admin access is enforced server-side.
          </p>
        </div>
      </main>
    );
  }

  const handleStep = async () => {
    setStepping(true);
    setStepMsg(null);
    try {
      const res = await apiRequest<{ lastSeq: number; cycleId: number }>(
        '/api/matches/demo/simulate',
        { method: 'POST', token, body: { action: 'step' } },
      );
      setStepMsg(`Committed seq #${res.lastSeq} (Game #${res.cycleId}).`);
      void metrics.refetch();
    } catch (err) {
      setStepMsg(err instanceof ApiError ? err.message : 'Step failed.');
    } finally {
      setStepping(false);
    }
  };

  const d = metrics.data;

  return (
    <main id="main-content" className="mx-auto max-w-[1100px] px-4 py-6 sm:px-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">Admin Console</h1>
          <p className="text-xs text-[var(--muted)]">
            Only <code>step</code> is allowed on public <code>demo</code> — pause, resume &amp;
            reset are blocked on demo by the server.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void metrics.refetch()}
            className="control-btn inline-flex min-h-[42px] items-center gap-1.5 px-3.5 text-xs font-semibold"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Refresh
          </button>
          <button
            type="button"
            disabled={stepping}
            onClick={() => void handleStep()}
            className="cta-lime inline-flex min-h-[42px] items-center gap-1.5 px-4 text-xs"
          >
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
            {stepping ? 'Stepping…' : 'Step 1 ball (demo)'}
          </button>
        </div>
      </div>

      {stepMsg && (
        <p className="rounded-xl border border-[var(--connected)]/35 bg-[var(--connected)]/10 px-4 py-2 text-xs font-medium">
          {stepMsg}
        </p>
      )}

      {d && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="panel-surface p-4">
            <div className="text-[11px] uppercase tracking-wider text-[var(--muted)]">Demo Cursor</div>
            <div className="mt-1 font-display text-2xl font-bold tabular-nums">
              #{d.demo?.lastSeq ?? 0}
            </div>
            <div className="text-xs text-[var(--muted)]">
              Game #{d.demo?.cycleId ?? 1} · age{' '}
              {d.demo?.lastBallAgeMs !== null && d.demo?.lastBallAgeMs !== undefined
                ? `${Math.round(d.demo.lastBallAgeMs / 1000)}s`
                : 'n/a'}
            </div>
          </div>

          <div className="panel-surface p-4">
            <div className="text-[11px] uppercase tracking-wider text-[var(--muted)]">Connections</div>
            <div className="mt-1 font-display text-2xl font-bold tabular-nums">
              {d.connectedSockets}
            </div>
            <div className="text-xs text-[var(--muted)]">
              demo: {d.demoConnections} · node: {d.instanceId}
            </div>
          </div>

          <div className="panel-surface p-4">
            <div className="text-[11px] uppercase tracking-wider text-[var(--muted)]">Infra</div>
            <div className="mt-1 font-display text-lg font-bold">
              DB {d.dbOk ? 'OK' : 'DOWN'}
            </div>
            <div className="text-xs text-[var(--muted)]">
              Redis: {d.redisConnected === null ? 'off (single-node)' : d.redisConnected ? 'connected' : 'disconnected'}
            </div>
          </div>

          <div className="panel-surface p-4">
            <div className="text-[11px] uppercase tracking-wider text-[var(--muted)]">Hosted LLM</div>
            <div className="mt-1 font-display text-lg font-bold tabular-nums">
              {d.llm.configured ? `${d.llm.calls}/${d.llm.budget}` : 'Unconfigured'}
            </div>
            <div className="text-xs text-[var(--muted)]">
              {d.llm.configured
                ? `${d.llm.model} · comm ${d.llm.commentaryBudgetUsed}/${d.llm.commentaryBudget} · rsv ${d.llm.reservedBudgetUsed}/${d.llm.reservedBudget}`
                : 'Deterministic template mode'}
            </div>
          </div>
        </div>
      )}

      {d && (
        <div className="grid gap-4 md:grid-cols-3">
          <div className="panel-surface p-4 space-y-2">
            <h2 className="font-display text-sm font-bold">Commentary Jobs &amp; Coverage</h2>
            <dl className="grid grid-cols-2 gap-y-1 text-xs">
              {Object.entries(d.commentaryJobs).map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-[var(--muted)]">{k}</dt>
                  <dd className="text-right font-semibold tabular-nums">{v ?? 'n/a'}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div className="panel-surface p-4 space-y-2">
            <h2 className="font-display text-sm font-bold">Lossless Ball Archives</h2>
            <dl className="grid grid-cols-2 gap-y-1 text-xs">
              <dt className="text-[var(--muted)]">Archived cycles</dt>
              <dd className="text-right font-semibold tabular-nums">{d.archives.cycles}</dd>
              <dt className="text-[var(--muted)]">Archived balls</dt>
              <dd className="text-right font-semibold tabular-nums">{d.archives.balls}</dd>
              <dt className="text-[var(--muted)]">Raw bytes</dt>
              <dd className="text-right font-semibold tabular-nums">{d.archives.uncompressedBytes}</dd>
              <dt className="text-[var(--muted)]">Compressed bytes</dt>
              <dd className="text-right font-semibold tabular-nums">{d.archives.compressedBytes}</dd>
            </dl>
          </div>
          <div className="panel-surface p-4 space-y-2">
            <h2 className="font-display text-sm font-bold">Chat Moderation Sources</h2>
            <dl className="grid grid-cols-2 gap-y-1 text-xs">
              {Object.entries(d.chatModeration).length === 0 ? (
                <div className="text-[var(--muted)] col-span-2">No chat messages yet.</div>
              ) : (
                Object.entries(d.chatModeration).map(([k, v]) => (
                  <div key={k} className="contents">
                    <dt className="text-[var(--muted)]">{k}</dt>
                    <dd className="text-right font-semibold tabular-nums">{v}</dd>
                  </div>
                ))
              )}
            </dl>
          </div>
        </div>
      )}
    </main>
  );
}
