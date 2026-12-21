import type { BallEvent } from '@krikbuzz/shared';

function chipMeta(ball: BallEvent): { label: string; aria: string; cls: string } {
  if (ball.wicket) {
    return {
      label: 'W',
      aria: `Wicket: ${ball.wicket.player} ${ball.wicket.kind}`,
      cls: 'bg-[#FF627B] text-[#07101A] border-[#FF8EA0]',
    };
  }
  if (ball.extras.type === 'wide') {
    const label = ball.extras.runs > 1 ? `Wd+${ball.extras.runs - 1}` : 'Wd';
    return {
      label,
      aria: `Wide, ${ball.extras.runs} extra runs`,
      cls: 'bg-[#FFBE55]/20 text-[#FFD080] border-[#FFBE55]/50',
    };
  }
  if (ball.extras.type === 'noball') {
    const label = ball.batRuns > 0 ? `Nb+${ball.batRuns}` : 'Nb';
    return {
      label,
      aria: `No-ball, ${ball.runs} total runs`,
      cls: 'bg-[#FFBE55]/20 text-[#FFD080] border-[#FFBE55]/50',
    };
  }
  if (ball.extras.type === 'bye') {
    return {
      label: `${ball.extras.runs}B`,
      aria: `${ball.extras.runs} byes`,
      cls: 'bg-white/10 text-[#F5F8FF] border-white/25',
    };
  }
  if (ball.extras.type === 'legbye') {
    return {
      label: `${ball.extras.runs}Lb`,
      aria: `${ball.extras.runs} leg byes`,
      cls: 'bg-white/10 text-[#F5F8FF] border-white/25',
    };
  }
  if (ball.batRuns === 6) {
    return {
      label: '6',
      aria: 'Six runs',
      cls: 'bg-[#FFD166] text-[#1A0D06] border-[#FFE49E]',
    };
  }
  if (ball.batRuns === 4) {
    return {
      label: '4',
      aria: 'Four runs',
      cls: 'bg-[#59A8FF] text-[#06101F] border-[#8AC4FF]',
    };
  }
  if (ball.batRuns === 0) {
    return {
      label: '•',
      aria: 'Dot ball',
      cls: 'bg-white/10 text-[#E2EBF8] border-white/20',
    };
  }
  return {
    label: String(ball.batRuns),
    aria: `${ball.batRuns} ${ball.batRuns === 1 ? 'run' : 'runs'}`,
    cls: 'bg-white/14 text-[#F5F8FF] border-white/28',
  };
}

export function OverStrip({
  overNumber,
  balls,
  compact = false,
}: {
  overNumber: number;
  balls: BallEvent[];
  compact?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--hero-muted)]">
        Over {overNumber}
      </span>
      <ol
        className="flex flex-wrap items-center gap-1.5"
        aria-label={`Deliveries in over ${overNumber}`}
      >
        {balls.length === 0 ? (
          <li className="text-xs text-[var(--hero-muted)]">Ready to bowl</li>
        ) : (
          balls.map((ball) => {
            const meta = chipMeta(ball);
            return (
              <li key={ball.seq}>
                <span
                  aria-label={meta.aria}
                  title={`Seq #${ball.seq}: ${ball.commentary}`}
                  className={`inline-flex items-center justify-center rounded-full border font-bold tabular-nums ${meta.cls} ${
                    compact ? 'min-w-[26px] h-[26px] px-1.5 text-[11px]' : 'min-w-[30px] h-[30px] px-2 text-xs'
                  }`}
                >
                  {meta.label}
                </span>
              </li>
            );
          })
        )}
      </ol>
    </div>
  );
}
