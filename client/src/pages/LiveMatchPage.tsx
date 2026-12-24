import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Radio, ClipboardList, Target, MessageSquare, HelpCircle, BarChart3 } from 'lucide-react';
import { useMatchSocket } from '../lib/useMatchSocket';
import { MatchHero } from '../components/MatchHero';
import { ConnectionBanner, ConnectionPill } from '../components/ConnectionBanner';
import { CommentaryFeed } from '../components/CommentaryItem';
import { ScorecardPanel } from '../components/ScorecardPanel';
import { PredictionCard } from '../components/PredictionCard';
import { RankingsTable } from '../components/RankingsTable';
import { ChatPanel } from '../components/ChatPanel';
import { AskPanel } from '../components/AskPanel';
import { InningsSummaryBanner } from '../components/InningsSummaryBanner';
import { GloveDrawers, type OpenGloveDrawer } from '../components/GloveDrawers';
import { useMediaQuery } from '../lib/useMediaQuery';

const InsightsPanel = lazy(() =>
  import('../components/InsightsPanel').then((m) => ({ default: m.InsightsPanel })),
);

type MainTab = 'live' | 'scorecard' | 'insights';
type MobileTab = 'live' | 'scorecard' | 'predict' | 'chat' | 'ask';
type RailTab = 'chat' | 'ask';

