import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type TouchEvent as ReactTouchEvent,
} from 'react';
import { X } from 'lucide-react';

const GLOVE_TOP_STORAGE_KEY = 'krikbuzz-glove-top-pct';

function clampGloveTopPct(pct: number): number {
  if (typeof window === 'undefined' || window.innerHeight <= 0) {
    return Math.max(18, Math.min(82, pct));
  }
  const vh = window.innerHeight;
  const headerClear = 56 + 48; // sticky header + half glove height + margin
  const bottomNavClear = window.innerWidth < 1024 ? 72 + 48 : 48;
  const minPct = Math.min(50, (headerClear / vh) * 100);
  const maxPct = Math.max(50, ((vh - bottomNavClear) / vh) * 100);
  return Math.max(minPct, Math.min(maxPct, pct));
}

function readStoredGloveTopPct(): number {
  try {
    const raw = localStorage.getItem(GLOVE_TOP_STORAGE_KEY);
    if (raw === null) return 50;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return 50;
    return clampGloveTopPct(parsed);
  } catch {
    return 50;
  }
}

export type GloveSide = 'left' | 'right';
export type OpenGloveDrawer = GloveSide | null;

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

/**
 * Layered 3D wicketkeeping glove SVG (zero WebGL, small bundle).
 * Left orientation shows the palm/fingers facing right toward the match field;
 * right glove mirrors horizontally via CSS transform: scaleX(-1).
 */
