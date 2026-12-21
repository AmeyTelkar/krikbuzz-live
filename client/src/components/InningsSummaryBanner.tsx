import { Sparkles } from 'lucide-react';
import type { InningsSummary } from '@krikbuzz/shared';

export function InningsSummaryBanner({ summary }: { summary: InningsSummary }) {
  return (
    <section
      aria-label={`Innings ${summary.innings} summary`}
      className="panel-surface border-[var(--accent)]/35 p-4 space-y-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
          <h3 className="font-display text-sm font-bold">
            Innings {summary.innings} Summary · Game #{summary.cycleId}
          </h3>
        </div>
        <span className="text-[11px] font-semibold tabular-nums text-[var(--muted)]">
          {summary.totalRuns}/{summary.totalWickets} ({summary.overs})
        </span>
      </div>
      <p className="text-sm font-medium text-[var(--text)]">{summary.resultLine}</p>
      <ul className="space-y-1.5 text-xs text-[var(--muted)]">
        {summary.highlights.map((h) => (
          <li key={h.id} className="flex items-start gap-2">
            <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]" aria-hidden="true" />
            <span>{h.text}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
