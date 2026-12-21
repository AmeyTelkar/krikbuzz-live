import { useState } from 'react';
import type { InningsScorecard } from '@krikbuzz/shared';

export function ScorecardPanel({
  innings1,
  innings2,
}: {
  innings1: InningsScorecard;
  innings2: InningsScorecard | null;
}) {
  const [selected, setSelected] = useState<1 | 2>(innings2 ? 2 : 1);
  const card = selected === 2 && innings2 ? innings2 : innings1;

  const batted = card.batters.filter((b) => b.status !== 'did_not_bat');
  const didNotBat = card.batters.filter((b) => b.status === 'did_not_bat');

  return (
    <div className="panel-surface p-4 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--border)]">
        <h2 className="font-display text-lg font-semibold">Full Scorecard</h2>
        <div className="flex items-center gap-1.5" role="tablist" aria-label="Select innings">
          <button
            role="tab"
            type="button"
            aria-selected={card.innings === 1}
            onClick={() => setSelected(1)}
            className={`min-h-[38px] rounded-lg px-3 text-xs font-semibold ${
              card.innings === 1
                ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                : 'bg-[var(--control)] text-[var(--muted)]'
            }`}
          >
            {innings1.battingShort} ({innings1.score.runs}/{innings1.score.wickets})
          </button>
          {innings2 && (
            <button
              role="tab"
              type="button"
              aria-selected={card.innings === 2}
              onClick={() => setSelected(2)}
              className={`min-h-[38px] rounded-lg px-3 text-xs font-semibold ${
                card.innings === 2
                  ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                  : 'bg-[var(--control)] text-[var(--muted)]'
              }`}
            >
              {innings2.battingShort} ({innings2.score.runs}/{innings2.score.wickets})
            </button>
          )}
        </div>
      </div>

      {/* Batting Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-[var(--border)] text-[11px] uppercase tracking-wider text-[var(--muted)]">
              <th className="py-2 pr-3 font-medium">Batter</th>
              <th className="py-2 px-2 text-right font-medium">R</th>
              <th className="py-2 px-2 text-right font-medium">B</th>
              <th className="py-2 px-2 text-right font-medium hidden sm:table-cell">4s</th>
              <th className="py-2 px-2 text-right font-medium hidden sm:table-cell">6s</th>
              <th className="py-2 pl-2 text-right font-medium">SR</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {batted.map((b) => (
              <tr key={b.name}>
                <td className="py-2 pr-3">
                  <div className="font-medium text-[var(--text)]">
                    {b.name}
                    {b.status === 'batting' && (
                      <span className="ml-1 text-[var(--accent)] font-bold" aria-label="on strike">
                        *
                      </span>
                    )}
                    {b.status === 'not_out' && (
                      <span className="ml-1 text-[var(--muted)] text-xs">(not out)</span>
                    )}
                  </div>
                  {b.dismissal && (
                    <div className="text-xs text-[var(--muted)]">{b.dismissal}</div>
                  )}
                </td>
                <td className="py-2 px-2 text-right font-bold tabular-nums">{b.runs}</td>
                <td className="py-2 px-2 text-right tabular-nums text-[var(--muted)]">{b.balls}</td>
                <td className="py-2 px-2 text-right tabular-nums text-[var(--muted)] hidden sm:table-cell">
                  {b.fours}
                </td>
                <td className="py-2 px-2 text-right tabular-nums text-[var(--muted)] hidden sm:table-cell">
                  {b.sixes}
                </td>
                <td className="py-2 pl-2 text-right tabular-nums text-[var(--muted)]">
                  {b.strikeRate.toFixed(1)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Extras & Total */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--control)]/50 px-3.5 py-2.5 text-xs">
        <div>
          <span className="font-semibold text-[var(--text)]">Extras: </span>
          <span className="tabular-nums text-[var(--muted)]">
            {card.extras.total} (wd {card.extras.wides}, nb {card.extras.noballs}, b{' '}
            {card.extras.byes}, lb {card.extras.legbyes})
          </span>
        </div>
        <div className="font-display text-sm font-bold tabular-nums text-[var(--text)]">
          Total {card.score.runs}/{card.score.wickets} ({card.score.overs} ov)
        </div>
      </div>

      {didNotBat.length > 0 && (
        <p className="text-xs text-[var(--muted)]">
          <span className="font-semibold text-[var(--text)]">Did not bat: </span>
          {didNotBat.map((p) => p.name).join(', ')}
        </p>
      )}

      {/* Bowling Table */}
      <div className="overflow-x-auto">
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
          Bowling
        </h3>
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-[var(--border)] text-[11px] uppercase tracking-wider text-[var(--muted)]">
              <th className="py-2 pr-3 font-medium">Bowler</th>
              <th className="py-2 px-2 text-right font-medium">O</th>
              <th className="py-2 px-2 text-right font-medium hidden sm:table-cell">M</th>
              <th className="py-2 px-2 text-right font-medium">R</th>
              <th className="py-2 px-2 text-right font-medium">W</th>
              <th className="py-2 pl-2 text-right font-medium">Econ</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {card.bowlers.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-3 text-xs text-[var(--muted)]">
                  No overs bowled yet.
                </td>
              </tr>
            ) : (
              card.bowlers.map((bw) => (
                <tr key={bw.name}>
                  <td className="py-2 pr-3 font-medium text-[var(--text)]">{bw.name}</td>
                  <td className="py-2 px-2 text-right tabular-nums text-[var(--muted)]">{bw.overs}</td>
                  <td className="py-2 px-2 text-right tabular-nums text-[var(--muted)] hidden sm:table-cell">
                    {bw.maidens}
                  </td>
                  <td className="py-2 px-2 text-right tabular-nums text-[var(--muted)]">{bw.runs}</td>
                  <td className="py-2 px-2 text-right font-bold tabular-nums">{bw.wickets}</td>
                  <td className="py-2 pl-2 text-right tabular-nums text-[var(--muted)]">
                    {bw.economy.toFixed(2)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Fall of Wickets */}
      {card.fallOfWickets.length > 0 && (
        <div>
          <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
            Fall of wickets
          </h3>
          <p className="text-xs leading-relaxed text-[var(--muted)] tabular-nums">
            {card.fallOfWickets
              .map((f) => `${f.runs}-${f.wicketNumber} (${f.batter}, ${f.overs})`)
              .join(' · ')}
          </p>
        </div>
      )}

      {/* Simple accessible runs-per-over bar summary */}
      {card.overs.length > 0 && (
        <div>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
            Runs per over
          </h3>
          <div className="flex items-end gap-1.5 overflow-x-auto pb-1">
            {card.overs.map((o) => {
              const height = Math.max(8, Math.min(64, o.runs * 3));
              return (
                <div
                  key={o.over}
                  className="flex flex-col items-center gap-1 min-w-[20px]"
                  title={`Over ${o.over}: ${o.runs} runs, ${o.wickets} wickets`}
                >
                  <span className="text-[10px] tabular-nums text-[var(--muted)]">{o.runs}</span>
                  <div
                    style={{ height: `${height}px` }}
                    className={`w-4 rounded-t ${
                      o.wickets > 0 ? 'bg-[var(--wicket)]' : 'bg-[var(--four)]'
                    }`}
                    aria-hidden="true"
                  />
                  <span className="text-[10px] tabular-nums text-[var(--muted)]">{o.over}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