export function LiveMatchPage({
  matchId = 'demo',
  onConnectionChange,
}: {
  matchId?: string;
  onConnectionChange?: (pill: React.ReactNode) => void;
}) {
  const { state, refreshSnapshot, loadOlderBalls, addOptimisticApprovedChat } =
    useMatchSocket(matchId);
  const [mainTab, setMainTab] = useState<MainTab>('live');
  const [mobileTab, setMobileTab] = useState<MobileTab>('live');
  const [railTab, setRailTab] = useState<RailTab>('chat');
  const [drawerTalkTab, setDrawerTalkTab] = useState<RailTab>('chat');
  const [openDrawer, setOpenDrawer] = useState<OpenGloveDrawer>(null);
  const [hasPickedCurrentOver, setHasPickedCurrentOver] = useState(false);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [showStickyScore, setShowStickyScore] = useState(false);
  const heroSentinelRef = useRef<HTMLDivElement | null>(null);
  const seenChatIdsRef = useRef<Set<string>>(new Set());
  const chatSeededRef = useRef(false);

  const isMobileGlove = useMediaQuery('(max-width: 767px)');
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const [searchParams, setSearchParams] = useSearchParams();

  // Handle PWA manifest shortcuts (?open=play / ?open=talk) once on launch
  useEffect(() => {
    const openParam = searchParams.get('open');
    if (openParam !== 'play' && openParam !== 'talk') return;
    if (openParam === 'play') {
      setOpenDrawer('left');
    } else {
      setDrawerTalkTab('chat');
      setOpenDrawer('right');
    }
    const next = new URLSearchParams(searchParams);
    next.delete('open');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  // Reset pick indicator whenever the open prediction window changes
  const predictionWindowKey = state.nextPredictableOver
    ? `${state.nextPredictableOver.cycleId}:${state.nextPredictableOver.innings}:${state.nextPredictableOver.over}`
    : 'none';
  useEffect(() => {
    setHasPickedCurrentOver(false);
  }, [predictionWindowKey]);

  // Track unread chat messages arriving while Chat is not actively in view (never double-count on reconnect)
  useEffect(() => {
    const msgs = state.chatMessages;
    const isViewingChat =
      (openDrawer === 'right' && drawerTalkTab === 'chat') ||
      (isDesktop && openDrawer !== 'right' && railTab === 'chat') ||
      (!isDesktop && !isMobileGlove && openDrawer !== 'right' && mobileTab === 'chat');

    if (!chatSeededRef.current) {
      if (msgs.length > 0) {
        for (const m of msgs) seenChatIdsRef.current.add(m.id);
        chatSeededRef.current = true;
        setUnreadChatCount(0);
      }
      return;
    }

    if (isViewingChat) {
      for (const m of msgs) seenChatIdsRef.current.add(m.id);
      setUnreadChatCount(0);
      return;
    }

    let added = 0;
    for (const m of msgs) {
      if (!seenChatIdsRef.current.has(m.id)) {
        seenChatIdsRef.current.add(m.id);
        added += 1;
      }
    }
    if (added > 0) {
      setUnreadChatCount((c) => c + added);
    }
  }, [state.chatMessages, isMobileGlove, isDesktop, openDrawer, drawerTalkTab, railTab, mobileTab]);

  // Clear unread badge when opening Chat in either the Talk drawer or active view
  useEffect(() => {
    const isViewingChat =
      (openDrawer === 'right' && drawerTalkTab === 'chat') ||
      (isDesktop && openDrawer !== 'right' && railTab === 'chat') ||
      (!isDesktop && !isMobileGlove && openDrawer !== 'right' && mobileTab === 'chat');
    if (isViewingChat) {
      for (const m of state.chatMessages) seenChatIdsRef.current.add(m.id);
      setUnreadChatCount(0);
    }
  }, [isMobileGlove, isDesktop, openDrawer, drawerTalkTab, railTab, mobileTab, state.chatMessages]);

  useEffect(() => {
    onConnectionChange?.(<ConnectionPill state={state.connectionState} />);
  }, [state.connectionState, onConnectionChange]);

  useEffect(() => {
    const el = heroSentinelRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(
      (entries) => {
        setShowStickyScore(!entries[0]?.isIntersecting);
      },
      { threshold: 0.05 },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [state.snapshot?.id]);

  const snap = state.snapshot;
  const isOffline = state.connectionState === 'offline' || state.isOfflineCached;
  const latestSummary = state.summaries[0] ?? null;

  const handleJumpTab = (tab: 'live' | 'scorecard' | 'insights') => {
    setMainTab(tab);
    if (tab === 'live') setMobileTab('live');
    else setMobileTab('scorecard');
    if (openDrawer !== null) setOpenDrawer(null);
  };

  if (!snap) {
    return (
      <div className="mx-auto max-w-[1260px] px-4 py-6 sm:px-6 space-y-4">
        <div className="hero-surface h-[280px] animate-pulse opacity-80" />
        <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
          <div className="panel-surface h-[320px] animate-pulse" />
          <div className="panel-surface h-[240px] animate-pulse" />
        </div>
      </div>
    );
  }

  return (
    <>
      {/* Thin sticky score strip when scrolled past hero */}
      {showStickyScore && (
        <div className="sticky top-[57px] z-30 border-b border-[var(--border)] bg-[var(--header-bg)] backdrop-blur-md">
          <div className="mx-auto flex max-w-[1260px] items-center justify-between gap-3 px-4 py-2 text-xs sm:px-6">
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-display font-bold text-[var(--text)]">
                {snap.battingTeam.shortName} {snap.score.runs}/{snap.score.wickets}
              </span>
              <span className="tabular-nums text-[var(--muted)]">({snap.score.overs})</span>
            </div>
            <span className="truncate font-medium text-[var(--accent)]">{snap.chaseLine}</span>
          </div>
        </div>
      )}

      <main
        id="main-content"
        className="mx-auto max-w-[1260px] px-3.5 pb-24 pt-4 sm:px-6 lg:pb-10"
      >
        <ConnectionBanner
          state={state.connectionState}
          isOfflineCached={state.isOfflineCached}
          cachedAt={state.cachedAt}
          lastSeq={state.lastAppliedSeq}
        />

        {/* Desktop 2/3 match column + 1/3 action rail aligned at top of hero */}
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1.9fr)_minmax(340px,1fr)] items-start">
          {/* Primary Match Column */}
          <div className="min-w-0 space-y-4">
            <div ref={heroSentinelRef}>
              <MatchHero snapshot={snap} lastEventFlash={state.lastEventFlash} />
            </div>

            {latestSummary && latestSummary.cycleId === snap.cycleId && (
              <InningsSummaryBanner summary={latestSummary} />
            )}

            {/* Desktop tabs: Live feed / Scorecard / Insights */}
            {isDesktop && (
              <div className="space-y-4">
                <div
                  className="flex items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--panel)] p-1 w-fit"
                  role="tablist"
                  aria-label="Match view"
                >
                  {[
                    { id: 'live' as const, label: 'Live feed', icon: Radio },
                    { id: 'scorecard' as const, label: 'Scorecard', icon: ClipboardList },
                    { id: 'insights' as const, label: 'Insights', icon: BarChart3 },
                  ].map((tab) => {
                    const Icon = tab.icon;
                    const active = mainTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        role="tab"
                        type="button"
                        aria-selected={active}
                        onClick={() => setMainTab(tab.id)}
                        className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-4 text-sm font-semibold transition ${
                          active
                            ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                            : 'text-[var(--muted)] hover:text-[var(--text)]'
                        }`}
                      >
                        <Icon className="h-4 w-4" aria-hidden="true" />
                        {tab.label}
                      </button>
                    );
                  })}
                </div>

                {mainTab === 'live' && (
                  <CommentaryFeed balls={state.balls} onLoadOlder={loadOlderBalls} />
                )}
                {mainTab === 'scorecard' && (
                  <ScorecardPanel
                    innings1={snap.scorecard.innings1}
                    innings2={snap.scorecard.innings2}
                  />
                )}
                {mainTab === 'insights' && (
                  <Suspense
                    fallback={<div className="panel-surface h-[320px] animate-pulse" />}
                  >
                    <InsightsPanel
                      innings1={snap.scorecard.innings1}
                      innings2={snap.scorecard.innings2}
                    />
                  </Suspense>
                )}
              </div>
            )}

            {/* Mobile (<=767px): clean feed/scorecard/insights; Predict/Rankings/Chat/Ask live in Glove Drawers */}
            {isMobileGlove && (
              <div className="space-y-4">
                {mainTab === 'live' && (
                  <CommentaryFeed balls={state.balls} onLoadOlder={loadOlderBalls} />
                )}
                {mainTab === 'scorecard' && (
                  <ScorecardPanel
                    innings1={snap.scorecard.innings1}
                    innings2={snap.scorecard.innings2}
                  />
                )}
                {mainTab === 'insights' && (
                  <Suspense
                    fallback={<div className="panel-surface h-[260px] animate-pulse" />}
                  >
                    <InsightsPanel
                      innings1={snap.scorecard.innings1}
                      innings2={snap.scorecard.innings2}
                    />
                  </Suspense>
                )}
              </div>
            )}

            {/* Tablet (768px..1023px): existing bottom-tab view untouched */}
            {!isDesktop && !isMobileGlove && (
              <div className="space-y-4">
                {mobileTab === 'live' && (
                  <>
                    {openDrawer !== 'left' && (
                      <PredictionCard
                        matchId={snap.id}
                        nextPredictableOver={state.nextPredictableOver}
                        lastSettledBanner={state.lastSettledBanner}
                        isOffline={isOffline}
                        onPointsUpdated={() => void refreshSnapshot()}
                        onPickStatusChange={setHasPickedCurrentOver}
                      />
                    )}
                    <CommentaryFeed balls={state.balls} onLoadOlder={loadOlderBalls} />
                  </>
                )}
                {mobileTab === 'scorecard' && (
                  <>
                    <ScorecardPanel
                      innings1={snap.scorecard.innings1}
                      innings2={snap.scorecard.innings2}
                    />
                    <Suspense
                      fallback={<div className="panel-surface h-[260px] animate-pulse" />}
                    >
                      <InsightsPanel
                        innings1={snap.scorecard.innings1}
                        innings2={snap.scorecard.innings2}
                      />
                    </Suspense>
                  </>
                )}
                {mobileTab === 'predict' &&
                  (openDrawer === 'left' ? (
                    <div className="panel-surface p-4 text-center text-xs text-[var(--muted)]">
                      Predict &amp; Rankings open in Play drawer.
                    </div>
                  ) : (
                    <>
                      <PredictionCard
                        matchId={snap.id}
                        nextPredictableOver={state.nextPredictableOver}
                        lastSettledBanner={state.lastSettledBanner}
                        isOffline={isOffline}
                        onPointsUpdated={() => void refreshSnapshot()}
                        onPickStatusChange={setHasPickedCurrentOver}
                      />
                      <RankingsTable leaderboard={state.leaderboard} cycleId={snap.cycleId} />
                    </>
                  ))}
                {mobileTab === 'chat' &&
                  (openDrawer === 'right' ? (
                    <div className="panel-surface p-4 text-center text-xs text-[var(--muted)]">
                      Fan Chat open in Talk drawer.
                    </div>
                  ) : (
                    <ChatPanel
                      matchId={snap.id}
                      messages={state.chatMessages}
                      isOffline={isOffline}
                      onApprovedMessage={addOptimisticApprovedChat}
                    />
                  ))}
                {mobileTab === 'ask' &&
                  (openDrawer === 'right' ? (
                    <div className="panel-surface p-4 text-center text-xs text-[var(--muted)]">
                      Ask Match open in Talk drawer.
                    </div>
                  ) : (
                    <AskPanel matchId={snap.id} onJumpTab={handleJumpTab} />
                  ))}
              </div>
            )}
          </div>

          {/* Desktop Action Rail — stays unchanged at rest; yields cleanly while a Glove Drawer is open so nothing duplicates */}
          {isDesktop && (
            <aside className="flex flex-col gap-4" aria-label="Predict, rankings, chat and ask">
              {openDrawer === 'left' ? (
                <div className="panel-surface p-5 text-center text-xs text-[var(--muted)]">
                  Predict &amp; Rankings are open in the Play drawer — close to dock back here.
                </div>
              ) : (
                <>
                  <PredictionCard
                    matchId={snap.id}
                    nextPredictableOver={state.nextPredictableOver}
                    lastSettledBanner={state.lastSettledBanner}
                    isOffline={isOffline}
                    onPointsUpdated={() => void refreshSnapshot()}
                    onPickStatusChange={setHasPickedCurrentOver}
                  />

                  <RankingsTable leaderboard={state.leaderboard} cycleId={snap.cycleId} />
                </>
              )}

              {/* Compact Chat / Ask switcher in desktop rail */}
              <div className="space-y-2.5">
                <div
                  className="grid grid-cols-2 gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--panel)] p-1"
                  role="tablist"
                  aria-label="Fan chat and Ask the match"
                >
                  <button
                    role="tab"
                    type="button"
                    aria-selected={railTab === 'chat'}
                    onClick={() => setRailTab('chat')}
                    className={`inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg text-xs font-semibold ${
                      railTab === 'chat'
                        ? 'bg-[var(--control-hover)] text-[var(--text)]'
                        : 'text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                    Fan Chat
                  </button>
                  <button
                    role="tab"
                    type="button"
                    aria-selected={railTab === 'ask'}
                    onClick={() => setRailTab('ask')}
                    className={`inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg text-xs font-semibold ${
                      railTab === 'ask'
                        ? 'bg-[var(--control-hover)] text-[var(--text)]'
                        : 'text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    Ask Match
                  </button>
                </div>
                {openDrawer === 'right' ? (
                  <div className="panel-surface p-5 text-center text-xs text-[var(--muted)]">
                    Chat &amp; Ask Match are open in the Talk drawer — close to dock back here.
                  </div>
                ) : railTab === 'chat' ? (
                  <ChatPanel
                    matchId={snap.id}
                    messages={state.chatMessages}
                    isOffline={isOffline}
                    onApprovedMessage={addOptimisticApprovedChat}
                  />
                ) : (
                  <AskPanel matchId={snap.id} onJumpTab={handleJumpTab} />
                )}
              </div>
            </aside>
          )}
        </div>
      </main>

      {/* 3D Wicketkeeping Glove Drawers — shown on BOTH mobile and desktop, zero duplicate mounts */}
      <GloveDrawers
        openDrawer={openDrawer}
        onOpenDrawerChange={setOpenDrawer}
        predictionOpenUnpicked={Boolean(state.nextPredictableOver && !hasPickedCurrentOver)}
        unreadChatCount={unreadChatCount}
        wicketFlashKey={state.lastEventFlash?.kind === 'wicket' ? state.lastEventFlash.key : null}
        playContent={
          isMobileGlove || openDrawer === 'left' ? (
            <>
              <PredictionCard
                matchId={snap.id}
                nextPredictableOver={state.nextPredictableOver}
                lastSettledBanner={state.lastSettledBanner}
                isOffline={isOffline}
                onPointsUpdated={() => void refreshSnapshot()}
                onPickStatusChange={setHasPickedCurrentOver}
              />
              <RankingsTable leaderboard={state.leaderboard} cycleId={snap.cycleId} />
            </>
          ) : null
        }
        talkContent={
          isMobileGlove || openDrawer === 'right' ? (
            <div className="space-y-3">
              <div
                className="grid grid-cols-2 gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--panel-elevated)] p-1"
                role="tablist"
                aria-label="Fan chat and Ask the match"
              >
                <button
                  role="tab"
                  type="button"
                  aria-selected={drawerTalkTab === 'chat'}
                  onClick={() => setDrawerTalkTab('chat')}
                  className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg text-xs font-semibold ${
                    drawerTalkTab === 'chat'
                      ? 'bg-[var(--control-hover)] text-[var(--text)]'
                      : 'text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                  Fan Chat
                  {unreadChatCount > 0 && drawerTalkTab !== 'chat' && (
                    <span className="rounded-full bg-[var(--accent)] px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-[var(--accent-ink)]">
                      {unreadChatCount > 99 ? '99+' : unreadChatCount}
                    </span>
                  )}
                </button>
                <button
                  role="tab"
                  type="button"
                  aria-selected={drawerTalkTab === 'ask'}
                  onClick={() => setDrawerTalkTab('ask')}
                  className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg text-xs font-semibold ${
                    drawerTalkTab === 'ask'
                      ? 'bg-[var(--control-hover)] text-[var(--text)]'
                      : 'text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  Ask Match
                </button>
              </div>
              <div hidden={drawerTalkTab !== 'chat'}>
                <ChatPanel
                  matchId={snap.id}
                  messages={state.chatMessages}
                  isOffline={isOffline}
                  onApprovedMessage={addOptimisticApprovedChat}
                />
              </div>
              <div hidden={drawerTalkTab !== 'ask'}>
                <AskPanel matchId={snap.id} onJumpTab={handleJumpTab} />
              </div>
            </div>
          ) : null
        }
      />

      {/* Safe-area-aware Bottom Tab Bar (3 tabs on mobile <=767px; 5 tabs on tablet 768..1023px) */}
      {!isDesktop && (
        <nav
          aria-label="Primary sections"
          className="safe-pb fixed inset-x-0 bottom-0 z-40 border-t border-[var(--border)] bg-[var(--header-bg)] backdrop-blur-md"
        >
          {isMobileGlove ? (
            <div className="mx-auto grid max-w-md grid-cols-3 px-2 pt-1.5">
              {[
                { id: 'live' as const, label: 'Live', icon: Radio },
                { id: 'scorecard' as const, label: 'Card', icon: ClipboardList },
                { id: 'insights' as const, label: 'Insights', icon: BarChart3 },
              ].map((item) => {
                const Icon = item.icon;
                const active = mainTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setMainTab(item.id)}
                    aria-current={active ? 'page' : undefined}
                    className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-semibold transition ${
                      active ? 'text-[var(--accent)]' : 'text-[var(--muted)]'
                    }`}
                  >
                    <Icon className="h-5 w-5" aria-hidden="true" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="mx-auto grid max-w-lg grid-cols-5 px-1 pt-1.5">
              {[
                { id: 'live' as const, label: 'Live', icon: Radio },
                { id: 'scorecard' as const, label: 'Card', icon: ClipboardList },
                { id: 'predict' as const, label: 'Predict', icon: Target },
                { id: 'chat' as const, label: 'Chat', icon: MessageSquare },
                { id: 'ask' as const, label: 'Ask', icon: HelpCircle },
              ].map((item) => {
                const Icon = item.icon;
                const active = mobileTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setMobileTab(item.id)}
                    aria-current={active ? 'page' : undefined}
                    className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-semibold transition ${
                      active ? 'text-[var(--accent)]' : 'text-[var(--muted)]'
                    }`}
                  >
                    <Icon className="h-5 w-5" aria-hidden="true" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          )}
        </nav>
      )}
    </>
  );
}
