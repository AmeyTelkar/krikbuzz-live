import { motion } from 'framer-motion';
import type { MatchSnapshotResponse } from '@krikbuzz/shared';
import { ClubCrest, CricketBallArt } from './Graphics';
import { OverStrip } from './OverStrip';
import { BatterRow, BowlerMiniRow } from './BatterRow';

export function MatchHero({
  snapshot,
  lastEventFlash,
}: {
  snapshot: MatchSnapshotResponse;
  lastEventFlash: { kind: 'four' | 'six' | 'wicket'; key: number } | null;
}) {
  const flashClass =
    lastEventFlash?.kind === 'six'
      ? 'hero-flash-six'
      : lastEventFlash?.kind === 'four'
        ? 'hero-flash-four'
        : lastEventFlash?.kind === 'wicket'
          ? 'hero-flash-wicket'
          : '';

  const liveAnnouncement = snapshot.lastBall
    ? snapshot.lastBall.wicket
      ? `Wicket! ${snapshot.battingTeam.shortName} ${snapshot.score.runs} for ${snapshot.score.wickets}.`
      : snapshot.lastBall.batRuns === 6
        ? `Six! ${snapshot.battingTeam.shortName} ${snapshot.score.runs} for ${snapshot.score.wickets}.`
        : snapshot.lastBall.batRuns === 4
          ? `Four! ${snapshot.battingTeam.shortName} ${snapshot.score.runs} for ${snapshot.score.wickets}.`
          : ''
    : '';

  const isBattingHome = snapshot.battingTeam.shortName === snapshot.homeTeam.shortName;
  const battingColor = isBattingHome ? snapshot.homeTeam.color : snapshot.awayTeam.color;
  const bowlingColor = isBattingHome ? snapshot.awayTeam.color : snapshot.homeTeam.color;

  return (
    <section
      key={snapshot.id}
      aria-label="Live match scorecard"
      className="hero-surface p-4 sm:p-6"
    >
      {/* Dedicated flash overlay so the 3D cricket ball never remounts mid-drag on 4/6/W */}
      {lastEventFlash && (
        <div
          key={`${lastEventFlash.kind}-${lastEventFlash.key}`}
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 rounded-[inherit] ${flashClass}`}
        />
      )}
      {/* Polite concise live announcement for significant events only */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>

      {/* Top row: Simulated T20 label + venue */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/12 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-[#F5F8FF]">
            Simulated T20
          </span>
          {snapshot.freeHit && (
            <span className="inline-flex items-center rounded-full bg-[#FFBE55] px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-[#07101A]">
              Free Hit
            </span>
          )}
          <span className="text-xs text-[#FFF0F4]">{snapshot.venue}</span>
        </div>
        <span className="text-[11px] font-medium tabular-nums text-[#FFF0F4]">
          Game #{snapshot.cycleId} · Seq #{snapshot.lastSeq}
        </span>
      </div>

      {/* Matchup header */}
      <div className="relative z-10 mt-3 flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2">
          <ClubCrest shortName={snapshot.battingTeam.shortName} color={battingColor} size={30} />
          <span className="font-display text-sm font-semibold sm:text-base text-[#F5F8FF]">
            {snapshot.battingTeam.name}
          </span>
        </div>
        <span className="text-xs font-medium uppercase tracking-wider text-[#C9D6ED]">vs</span>
        <div className="flex items-center gap-2">
          <ClubCrest shortName={snapshot.bowlingTeam.shortName} color={bowlingColor} size={28} />
          <span className="text-sm text-[#C9D6ED]">{snapshot.bowlingTeam.name}</span>
          {snapshot.innings1Summary && (
            <span className="rounded bg-black/25 px-2 py-0.5 text-xs font-semibold tabular-nums text-[#F5F8FF]">
              {snapshot.innings1Summary.score.runs}/{snapshot.innings1Summary.score.wickets} (
              {snapshot.innings1Summary.score.overs})
            </span>
          )}
        </div>
      </div>

      {/* Main score + 3D cricket ball */}
      <div className="relative z-10 mt-3 grid grid-cols-[1fr_auto] items-center gap-3">
        <div className="min-w-0 rounded-2xl bg-gradient-to-r from-[#1A0810]/55 via-[#1A0810]/25 to-transparent p-2.5 -ml-2">
          <div className="flex items-baseline gap-2.5">
            <motion.span
              key={`score-${snapshot.score.runs}-${snapshot.score.wickets}`}
              initial={{ y: 5, opacity: 0.72 }}
              animate={{ y: 0, opacity: 1 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="font-display text-[52px] leading-none font-bold tracking-tight tabular-nums text-[#F5F8FF] sm:text-[76px]"
            >
              {snapshot.score.runs}
              <span className="text-[36px] font-semibold text-[#C9D6ED] sm:text-[52px]">
                /{snapshot.score.wickets}
              </span>
            </motion.span>
            <span className="text-base font-semibold tabular-nums text-[#C9D6ED] sm:text-xl">
              ({snapshot.score.overs})
            </span>
          </div>

          <p className="mt-2 font-display text-sm font-semibold text-[var(--hero-accent)] sm:text-base">
            {snapshot.chaseLine}
          </p>

          {/* Compact stats strip */}
          <dl className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1 text-xs">
            <div className="flex items-baseline gap-1.5">
              <dt className="text-[#C9D6ED]">CRR</dt>
              <dd className="font-bold tabular-nums text-[#F5F8FF]">
                {snapshot.score.runRate.toFixed(2)}
              </dd>
            </div>
            {snapshot.target !== null && (
              <div className="flex items-baseline gap-1.5">
                <dt className="text-[#C9D6ED]">Target</dt>
                <dd className="font-bold tabular-nums text-[#F5F8FF]">{snapshot.target}</dd>
              </div>
            )}
            {snapshot.requiredRunRate !== null && snapshot.phase === 'innings2' && (
              <div className="flex items-baseline gap-1.5">
                <dt className="text-[#C9D6ED]">RRR</dt>
                <dd className="font-bold tabular-nums text-[#F5F8FF]">
                  {snapshot.requiredRunRate.toFixed(2)}
                </dd>
              </div>
            )}
          </dl>
        </div>

        {/* 3D spinning leather cricket ball — speeds up on 4 / 6 / W! */}
        <CricketBallArt
          spinFast={Boolean(lastEventFlash)}
          className="h-[112px] w-[112px] shrink-0 select-none sm:h-[164px] sm:w-[164px]"
        />
      </div>

      {/* Crease batters & current bowler */}
      {(snapshot.striker || snapshot.currentBowler) && (
        <div className="relative z-10 mt-3 grid min-w-0 max-w-full gap-2 overflow-hidden rounded-2xl border border-white/12 bg-[#060E24]/45 p-3 sm:grid-cols-2 sm:gap-4">
          <div className="min-w-0 space-y-1.5">
            {snapshot.striker && <BatterRow batter={snapshot.striker} onStrike />}
            {snapshot.nonStriker && <BatterRow batter={snapshot.nonStriker} onStrike={false} />}
          </div>
          <div className="min-w-0 flex flex-col justify-center border-t border-white/10 pt-2 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-4">
            {snapshot.currentBowler && <BowlerMiniRow bowler={snapshot.currentBowler} />}
            {snapshot.lastBall && (
              <p
                className="mt-1.5 min-w-0 truncate text-xs text-[#C9D6ED]"
                title={snapshot.lastBall.commentary}
              >
                Last: {snapshot.lastBall.commentary}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Chronological current over strip */}
      <div className="relative z-10 mt-3 pt-2.5 border-t border-white/22">
        <OverStrip overNumber={snapshot.over} balls={snapshot.currentOverBalls} />
      </div>
    </section>
  );
}
