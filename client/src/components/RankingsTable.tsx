import { Trophy } from 'lucide-react';
import type { LeaderboardRow } from '@krikbuzz/shared';
import { useAuth } from '../lib/auth';

export function RankingsTable({
  leaderboard,
  cycleId,
}: {
  leaderboard: LeaderboardRow[];
  cycleId: number;
}) {
  const { user } = useAuth();
  const topThree = leaderboard.slice(0, 3);
  const myRow = user ? leaderboard.find((r) => r.userId === user.id) : null;
  const visible = leaderboard.slice(0, 10);
  const showMyPinned = Boolean(myRow && !visible.some((r) => r.userId === myRow.userId));

  const podiumStyle = (rank: number) =>
    rank === 1
      ? 'border-[#FFD166]/60 bg-[#FFD166]/10'
      : rank === 2
        ? 'border-[#CBD5E1]/50 bg-[#CBD5E1]/10'
        : 'border-[#CD7F32]/50 bg-[#CD7F32]/10';

  return (
    <section className="panel-surface p-4 space-y-3" aria-label="Prediction rankings">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Trophy className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
          <h2 className="font-display text-base font-bold">Rankings</h2>
        </div>
        <span className="text-[11px] text-[var(--muted)]">Game #{cycleId}</span>
      </div>

      {leaderboard.length === 0 ? (
        <p className="rounded-xl bg-[var(--control)]/50 p-3 text-xs text-[var(--muted)]">
          No settled picks in Game #{cycleId} yet. Points reset at the start of every new game so
          every fan has a fair shot.
        </p>
      ) : (
        <>
          {topThree.length > 0 && (
            <div className="grid grid-cols-3 gap-2">
              {topThree.map((row) => (
                <div
                  key={row.userId}
                  className={`rounded-xl border p-2 text-center ${podiumStyle(row.rank)}`}
                >
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--muted)]">
                    #{row.rank}
                  </div>
                  <div className="mx-auto mt-1 flex h-8 w-8 items-center justify-center rounded-full bg-[var(--control)] text-xs font-bold">
                    {row.initials}
                  </div>
                  <div className="mt-1 truncate text-xs font-semibold">{row.name}</div>
                  <div className="text-xs font-bold tabular-nums text-[var(--accent)]">
                    {row.points} pts
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border)] text-[10px] uppercase tracking-wider text-[var(--muted)]">
                  <th className="py-1.5 pr-2">#</th>
                  <th className="py-1.5 pr-2">Fan</th>
                  <th className="py-1.5 px-1 text-right">Exact</th>
                  <th className="py-1.5 pl-2 text-right">Pts</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {visible.map((row) => {
                  const isMe = user?.id === row.userId;
                  return (
                    <tr
                      key={row.userId}
                      className={isMe ? 'bg-[var(--accent)]/12 font-semibold' : ''}
                    >
                      <td className="py-2 pr-2 tabular-nums text-[var(--muted)]">{row.rank}</td>
                      <td className="py-2 pr-2">
                        <span className="truncate">
                          {row.name}
                          {isMe ? ' (you)' : ''}
                        </span>
                      </td>
                      <td className="py-2 px-1 text-right tabular-nums text-[var(--muted)]">
                        {row.exactHits}
                      </td>
                      <td className="py-2 pl-2 text-right font-bold tabular-nums">{row.points}</td>
                    </tr>
                  );
                })}
                {showMyPinned && myRow && (
                  <tr className="bg-[var(--accent)]/12 font-semibold border-t-2 border-[var(--accent)]/40">
                    <td className="py-2 pr-2 tabular-nums">{myRow.rank}</td>
                    <td className="py-2 pr-2">{myRow.name} (you)</td>
                    <td className="py-2 px-1 text-right tabular-nums">{myRow.exactHits}</td>
                    <td className="py-2 pl-2 text-right font-bold tabular-nums">{myRow.points}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="text-[11px] text-[var(--muted)]">
            Rankings reset on each new game. Tie-break: exact hits, then earliest pick.
          </p>
        </>
      )}
    </section>
  );
}
