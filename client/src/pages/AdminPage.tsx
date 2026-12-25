import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  Shield,
  Play,
  RefreshCw,
  Radio,
  Users,
  Database,
  Sparkles,
  Archive,
  MessageSquareText,
  ShieldCheck,
  ArrowLeft,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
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

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function pct(part: number, total: number): number {
  if (total <= 0) return 0;
  return Math.max(0, Math.min(100, (part / total) * 100));
}

function MeterBar({
  value,
  max,
  color,
  label,
}: {
  value: number;
  max: number;
  color: string;
  label: string;
}) {
  const width = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return (
    <div
      className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--control)]"
      role="progressbar"
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={Math.max(max, 1)}
    >
      <div
        className="h-full rounded-full transition-all duration-300"
        style={{ width: `${width}%`, backgroundColor: color }}
      />
    </div>
  );
}

const JOB_META: Array<{ key: string; label: string; color: string }> = [
  { key: 'ai_complete', label: 'AI Upgraded', color: '#15803d' },
  { key: 'skipped_budget', label: 'Template (Budget Cap)', color: '#64748b' },
  { key: 'expired_template', label: 'Template (Expired TTL)', color: '#d97706' },
  { key: 'failed', label: 'Failed Retries', color: '#dc2626' },
  { key: 'pending', label: 'Queued Pending', color: '#2563eb' },
];

const MOD_LABELS: Record<string, { label: string; color: string }> = {
  llm: { label: 'Hosted LLM Verified', color: '#15803d' },
  'local-fallback': { label: 'Local Fallback (Cap / Offline)', color: '#2563eb' },
};

