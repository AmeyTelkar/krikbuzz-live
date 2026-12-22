import type { BatterLine, BowlerLine } from '@krikbuzz/shared';

export function BatterRow({
  batter,
  onStrike,
}: {
  batter: BatterLine;
  onStrike: boolean;
}) {
  return (
    <div className="flex min-w-0 items-center justify-between gap-2 text-sm">
      <div className="flex min-w-0 items-center gap-1.5">
        <span className="truncate font-medium text-[#F5F8FF]">{batter.name}</span>
        {onStrike && (
          <span
            className="inline-flex shrink-0 items-center gap-1 rounded bg-[#FFD166]/22 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#FFD166]"
            aria-label="on strike"
          >
            ★
          </span>
        )}
      </div>
      <div className="shrink-0 whitespace-nowrap tabular-nums text-right text-[#F5F8FF]">
        <span className="font-bold">{batter.runs}</span>
        <span className="ml-1 text-xs text-[#C9D6ED]">({batter.balls})</span>
      </div>
    </div>
  );
}

export function BowlerMiniRow({ bowler }: { bowler: BowlerLine }) {
  return (
    <div className="flex min-w-0 items-center justify-between gap-2 text-sm">
      <div className="flex min-w-0 items-baseline gap-1">
        <span className="shrink-0 text-[11px] uppercase tracking-wider text-[#C9D6ED]">Bowling ·</span>
        <span className="truncate font-medium text-[#F5F8FF]">{bowler.name}</span>
      </div>
      <div className="shrink-0 whitespace-nowrap tabular-nums text-right text-xs font-semibold text-[#F5F8FF]">
        {bowler.wickets}/{bowler.runs}{' '}
        <span className="font-normal text-[#C9D6ED]">({bowler.overs})</span>
      </div>
    </div>
  );
}