function WicketGloveSvg({ side, catching }: { side: GloveSide; catching: boolean }) {
  const uid = side === 'left' ? 'glv-l' : 'glv-r';
  return (
    <svg
      width="56"
      height="84"
      viewBox="0 0 56 84"
      fill="none"
      aria-hidden="true"
      className={`glove-svg ${side === 'right' ? 'glove-svg-mirror' : ''} ${catching ? 'glove-svg-catch' : ''}`}
    >
      <defs>
        <linearGradient id={`${uid}-body`} x1="4" y1="6" x2="50" y2="68" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="var(--glove-leather-hi)" />
          <stop offset="48%" stopColor="var(--glove-leather)" />
          <stop offset="100%" stopColor="var(--glove-leather-lo)" />
        </linearGradient>
        <linearGradient id={`${uid}-pad`} x1="12" y1="18" x2="48" y2="56" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="var(--glove-pad-hi)" />
          <stop offset="100%" stopColor="var(--glove-pad-lo)" />
        </linearGradient>
        <linearGradient id={`${uid}-cuff`} x1="6" y1="58" x2="40" y2="82" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="var(--glove-cuff-hi)" />
          <stop offset="100%" stopColor="var(--glove-cuff-lo)" />
        </linearGradient>
        <radialGradient id={`${uid}-spec`} cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(22 24) rotate(55) scale(22 14)">
          <stop offset="0%" stopColor="rgba(255,255,255,0.55)" />
          <stop offset="60%" stopColor="rgba(255,255,255,0.12)" />
          <stop offset="100%" stopColor="rgba(255,255,255,0)" />
        </radialGradient>
        <radialGradient id={`${uid}-pocket`} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0%" stopColor="rgba(0,0,0,0.28)" />
          <stop offset="100%" stopColor="rgba(0,0,0,0)" />
        </radialGradient>
        <radialGradient id={`${uid}-ball`} cx="0.34" cy="0.28" r="0.72">
          <stop offset="0%" stopColor="#ffc0ce" />
          <stop offset="35%" stopColor="#e64366" />
          <stop offset="80%" stopColor="#8c122f" />
          <stop offset="100%" stopColor="#430615" />
        </radialGradient>
      </defs>

      {/* Soft cast shadow behind glove layers */}
      <ellipse cx="26" cy="48" rx="22" ry="30" fill="rgba(0,0,0,0.24)" />

      {/* Outer wrist cuff & strap */}
      <path
        d="M8 58 L35 55 C38 66 37 76 34 80 L9 81 C6 76 5 67 8 58 Z"
        fill={`url(#${uid}-cuff)`}
        stroke="var(--glove-border)"
        strokeWidth="1.2"
      />
      <rect x="9" y="67" width="25" height="6" rx="3" fill="var(--glove-accent)" opacity="0.92" />
      <line x1="12" y1="70" x2="31" y2="70" stroke="var(--glove-stitch)" strokeWidth="1" strokeDasharray="2.5 2.5" opacity="0.8" />

      {/* Thumb + reinforced triangular wicketkeeping webbing */}
      <path
        d="M27 30 L42 15 C46 11 52 14 51 20 L48 31 C46 36 40 42 33 44 Z"
        fill={`url(#${uid}-body)`}
        stroke="var(--glove-border)"
        strokeWidth="1.1"
      />
      {/* Webbing pocket between index finger and thumb */}
      <path
        d="M28 16 C36 16 42 19 45 26 C39 30 33 31 28 30 Z"
        fill={`url(#${uid}-pad)`}
        stroke="var(--glove-stitch)"
        strokeWidth="1.1"
      />
      <path
        d="M31 18 L40 27 M35 17 L43 24 M30 24 L42 20"
        stroke="var(--glove-stitch)"
        strokeWidth="0.9"
        strokeLinecap="round"
        opacity="0.82"
      />

      {/* Four contoured padded fingers */}
      {/* Pinky */}
      <rect x="5" y="18" width="9" height="27" rx="4.5" transform="rotate(-10 9.5 31)" fill={`url(#${uid}-body)`} stroke="var(--glove-border)" strokeWidth="1.05" />
      {/* Ring */}
      <rect x="12" y="10" width="9.5" height="31" rx="4.75" transform="rotate(-4 16.5 25)" fill={`url(#${uid}-body)`} stroke="var(--glove-border)" strokeWidth="1.05" />
      {/* Middle */}
      <rect x="20" y="6" width="10" height="34" rx="5" transform="rotate(2 25 23)" fill={`url(#${uid}-body)`} stroke="var(--glove-border)" strokeWidth="1.05" />
      {/* Index */}
      <rect x="28" y="9" width="9.5" height="32" rx="4.75" transform="rotate(8 32.5 25)" fill={`url(#${uid}-body)`} stroke="var(--glove-border)" strokeWidth="1.05" />

      {/* Main palm & grip padding */}
      <path
        d="M6 34 C6 25 14 21 25 22 C35 23 41 30 41 42 C41 53 35 59 24 60 C12 61 6 52 6 34 Z"
        fill={`url(#${uid}-body)`}
        stroke="var(--glove-border)"
        strokeWidth="1.2"
      />
      <path
        d="M11 33 C12 27 19 25 27 26 C33 27 36 33 36 42 C36 50 31 54 23 55 C14 55 10 46 11 33 Z"
        fill={`url(#${uid}-pad)`}
      />

      {/* Inner pocket shading + subtle pimpled grip dots */}
      <ellipse cx="26" cy="36" rx="11" ry="12" fill={`url(#${uid}-pocket)`} />
      <g fill="var(--glove-stitch)" opacity="0.52">
        <circle cx="18" cy="34" r="1.1" />
        <circle cx="23" cy="32" r="1.1" />
        <circle cx="28" cy="33" r="1.1" />
        <circle cx="17" cy="40" r="1.1" />
        <circle cx="22" cy="38" r="1.1" />
        <circle cx="27" cy="39" r="1.1" />
        <circle cx="32" cy="38" r="1.1" />
        <circle cx="19" cy="46" r="1.1" />
        <circle cx="25" cy="45" r="1.1" />
        <circle cx="30" cy="44" r="1.1" />
      </g>

      {/* Reinforced stitching lines along palm and finger tips */}
      <path
        d="M11 36 C12 50 20 55 31 52"
        stroke="var(--glove-stitch)"
        strokeWidth="1.2"
        strokeDasharray="3 2.5"
        strokeLinecap="round"
        opacity="0.9"
      />
      <path
        d="M15 14 L15 21 M24 10 L24 18 M33 13 L32 20"
        stroke="var(--glove-accent)"
        strokeWidth="1.5"
        strokeLinecap="round"
        opacity="0.88"
      />

      {/* Glossy top-edge specular highlight */}
      <ellipse cx="22" cy="24" rx="15" ry="12" fill={`url(#${uid}-spec)`} />

      {/* Catch-animation leather cricket ball dropping into the glove pocket */}
      <g className={`glove-catch-ball ${catching ? 'is-catching' : ''}`}>
        <circle cx="29" cy="33" r="7.5" fill={`url(#${uid}-ball)`} stroke="rgba(255,255,255,0.45)" strokeWidth="0.7" />
        <path
          d="M25 27.5 C27.5 31 27.5 35 25 38.5 M30 26.5 C32.5 30 32.5 35 30 39"
          stroke="#FFFDF9"
          strokeWidth="1.1"
          strokeDasharray="2 1.6"
          strokeLinecap="round"
        />
      </g>
    </svg>
  );
}

