import {
  ResponsiveContainer,
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import type { InningsScorecard } from '@krikbuzz/shared';

export function InsightsPanel({
  innings1,
  innings2,
}: {
  innings1: InningsScorecard;
  innings2: InningsScorecard | null;
}) {
  const maxOvers = Math.max(innings1.overs.length, innings2?.overs.length ?? 0);
  const wormData = Array.from({ length: maxOvers }, (_, idx) => {
    const over = idx + 1;
    const o1 = innings1.overs.find((o) => o.over === over);
    const o2 = innings2?.overs.find((o) => o.over === over);
    return {
      over,
      [innings1.battingShort]: o1?.endRuns ?? null,
      ...(innings2 ? { [innings2.battingShort]: o2?.endRuns ?? null } : {}),
    };
  });

  const active = innings2 ?? innings1;
  const barData = active.overs.map((o) => ({
    over: o.over,
    runs: o.runs,
    wickets: o.wickets,
  }));

  return (
    <div className="panel-surface p-4 space-y-5">
      <div>
        <h2 className="font-display text-lg font-semibold">Match Insights</h2>
        <p className="text-xs text-[var(--muted)]">
          Derived from completed overs in the same scorecard snapshot used by Ask.
        </p>
      </div>

      {/* Boundary & partnership summary */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl bg-[var(--control)]/60 p-3">
          <div className="text-[11px] uppercase tracking-wider text-[var(--muted)]">Fours</div>
          <div className="mt-0.5 font-display text-xl font-bold tabular-nums text-[var(--four)]">
            {innings1.fours + (innings2?.fours ?? 0)}
          </div>
        </div>
        <div className="rounded-xl bg-[var(--control)]/60 p-3">
          <div className="text-[11px] uppercase tracking-wider text-[var(--muted)]">Sixes</div>
          <div className="mt-0.5 font-display text-xl font-bold tabular-nums text-[var(--six)]">
            {innings1.sixes + (innings2?.sixes ?? 0)}
          </div>
        </div>
        <div className="rounded-xl bg-[var(--control)]/60 p-3">
          <div className="text-[11px] uppercase tracking-wider text-[var(--muted)]">Best Stand</div>
          <div className="mt-0.5 font-display text-xl font-bold tabular-nums">
            {active.bestPartnership.runs}
          </div>
        </div>
        <div className="rounded-xl bg-[var(--control)]/60 p-3">
          <div className="text-[11px] uppercase tracking-wider text-[var(--muted)]">Dot Balls</div>
          <div className="mt-0.5 font-display text-xl font-bold tabular-nums">
            {active.dots}
          </div>
        </div>
      </div>

      {maxOvers === 0 ? (
        <p className="rounded-xl bg-[var(--control)]/50 py-10 text-center text-xs text-[var(--muted)]">
          Charts appear as soon as the first completed over is recorded.
        </p>
      ) : (
        <div className="grid gap-5">
          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
              Cumulative runs worm ({innings1.battingShort}
              {innings2 ? ` vs ${innings2.battingShort}` : ' · innings 1 only so far'})
            </h3>
            <div className="h-[230px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={wormData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(143,36,54,0.12)" />
                  <XAxis dataKey="over" stroke="#5C5354" fontSize={11} />
                  <YAxis stroke="#5C5354" fontSize={11} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'var(--panel)',
                      border: '1px solid var(--border-strong)',
                      borderRadius: 12,
                      fontSize: 12,
                      color: 'var(--text)',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Line
                    type="monotone"
                    dataKey={innings1.battingShort}
                    stroke="#8F1648"
                    strokeWidth={2.5}
                    dot={false}
                    connectNulls
                  />
                  {innings2 && (
                    <Line
                      type="monotone"
                      dataKey={innings2.battingShort}
                      stroke="#D14772"
                      strokeWidth={2.5}
                      dot={false}
                      connectNulls
                    />
                  )}
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
              Runs per over ({active.battingShort})
            </h3>
            <div className="h-[200px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={barData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(143,36,54,0.12)" />
                  <XAxis dataKey="over" stroke="#5C5354" fontSize={11} />
                  <YAxis stroke="#5C5354" fontSize={11} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'var(--panel)',
                      border: '1px solid var(--border-strong)',
                      borderRadius: 12,
                      fontSize: 12,
                      color: 'var(--text)',
                    }}
                  />
                  <Bar dataKey="runs" fill="#8F2436" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <details className="rounded-xl border border-[var(--border)] bg-[var(--panel-elevated)] p-3">
            <summary className="cursor-pointer text-xs font-semibold text-[var(--text)]">
              View over-by-over data table (accessible text alternative)
            </summary>
            <div className="mt-2 overflow-x-auto">
              <table className="w-full text-left text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-[var(--border)] text-[10px] uppercase tracking-wider text-[var(--muted)]">
                    <th className="py-1.5 pr-2">Over</th>
                    <th className="py-1.5 px-2 text-right">{innings1.battingShort} Total</th>
                    {innings2 && (
                      <th className="py-1.5 px-2 text-right">{innings2.battingShort} Total</th>
                    )}
                    <th className="py-1.5 px-2 text-right">{active.battingShort} Runs</th>
                    <th className="py-1.5 pl-2 text-right">Wkts</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {Array.from({ length: maxOvers }, (_, idx) => {
                    const over = idx + 1;
                    const o1 = innings1.overs.find((o) => o.over === over);
                    const o2 = innings2?.overs.find((o) => o.over === over);
                    const act = active.overs.find((o) => o.over === over);
                    return (
                      <tr key={over}>
                        <td className="py-1.5 pr-2 font-medium">{over}</td>
                        <td className="py-1.5 px-2 text-right text-[var(--muted)]">
                          {o1 ? `${o1.endRuns}/${o1.endWickets}` : '—'}
                        </td>
                        {innings2 && (
                          <td className="py-1.5 px-2 text-right text-[var(--muted)]">
                            {o2 ? `${o2.endRuns}/${o2.endWickets}` : '—'}
                          </td>
                        )}
                        <td className="py-1.5 px-2 text-right font-semibold">
                          {act ? act.runs : '—'}
                        </td>
                        <td className="py-1.5 pl-2 text-right text-[var(--muted)]">
                          {act ? act.wickets : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </details>
        </div>
      )}
    </div>
  );
}