export function AdminPage() {
  const { user, token, isAuthenticated, openAuth } = useAuth();
  const [stepMsg, setStepMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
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
        <div className="panel-surface p-7 space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--accent)]/15 text-[var(--accent)]">
            <Shield className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="font-display text-2xl font-bold">Admin Console</h1>
          <p className="text-sm text-[var(--muted)]">
            Sign in with the evaluator admin account to inspect live database, WebSocket, archive,
            and AI quota metrics or trigger one audited step on <code>demo</code>.
          </p>
          <button
            type="button"
            onClick={() => openAuth('login')}
            className="cta-lime min-h-[44px] px-6 text-sm"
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
        <div className="panel-surface p-7 space-y-3">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--wicket)]/15 text-[var(--wicket)]">
            <AlertTriangle className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="font-display text-2xl font-bold">Forbidden</h1>
          <p className="text-sm text-[var(--muted)]">
            Your account has role <strong>{user?.role}</strong>. Admin access is enforced
            server-side on every request.
          </p>
          <Link to="/" className="control-btn inline-flex min-h-[40px] items-center gap-1.5 px-4 text-xs font-semibold">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to Live Match
          </Link>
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
      setStepMsg({
        kind: 'ok',
        text: `Committed delivery seq #${res.lastSeq.toLocaleString()} (Game #${res.cycleId}).`,
      });
      void metrics.refetch();
    } catch (err) {
      setStepMsg({
        kind: 'err',
        text: err instanceof ApiError ? err.message : 'Step failed.',
      });
    } finally {
      setStepping(false);
    }
  };

  const d = metrics.data;
  const totalJobs = Number(d?.commentaryJobs.total ?? 0);
  const aiCoveragePct = Number(d?.commentaryJobs.aiCoveragePct ?? 0);
  const rawBytes = d?.archives.uncompressedBytes ?? 0;
  const gzBytes = d?.archives.compressedBytes ?? 0;
  const compressionRatio = gzBytes > 0 ? (rawBytes / gzBytes).toFixed(1) : null;
  const savedPct = rawBytes > 0 ? Math.max(0, Math.round((1 - gzBytes / rawBytes) * 100)) : 0;
  const modEntries = d ? Object.entries(d.chatModeration) : [];
  const totalModMsgs = modEntries.reduce((sum, [, count]) => sum + count, 0);
  const budgetPaused = Boolean(d && d.llm.configured && d.llm.budget === 0);

  return (
    <main id="main-content" className="mx-auto max-w-[1160px] px-4 py-6 sm:px-6 space-y-5">
      {/* Hero Banner */}
      <section className="hero-surface p-5 sm:p-6">
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/14 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-[#F5F8FF]">
                <Shield className="h-3 w-3" aria-hidden="true" />
                Restricted Evaluator Admin
              </span>
              {d && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-black/25 px-2.5 py-0.5 text-[11px] font-semibold text-[#F5F8FF]">
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${d.dbOk ? 'bg-[#52e7bc]' : 'bg-[#ff627b]'}`}
                    aria-hidden="true"
                  />
                  {d.dbOk ? 'System Healthy' : 'DB Degraded'}
                </span>
              )}
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#F5F8FF]">
              Admin Console
            </h1>
            <p className="text-xs sm:text-sm text-[#FFF0F4]/90">
              Live telemetry for PostgreSQL, WebSocket fan-out, gzip archives, and AI budgets. Only{' '}
              <code className="rounded bg-black/25 px-1.5 py-0.5 text-[11px]">step</code> is
              allowed on public{' '}
              <code className="rounded bg-black/25 px-1.5 py-0.5 text-[11px]">demo</code> — pause,
              resume &amp; reset return HTTP 403.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Link
              to="/"
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-white/25 bg-black/20 px-3.5 text-xs font-semibold text-[#F5F8FF] hover:bg-black/30"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Live Match
            </Link>
            <button
              type="button"
              onClick={() => void metrics.refetch()}
              disabled={metrics.isFetching}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-white/25 bg-white/14 px-3.5 text-xs font-semibold text-[#F5F8FF] hover:bg-white/22 disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${metrics.isFetching ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              Refresh
            </button>
            <button
              type="button"
              disabled={stepping}
              onClick={() => void handleStep()}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#FFD166] px-4 text-xs font-bold text-[#1A0810] shadow-lg hover:brightness-105 disabled:opacity-60"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              {stepping ? 'Stepping…' : 'Step 1 ball (demo)'}
            </button>
          </div>
        </div>
      </section>

      {stepMsg && (
        <div
          role="status"
          className={`flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-semibold ${
            stepMsg.kind === 'ok'
              ? 'border-[var(--connected)]/40 bg-[var(--connected)]/12 text-[var(--text)]'
              : 'border-[var(--wicket)]/40 bg-[var(--wicket)]/12 text-[var(--wicket)]'
          }`}
        >
          {stepMsg.kind === 'ok' ? (
            <CheckCircle2 className="h-4 w-4 text-[var(--connected)] shrink-0" aria-hidden="true" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span>{stepMsg.text}</span>
        </div>
      )}

      {metrics.isError && (
        <div
          role="alert"
          className="rounded-xl border border-[var(--wicket)]/40 bg-[var(--wicket)]/12 px-4 py-3 text-xs text-[var(--wicket)]"
        >
          Unable to load admin metrics right now. Click Refresh to retry.
        </div>
      )}

      {metrics.isLoading && !d && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="panel-surface h-[126px] animate-pulse" />
          ))}
        </div>
      )}

      {/* Top 4 KPI Cards */}
      {d && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="panel-surface card-lift p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)]">
                Demo Cursor
              </span>
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--accent)]/12 text-[var(--accent)]">
                <Radio className="h-4 w-4" aria-hidden="true" />
              </span>
            </div>
            <div className="font-display text-3xl font-bold tabular-nums leading-none">
              #{(d.demo?.lastSeq ?? 0).toLocaleString()}
            </div>
            <div className="flex items-center justify-between gap-2 text-xs text-[var(--muted)]">
              <span>Game #{d.demo?.cycleId ?? 1}</span>
              <span className="rounded-full bg-[var(--control)] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-[var(--text)]">
                {d.demo?.lastBallAgeMs !== null && d.demo?.lastBallAgeMs !== undefined
                  ? `${Math.round(d.demo.lastBallAgeMs / 1000)}s ago`
                  : 'idle'}
              </span>
            </div>
          </div>

          <div className="panel-surface card-lift p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)]">
                Live Connections
              </span>
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#2563eb]/15 text-[#2563eb]">
                <Users className="h-4 w-4" aria-hidden="true" />
              </span>
            </div>
            <div className="font-display text-3xl font-bold tabular-nums leading-none">
              {d.connectedSockets.toLocaleString()}
            </div>
            <div className="flex items-center justify-between gap-2 text-xs text-[var(--muted)]">
              <span>demo room: {d.demoConnections}</span>
              <span className="truncate rounded-full bg-[var(--control)] px-2 py-0.5 text-[11px] font-medium text-[var(--text)]">
                {d.instanceId}
              </span>
            </div>
          </div>

          <div className="panel-surface card-lift p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)]">
                Infrastructure
              </span>
              <span
                className={`flex h-8 w-8 items-center justify-center rounded-xl ${
                  d.dbOk ? 'bg-[var(--connected)]/15 text-[var(--connected)]' : 'bg-[var(--wicket)]/15 text-[var(--wicket)]'
                }`}
              >
                <Database className="h-4 w-4" aria-hidden="true" />
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="font-display text-2xl font-bold leading-none">
                PostgreSQL {d.dbOk ? 'OK' : 'DOWN'}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold ${
                  d.redisConnected === true
                    ? 'bg-[var(--connected)]/15 text-[var(--connected)]'
                    : 'bg-[var(--control)] text-[var(--muted)]'
                }`}
              >
                Redis:{' '}
                {d.redisConnected === null
                  ? 'Single-node'
                  : d.redisConnected
                    ? 'Connected'
                    : 'Disconnected'}
              </span>
              {d.demo?.intervalMs && (
                <span className="rounded-full bg-[var(--control)] px-2 py-0.5 font-medium tabular-nums text-[var(--muted)]">
                  {(d.demo.intervalMs / 1000).toFixed(2)}s / ball
                </span>
              )}
            </div>
          </div>

          <div className="panel-surface card-lift p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)]">
                Hosted LLM Budget
              </span>
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#7c3aed]/15 text-[#7c3aed]">
                <Sparkles className="h-4 w-4" aria-hidden="true" />
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-display text-2xl font-bold tabular-nums leading-none">
                {d.llm.configured ? `${d.llm.calls}/${d.llm.budget}` : 'Off'}
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                  !d.llm.configured || budgetPaused
                    ? 'bg-[var(--control)] text-[var(--muted)]'
                    : d.llm.circuitOpen
                      ? 'bg-[var(--wicket)]/15 text-[var(--wicket)]'
                      : 'bg-[var(--connected)]/15 text-[var(--connected)]'
                }`}
              >
                {!d.llm.configured
                  ? 'Template'
                  : budgetPaused
                    ? 'Paused (cap 0)'
                    : d.llm.circuitOpen
                      ? 'Circuit open'
                      : 'Active'}
              </span>
            </div>
            <div className="space-y-1.5 pt-0.5">
              <div className="flex items-center justify-between text-[10px] text-[var(--muted)] tabular-nums">
                <span>Commentary lane</span>
                <span>
                  {d.llm.commentaryBudgetUsed}/{d.llm.commentaryBudget}
                </span>
              </div>
              <MeterBar
                value={d.llm.commentaryBudgetUsed}
                max={d.llm.commentaryBudget}
                color="#7c3aed"
                label="Commentary lane daily budget"
              />
              <div className="flex items-center justify-between text-[10px] text-[var(--muted)] tabular-nums">
                <span>Reserved (Chat/Ask/Summary)</span>
                <span>
                  {d.llm.reservedBudgetUsed}/{d.llm.reservedBudget}
                </span>
              </div>
              <MeterBar
                value={d.llm.reservedBudgetUsed}
                max={d.llm.reservedBudget}
                color="#2563eb"
                label="Reserved interactive lane daily budget"
              />
            </div>
          </div>
        </div>
      )}

      {/* Bottom 3 Analytics Cards */}
      {d && (
        <div className="grid gap-4 lg:grid-cols-3">
          {/* Commentary Jobs & Coverage */}
          <div className="panel-surface p-5 flex flex-col gap-3.5">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#15803d]/15 text-[#15803d]">
                  <MessageSquareText className="h-4 w-4" aria-hidden="true" />
                </span>
                <div>
                  <h2 className="font-display text-sm font-bold">Commentary Jobs &amp; Coverage</h2>
                  <p className="text-[11px] text-[var(--muted)]">
                    {totalJobs.toLocaleString()} durable ball jobs recorded
                  </p>
                </div>
              </div>
              <span className="shrink-0 rounded-full bg-[var(--connected)]/15 px-2.5 py-0.5 text-xs font-bold tabular-nums text-[var(--connected)]">
                {aiCoveragePct.toFixed(1)}% AI
              </span>
            </div>

            {/* Segmented distribution bar */}
            <div
              className="flex h-2.5 w-full overflow-hidden rounded-full bg-[var(--control)]"
              role="img"
              aria-label={`Commentary breakdown: ${aiCoveragePct.toFixed(1)}% AI upgraded`}
            >
              {JOB_META.map((item) => {
                const count = Number(d.commentaryJobs[item.key] ?? 0);
                const w = pct(count, totalJobs);
                if (w <= 0) return null;
                return (
                  <div
                    key={item.key}
                    style={{ width: `${w}%`, backgroundColor: item.color }}
                    title={`${item.label}: ${count.toLocaleString()} (${w.toFixed(1)}%)`}
                  />
                );
              })}
            </div>

            <dl className="space-y-2 text-xs">
              {JOB_META.map((item) => {
                const count = Number(d.commentaryJobs[item.key] ?? 0);
                return (
                  <div key={item.key} className="flex items-center justify-between gap-2">
                    <dt className="flex items-center gap-2 text-[var(--muted)]">
                      <span
                        className="h-2 w-2 rounded-full shrink-0"
                        style={{ backgroundColor: item.color }}
                        aria-hidden="true"
                      />
                      <span>{item.label}</span>
                    </dt>
                    <dd className="flex items-center gap-2 font-semibold tabular-nums text-[var(--text)]">
                      <span>{count.toLocaleString()}</span>
                      <span className="w-10 text-right text-[10px] font-medium text-[var(--muted)]">
                        {pct(count, totalJobs).toFixed(0)}%
                      </span>
                    </dd>
                  </div>
                );
              })}
            </dl>
          </div>

          {/* Lossless Ball Archives */}
          <div className="panel-surface p-5 flex flex-col gap-3.5">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#d97706]/15 text-[#d97706]">
                  <Archive className="h-4 w-4" aria-hidden="true" />
                </span>
                <div>
                  <h2 className="font-display text-sm font-bold">Lossless Ball Archives</h2>
                  <p className="text-[11px] text-[var(--muted)]">
                    Gzip-compressed · zero deliveries deleted
                  </p>
                </div>
              </div>
              {compressionRatio && (
                <span className="shrink-0 rounded-full bg-[#d97706]/15 px-2.5 py-0.5 text-xs font-bold tabular-nums text-[#b45309]">
                  {compressionRatio}×
                </span>
              )}
            </div>

            <div className="rounded-xl border border-[var(--border)] bg-[var(--control)]/45 p-3 space-y-2">
              <div className="flex items-baseline justify-between text-xs">
                <span className="font-semibold text-[var(--text)]">Storage Footprint</span>
                <span className="text-[11px] font-bold tabular-nums text-[var(--connected)]">
                  {savedPct > 0 ? `${savedPct}% smaller` : 'Ready'}
                </span>
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-[10px] text-[var(--muted)] tabular-nums">
                  <span>Raw JSON</span>
                  <span>{formatBytes(rawBytes)}</span>
                </div>
                <MeterBar value={rawBytes} max={Math.max(rawBytes, 1)} color="#94a3b8" label="Raw archive bytes" />
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-[10px] text-[var(--muted)] tabular-nums">
                  <span>Compressed (gzip)</span>
                  <span>{formatBytes(gzBytes)}</span>
                </div>
                <MeterBar value={gzBytes} max={Math.max(rawBytes, 1)} color="#d97706" label="Compressed archive bytes" />
              </div>
            </div>

            <dl className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="rounded-xl border border-[var(--border)] px-3 py-2">
                <dt className="text-[10px] uppercase tracking-wider text-[var(--muted)]">
                  Archived Games
                </dt>
                <dd className="mt-0.5 font-display text-lg font-bold tabular-nums">
                  {d.archives.cycles.toLocaleString()}
                </dd>
              </div>
              <div className="rounded-xl border border-[var(--border)] px-3 py-2">
                <dt className="text-[10px] uppercase tracking-wider text-[var(--muted)]">
                  Archived Balls
                </dt>
                <dd className="mt-0.5 font-display text-lg font-bold tabular-nums">
                  {d.archives.balls.toLocaleString()}
                </dd>
              </div>
            </dl>
          </div>

          {/* Chat Moderation Sources */}
          <div className="panel-surface p-5 flex flex-col gap-3.5">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#2563eb]/15 text-[#2563eb]">
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                </span>
                <div>
                  <h2 className="font-display text-sm font-bold">Chat Moderation Sources</h2>
                  <p className="text-[11px] text-[var(--muted)]">
                    Approved messages only (blocked 422 never stored)
                  </p>
                </div>
              </div>
              <span className="shrink-0 rounded-full bg-[var(--control)] px-2.5 py-0.5 text-xs font-bold tabular-nums text-[var(--text)]">
                {totalModMsgs.toLocaleString()}
              </span>
            </div>

            {modEntries.length === 0 ? (
              <div className="flex flex-1 items-center justify-center rounded-xl border border-dashed border-[var(--border-strong)] p-6 text-center text-xs text-[var(--muted)]">
                No approved chat messages recorded yet.
              </div>
            ) : (
              <div className="space-y-3">
                {modEntries.map(([key, count]) => {
                  const meta = MOD_LABELS[key] ?? { label: key, color: '#64748b' };
                  const share = pct(count, totalModMsgs);
                  return (
                    <div key={key} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="flex items-center gap-2 text-[var(--text)] font-medium">
                          <span
                            className="h-2 w-2 rounded-full shrink-0"
                            style={{ backgroundColor: meta.color }}
                            aria-hidden="true"
                          />
                          {meta.label}
                        </span>
                        <span className="font-semibold tabular-nums text-[var(--text)]">
                          {count.toLocaleString()}{' '}
                          <span className="text-[10px] font-medium text-[var(--muted)]">
                            ({share.toFixed(0)}%)
                          </span>
                        </span>
                      </div>
                      <MeterBar
                        value={count}
                        max={totalModMsgs}
                        color={meta.color}
                        label={`${meta.label} share`}
                      />
                    </div>
                  );
                })}
              </div>
            )}

            <p className="mt-auto rounded-xl bg-[var(--control)]/55 px-3 py-2 text-[11px] leading-snug text-[var(--muted)]">
              Model: <code className="font-semibold text-[var(--text)]">{d.llm.model}</code> ·
              Failures today: <strong className="text-[var(--text)]">{d.llm.failures}</strong>
            </p>
          </div>
        </div>
      )}

      {d && (
        <p className="text-center text-[11px] text-[var(--muted)]">
          Auto-refreshing every 4s · {d.measurementNote}
        </p>
      )}
    </main>
  );
}
