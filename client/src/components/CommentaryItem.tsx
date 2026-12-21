import { useMemo, useRef, useState } from 'react';
import { Sparkles, ArrowUp } from 'lucide-react';
import type { BallEvent } from '@krikbuzz/shared';

type FeedFilter = 'all' | 'boundaries' | 'wickets';

function outcomeTile(ball: BallEvent): { label: string; cls: string } {
  if (ball.wicket) return { label: 'W', cls: 'bg-[#C81E45] text-white' };
  if (ball.extras.type === 'wide') return { label: 'Wd', cls: 'bg-[#FFF3DC] text-[#8A4A00] border border-[#E6B86A]' };
  if (ball.extras.type === 'noball') return { label: 'Nb', cls: 'bg-[#FFF3DC] text-[#8A4A00] border border-[#E6B86A]' };
  if (ball.extras.type === 'bye') return { label: `${ball.extras.runs}B`, cls: 'bg-[var(--control)] text-[var(--text)]' };
  if (ball.extras.type === 'legbye') return { label: `${ball.extras.runs}Lb`, cls: 'bg-[var(--control)] text-[var(--text)]' };
  if (ball.batRuns === 6) return { label: '6', cls: 'bg-[#157347] text-white' };
  if (ball.batRuns === 4) return { label: '4', cls: 'bg-[#1659B5] text-white' };
  if (ball.batRuns === 0) return { label: '•', cls: 'bg-[var(--control)] text-[var(--muted)]' };
  return { label: String(ball.batRuns), cls: 'bg-[var(--control)] text-[var(--text)]' };
}

export function CommentaryFeed({
  balls,
  onLoadOlder,
}: {
  balls: BallEvent[];
  onLoadOlder: () => Promise<boolean>;
}) {
  const [filter, setFilter] = useState<FeedFilter>('all');
  const [hasMore, setHasMore] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [isScrolledDown, setIsScrolledDown] = useState(false);
  const [seenSeqAtScroll, setSeenSeqAtScroll] = useState<number | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const latestSeq = balls[balls.length - 1]?.seq ?? 0;
  const newBallsWhileReading =
    isScrolledDown && seenSeqAtScroll !== null ? Math.max(0, latestSeq - seenSeqAtScroll) : 0;

  const grouped = useMemo(() => {
    const filtered = balls
      .filter((b) => {
        if (filter === 'boundaries') return b.batRuns === 4 || b.batRuns === 6;
        if (filter === 'wickets') return Boolean(b.wicket);
        return true;
      })
      .slice()
      .reverse();

    const groups: Array<{
      key: string;
      cycleId: number;
      innings: number;
      over: number;
      runs: number;
      wickets: number;
      endScore: string;
      items: BallEvent[];
    }> = [];
    const map = new Map<string, (typeof groups)[number]>();

    for (const b of filtered) {
      const key = `${b.cycleId}-${b.innings}-${b.over}`;
      let g = map.get(key);
      if (!g) {
        g = {
          key,
          cycleId: b.cycleId,
          innings: b.innings,
          over: b.over,
          runs: 0,
          wickets: 0,
          endScore: `${b.score.runs}/${b.score.wickets}`,
          items: [],
        };
        map.set(key, g);
        groups.push(g);
      }
      g.runs += b.runs;
      if (b.wicket) g.wickets += 1;
      g.items.push(b);
    }
    return groups;
  }, [balls, filter]);

  const handleScroll = () => {
    const el = containerRef.current;
    if (!el) return;
    if (el.scrollTop > 140) {
      if (!isScrolledDown) {
        setIsScrolledDown(true);
        setSeenSeqAtScroll(latestSeq);
      }
    } else {
      setIsScrolledDown(false);
      setSeenSeqAtScroll(null);
    }
  };

  const jumpToLatest = () => {
    containerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    setIsScrolledDown(false);
    setSeenSeqAtScroll(null);
  };

  const handleLoadOlder = async () => {
    setLoadingOlder(true);
    const more = await onLoadOlder();
    setHasMore(more);
    setLoadingOlder(false);
  };

  return (
    <div className="panel-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--border)]">
        <h2 className="font-display text-lg font-semibold">Live Commentary</h2>
        <div className="flex items-center gap-1.5" role="group" aria-label="Filter commentary">
          {(['all', 'boundaries', 'wickets'] as FeedFilter[]).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={`min-h-[36px] rounded-lg px-3 text-xs font-semibold capitalize transition ${
                filter === f
                  ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                  : 'bg-[var(--control)] text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              {f}
            </button>
          ))}
        </div>
      </div>

      {newBallsWhileReading > 0 && (
        <div className="sticky top-2 z-10 mt-2 flex justify-center">
          <button
            type="button"
            onClick={jumpToLatest}
            className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-3.5 py-1.5 text-xs font-bold text-[var(--accent-ink)] shadow-lg"
          >
            <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
            {newBallsWhileReading} new {newBallsWhileReading === 1 ? 'ball' : 'balls'}
          </button>
        </div>
      )}

      <div
        ref={containerRef}
        onScroll={handleScroll}
        className="custom-scroll mt-3 max-h-[540px] space-y-4 overflow-y-auto pr-1"
      >
        {grouped.length === 0 ? (
          <p className="py-10 text-center text-sm text-[var(--muted)]">
            {filter === 'all'
              ? 'Waiting for the first delivery…'
              : `No ${filter} in the current feed window yet.`}
          </p>
        ) : (
          grouped.map((g) => (
            <div key={g.key} className="space-y-2">
              <div className="flex items-center justify-between rounded-lg bg-[var(--control)]/60 px-3 py-1.5 text-xs">
                <span className="font-semibold text-[var(--text)]">
                  Inn {g.innings} · Over {g.over}
                </span>
                <span className="tabular-nums text-[var(--muted)]">
                  {g.runs} runs · {g.wickets} wkt · {g.endScore}
                </span>
              </div>
              <ul className="divide-y divide-[var(--border)]">
                {g.items.map((ball) => {
                  const tile = outcomeTile(ball);
                  return (
                    <li
                      key={`${ball.matchId}-${ball.seq}`}
                      className="flex items-start gap-3 py-2.5"
                    >
                      <div className="flex shrink-0 flex-col items-center gap-1 pt-0.5 w-11">
                        <span
                          className={`inline-flex h-8 w-8 items-center justify-center rounded-lg text-xs font-bold tabular-nums ${tile.cls}`}
                        >
                          {tile.label}
                        </span>
                        <span className="text-[11px] font-medium tabular-nums text-[var(--muted)]">
                          {ball.over - 1}.{ball.ballInOver}
                        </span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--muted)]">
                          <span className="font-semibold text-[var(--text)]">{ball.bowler}</span>
                          <span>to</span>
                          <span className="font-semibold text-[var(--text)]">{ball.batter}</span>
                          {ball.commentarySource === 'ai' && (
                            <span
                              className="inline-flex items-center gap-0.5 rounded bg-[var(--connected)]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[var(--connected)]"
                              title="AI-generated grounded commentary"
                            >
                              <Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
                              AI
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-sm leading-snug text-[var(--text)]">
                          {ball.commentary}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))
        )}

        {hasMore && balls.length >= 20 && (
          <div className="pt-2 text-center">
            <button
              type="button"
              disabled={loadingOlder}
              onClick={() => void handleLoadOlder()}
              className="control-btn min-h-[40px] px-4 text-xs font-semibold"
            >
              {loadingOlder ? 'Loading…' : 'Load older deliveries'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