interface GloveDrawersProps {
  openDrawer: OpenGloveDrawer;
  onOpenDrawerChange: (drawer: OpenGloveDrawer) => void;
  predictionOpenUnpicked: boolean;
  unreadChatCount: number;
  wicketFlashKey: number | null;
  playContent: ReactNode;
  talkContent: ReactNode;
}

/**
 * Mobile-only (<= 767px) overlay Glove Drawers:
 * - Two fixed 3D wicketkeeping glove edge buttons at vertical centre
 * - Fades to ~60% and tucks further off-screen during scroll, returning after 1.5s idle
 * - Supports backdrop tap, second glove tap, Escape, and edge swipe to close
 * - Traps keyboard focus inside role="dialog" aria-modal and restores focus on close
 * - Locks body scroll only while open, keeping scroll position untouched
 * - Keeps child panels mounted once (inert when closed) so state/badges stay live
 */
export function GloveDrawers({
  openDrawer,
  onOpenDrawerChange,
  predictionOpenUnpicked,
  unreadChatCount,
  wicketFlashKey,
  playContent,
  talkContent,
}: GloveDrawersProps) {
  const [scrollIdleFaded, setScrollIdleFaded] = useState(false);
  const [catchPulseKey, setCatchPulseKey] = useState(0);
  const [catchingSide, setCatchingSide] = useState<'left' | 'right' | 'both' | null>(null);
  const [gloveTopPct, setGloveTopPct] = useState<number>(() => readStoredGloveTopPct());
  const [isDraggingGlove, setIsDraggingGlove] = useState(false);

  const layerRef = useRef<HTMLDivElement | null>(null);
  const leftBtnRef = useRef<HTMLButtonElement | null>(null);
  const rightBtnRef = useRef<HTMLButtonElement | null>(null);
  const leftDrawerRef = useRef<HTMLDivElement | null>(null);
  const rightDrawerRef = useRef<HTMLDivElement | null>(null);
  const prevOpenRef = useRef<OpenGloveDrawer>(null);
  const lastWicketKeyRef = useRef<number | null>(null);
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);
  const idleTimerRef = useRef<number | null>(null);
  const catchTimerRef = useRef<number | null>(null);
  const suppressClickRef = useRef(false);
  const dragRef = useRef<{
    pointerId: number;
    side: GloveSide;
    startY: number;
    startTopPx: number;
    currentPct: number;
    moved: boolean;
  } | null>(null);

  // Re-clamp vertical position cleanly if the viewport resizes/rotates
  useEffect(() => {
    const onResize = () => {
      setGloveTopPct((prev) => clampGloveTopPct(prev));
    };
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const persistTopPct = (next: number) => {
    const clamped = clampGloveTopPct(next);
    setGloveTopPct(clamped);
    if (layerRef.current) {
      layerRef.current.style.setProperty('--glove-top', `${clamped.toFixed(2)}%`);
    }
    try {
      localStorage.setItem(GLOVE_TOP_STORAGE_KEY, clamped.toFixed(2));
    } catch {
      // ignore storage quota errors
    }
  };

  const handleGlovePointerDown = (side: GloveSide, e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    suppressClickRef.current = false;
    dragRef.current = {
      pointerId: e.pointerId,
      side,
      startY: e.clientY,
      startTopPx: (gloveTopPct / 100) * window.innerHeight,
      currentPct: gloveTopPct,
      moved: false,
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore capture errors on synthetic events
    }
  };

  const handleGlovePointerMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || e.pointerId !== drag.pointerId) return;
    const dy = e.clientY - drag.startY;
    if (!drag.moved && Math.abs(dy) <= 6) return;

    if (!drag.moved) {
      drag.moved = true;
      setScrollIdleFaded(false);
      setIsDraggingGlove(true);
    }
    const nextPct = clampGloveTopPct(((drag.startTopPx + dy) / window.innerHeight) * 100);
    drag.currentPct = nextPct;
    if (layerRef.current) {
      layerRef.current.style.setProperty('--glove-top', `${nextPct.toFixed(2)}%`);
    }
  };

  const endGloveDrag = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || e.pointerId !== drag.pointerId) return;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore release errors
    }
    dragRef.current = null;
    if (drag.moved) {
      suppressClickRef.current = true;
      setIsDraggingGlove(false);
      persistTopPct(drag.currentPct);
    }
  };

  const handleGloveKeyDown = (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      persistTopPct(gloveTopPct - 5);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      persistTopPct(gloveTopPct + 5);
    }
  };

  const triggerCatch = (side: 'left' | 'right' | 'both', vibrate = false) => {
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (vibrate && !reduced && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate([35, 25, 60]);
      } catch {
        // ignore unsupported vibration errors
      }
    }
    if (reduced) return;
    setCatchingSide(null);
    // Restart animation cleanly across rapid taps/wickets
    if (catchTimerRef.current !== null) window.clearTimeout(catchTimerRef.current);
    setCatchPulseKey((k) => k + 1);
    window.requestAnimationFrame(() => {
      setCatchingSide(side);
      catchTimerRef.current = window.setTimeout(() => setCatchingSide(null), 540);
    });
  };

  // Trigger catch + gentle haptic vibration on live wicket events
  useEffect(() => {
    if (wicketFlashKey === null || wicketFlashKey === lastWicketKeyRef.current) return;
    lastWicketKeyRef.current = wicketFlashKey;
    triggerCatch('both', true);
  }, [wicketFlashKey]);

  // Fade & tuck handles while scrolling; restore after 1.5s idle
  useEffect(() => {
    const handleScroll = () => {
      setScrollIdleFaded(true);
      if (idleTimerRef.current !== null) window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = window.setTimeout(() => {
        setScrollIdleFaded(false);
      }, 1500);
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
      if (idleTimerRef.current !== null) window.clearTimeout(idleTimerRef.current);
      if (catchTimerRef.current !== null) window.clearTimeout(catchTimerRef.current);
    };
  }, []);

  // Lock body scroll only while a drawer is open (without jumping scroll position)
  useEffect(() => {
    if (!openDrawer) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [openDrawer]);

  // Focus management: focus inside dialog on open, trap Tab/Shift+Tab, Esc closes, restore focus
  useEffect(() => {
    const prev = prevOpenRef.current;
    prevOpenRef.current = openDrawer;

    if (!openDrawer) {
      if (prev === 'left') leftBtnRef.current?.focus();
      if (prev === 'right') rightBtnRef.current?.focus();
      return;
    }

    const drawerEl = openDrawer === 'left' ? leftDrawerRef.current : rightDrawerRef.current;
    if (!drawerEl) return;

    const focusTimer = window.setTimeout(() => {
      const focusables = drawerEl.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
      focusables[0]?.focus();
    }, 30);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onOpenDrawerChange(null);
        return;
      }
      if (e.key !== 'Tab') return;
      const nodes = [...drawerEl.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)].filter(
        (el) => el.offsetParent !== null,
      );
      if (nodes.length === 0) return;
      const first = nodes[0]!;
      const last = nodes[nodes.length - 1]!;
      if (e.shiftKey) {
        if (document.activeElement === first || !drawerEl.contains(document.activeElement)) {
          e.preventDefault();
          last.focus();
        }
      } else if (document.activeElement === last || !drawerEl.contains(document.activeElement)) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [openDrawer, onOpenDrawerChange]);

  const toggleSide = (side: GloveSide) => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    if (openDrawer === side) {
      onOpenDrawerChange(null);
      return;
    }
    triggerCatch(side, false);
    setScrollIdleFaded(false);
    onOpenDrawerChange(side);
  };

  const handleTouchStart = (e: ReactTouchEvent<HTMLDivElement>) => {
    const t = e.touches[0];
    if (!t) return;
    swipeStartRef.current = { x: t.clientX, y: t.clientY };
  };

  const handleTouchEnd = (side: GloveSide, e: ReactTouchEvent<HTMLDivElement>) => {
    const start = swipeStartRef.current;
    swipeStartRef.current = null;
    const t = e.changedTouches[0];
    if (!start || !t) return;
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) < 56 || Math.abs(dx) < Math.abs(dy) * 1.25) return;
    if (side === 'left' && dx < -56) onOpenDrawerChange(null);
    if (side === 'right' && dx > 56) onOpenDrawerChange(null);
  };

  const leftOpen = openDrawer === 'left';
  const rightOpen = openDrawer === 'right';

  const leftAriaLabel = predictionOpenUnpicked
    ? 'Play: Predictions and Rankings — open over waiting for your pick'
    : 'Play: Predictions and Rankings';
  const rightAriaLabel =
    unreadChatCount > 0
      ? `Talk: Fan Chat and Ask — ${unreadChatCount} unread ${unreadChatCount === 1 ? 'message' : 'messages'}`
      : 'Talk: Fan Chat and Ask';

  return (
    <div
      ref={layerRef}
      style={{ '--glove-top': `${gloveTopPct.toFixed(2)}%` } as CSSProperties}
      className="glove-layer"
      aria-live="off"
    >
      {/* Dimmed overlay backdrop */}
      {openDrawer && (
        <div
          aria-hidden="true"
          className="glove-backdrop"
          onClick={() => onOpenDrawerChange(null)}
        />
      )}

      {/* Left Edge Glove Handle ("Play") — vertically draggable in sync with Talk */}
      <button
        ref={leftBtnRef}
        type="button"
        aria-label={leftAriaLabel}
        aria-expanded={leftOpen}
        aria-controls="glove-drawer-play"
        title="Tap to open Play · Drag up or down to reposition"
        onPointerDown={(e) => handleGlovePointerDown('left', e)}
        onPointerMove={handleGlovePointerMove}
        onPointerUp={endGloveDrag}
        onPointerCancel={endGloveDrag}
        onKeyDown={handleGloveKeyDown}
        onClick={() => toggleSide('left')}
        className={[
          'glove-handle',
          'glove-handle-left',
          scrollIdleFaded && !leftOpen && !isDraggingGlove ? 'is-scrolling' : '',
          predictionOpenUnpicked && !leftOpen ? 'is-pulsing' : '',
          isDraggingGlove ? 'is-dragging' : '',
          leftOpen ? 'is-open' : '',
          rightOpen ? 'is-hidden-behind' : '',
        ]
          .filter(Boolean)
          .join(' ')}
      >
        <span key={`l-${catchPulseKey}`} className="glove-press-wrap">
          <WicketGloveSvg side="left" catching={catchingSide === 'left' || catchingSide === 'both'} />
        </span>
        <span className="glove-label">Play</span>
        {predictionOpenUnpicked && !leftOpen && (
          <span className="glove-pulse-dot" aria-hidden="true" />
        )}
      </button>

      {/* Right Edge Glove Handle ("Talk") — vertically draggable in sync with Play */}
      <button
        ref={rightBtnRef}
        type="button"
        aria-label={rightAriaLabel}
        aria-expanded={rightOpen}
        aria-controls="glove-drawer-talk"
        title="Tap to open Talk · Drag up or down to reposition"
        onPointerDown={(e) => handleGlovePointerDown('right', e)}
        onPointerMove={handleGlovePointerMove}
        onPointerUp={endGloveDrag}
        onPointerCancel={endGloveDrag}
        onKeyDown={handleGloveKeyDown}
        onClick={() => toggleSide('right')}
        className={[
          'glove-handle',
          'glove-handle-right',
          scrollIdleFaded && !rightOpen && !isDraggingGlove ? 'is-scrolling' : '',
          isDraggingGlove ? 'is-dragging' : '',
          rightOpen ? 'is-open' : '',
          leftOpen ? 'is-hidden-behind' : '',
        ]
          .filter(Boolean)
          .join(' ')}
      >
        <span key={`r-${catchPulseKey}`} className="glove-press-wrap">
          <WicketGloveSvg side="right" catching={catchingSide === 'right' || catchingSide === 'both'} />
        </span>
        <span className="glove-label">Talk</span>
        {unreadChatCount > 0 && !rightOpen && (
          <span className="glove-badge tabular-nums" aria-hidden="true">
            {unreadChatCount > 99 ? '99+' : unreadChatCount}
          </span>
        )}
      </button>

      {/* Left Overlay Drawer ("Play": Predict + Rankings) */}
      <div
        ref={leftDrawerRef}
        id="glove-drawer-play"
        role="dialog"
        aria-modal="true"
        aria-labelledby="glove-drawer-play-title"
        aria-hidden={!leftOpen}
        inert={!leftOpen}
        onTouchStart={handleTouchStart}
        onTouchEnd={(e) => handleTouchEnd('left', e)}
        className={`glove-drawer glove-drawer-left ${leftOpen ? 'is-open' : ''}`}
      >
        <div className="glove-drawer-header">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--connected)]">
              Play
            </p>
            <h2 id="glove-drawer-play-title" className="font-display text-base font-bold leading-tight">
              Predict &amp; Rankings
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onOpenDrawerChange(null)}
            aria-label="Close Play drawer"
            className="control-btn h-10 w-10 flex items-center justify-center shrink-0"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className="glove-drawer-body custom-scroll space-y-4">
          {playContent}
        </div>
      </div>

      {/* Right Overlay Drawer ("Talk": Fan Chat + Ask Match) */}
      <div
        ref={rightDrawerRef}
        id="glove-drawer-talk"
        role="dialog"
        aria-modal="true"
        aria-labelledby="glove-drawer-talk-title"
        aria-hidden={!rightOpen}
        inert={!rightOpen}
        onTouchStart={handleTouchStart}
        onTouchEnd={(e) => handleTouchEnd('right', e)}
        className={`glove-drawer glove-drawer-right ${rightOpen ? 'is-open' : ''}`}
      >
        <div className="glove-drawer-header">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--accent)]">
              Talk
            </p>
            <h2 id="glove-drawer-talk-title" className="font-display text-base font-bold leading-tight">
              Chat &amp; Ask Match
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onOpenDrawerChange(null)}
            aria-label="Close Talk drawer"
            className="control-btn h-10 w-10 flex items-center justify-center shrink-0"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className="glove-drawer-body custom-scroll space-y-3">
          {talkContent}
        </div>
      </div>
    </div>
  );
}
