import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';

/**
 * Original local SVG brand mark, fictional club crests, and 3D spinning leather cricket ball.
 * Decorative art is marked aria-hidden so screen readers focus on real HTML score text.
 */

export function BrandMark({ size = 30 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <defs>
        <linearGradient id="kb-mark-bg" x1="0" y1="0" x2="64" y2="64">
          <stop offset="0%" stopColor="#8F1648" />
          <stop offset="100%" stopColor="#4A0925" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill="url(#kb-mark-bg)" />
      <path d="M18 14H27V50H18V14Z" fill="#FFFFFF" />
      <path d="M46 14L30 33L47 50H35L23 34L35 14H46Z" fill="#FFD166" />
      <line x1="15" y1="53" x2="49" y2="53" stroke="#F26B2B" strokeWidth="2.8" strokeLinecap="round" />
    </svg>
  );
}

export function ClubCrest({
  shortName,
  color,
  size = 32,
}: {
  shortName: string;
  color: string;
  size?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      aria-hidden="true"
      className="shrink-0"
    >
      <defs>
        <linearGradient id={`crest-${shortName}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="1" />
          <stop offset="100%" stopColor="#1D1624" stopOpacity="0.95" />
        </linearGradient>
      </defs>
      <path
        d="M20 3L35 9.5V21C35 29.8 28.4 35.2 20 37.5C11.6 35.2 5 29.8 5 21V9.5L20 3Z"
        fill={`url(#crest-${shortName})`}
        stroke="rgba(255,255,255,0.42)"
        strokeWidth="1.4"
      />
      <text
        x="20"
        y="24"
        textAnchor="middle"
        fill="#FFFFFF"
        fontSize="10"
        fontWeight="700"
        fontFamily="Space Grotesk, Inter, sans-serif"
        letterSpacing="0.04em"
      >
        {shortName.slice(0, 3)}
      </text>
    </svg>
  );
}

function SeamSegment({ idSuffix }: { idSuffix: string }) {
  return (
    <svg
      viewBox="0 0 120 120"
      preserveAspectRatio="none"
      className="ball-3d-seam-strip"
      aria-hidden="true"
    >
      {/* Leather grain dimples that roll across the sphere */}
      <g fill="rgba(255,220,228,0.18)">
        <circle cx="18" cy="30" r="1.6" />
        <circle cx="42" cy="48" r="1.3" />
        <circle cx="88" cy="36" r="1.5" />
        <circle cx="104" cy="72" r="1.4" />
        <circle cx="24" cy="86" r="1.6" />
        <circle cx="72" cy="92" r="1.2" />
      </g>
      {/* Recessed seam groove + double stitched white thread */}
      <path
        id={`seam-groove-${idSuffix}`}
        d="M60 -4 C46 28, 74 92, 60 124"
        stroke="rgba(40,4,14,0.58)"
        strokeWidth="14"
        fill="none"
      />
      <path
        d="M55 -4 C41 28, 69 92, 55 124"
        stroke="#FFFDF9"
        strokeWidth="2.4"
        strokeDasharray="6 4.5"
        strokeLinecap="round"
        fill="none"
      />
      <path
        d="M65 -4 C51 28, 79 92, 65 124"
        stroke="#FFFDF9"
        strokeWidth="2.4"
        strokeDasharray="6 4.5"
        strokeLinecap="round"
        fill="none"
      />
    </svg>
  );
}

/**
 * Interactive 3D leather cricket ball using CSS 3D perspective, orbital rings,
 * fixed studio specular highlight, breathing shadow, and seamless rolling white seam.
 * Responds to hover tilt, click/touch dragging with seam rolling, flick momentum,
 * and damped spring-back to its resting perch. Spins faster momentarily on 4/6/W.
 */
export function CricketBallArt({
  className = '',
  spinFast = false,
}: {
  className?: string;
  spinFast?: boolean;
}) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const floatRef = useRef<HTMLDivElement | null>(null);
  const sphereRef = useRef<HTMLDivElement | null>(null);
  const seamRef = useRef<HTMLDivElement | null>(null);
  const specularRef = useRef<HTMLDivElement | null>(null);
  const shadowRef = useRef<HTMLDivElement | null>(null);
  const spinFastRef = useRef(spinFast);
  spinFastRef.current = spinFast;

  const physicsRef = useRef({
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    seamOffset: 0, // percentage in (-33.3333, 0]
    seamVel: -6.17, // idle %/s (~5.4s per cycle)
    tiltZ: -16,
    scale: 1,
    dragging: false,
    pointerId: -1,
    anchorX: 0,
    anchorY: 0,
    lastPx: 0,
    lastPy: 0,
    lastT: 0,
    hovering: false,
    hx: 0,
    hy: 0,
    phase: 0,
    specX: 0,
    specY: 0,
  });

  useEffect(() => {
    if (spinFast) {
      // Give a lively spin boost on boundaries and wickets
      physicsRef.current.seamVel = Math.min(physicsRef.current.seamVel, -34);
    }
  }, [spinFast]);

  useEffect(() => {
    const floatEl = floatRef.current;
    const sphereEl = sphereRef.current;
    const seamEl = seamRef.current;
    const specularEl = specularRef.current;
    const shadowEl = shadowRef.current;
    if (!floatEl || !sphereEl || !seamEl || !specularEl || !shadowEl) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // Disable CSS keyframe animations on JS-controlled layers to prevent fighting
    floatEl.style.animation = 'none';
    seamEl.style.animation = 'none';
    shadowEl.style.animation = 'none';

    const wrapSeam = (val: number) => {
      let next = val % 33.3333;
      if (next > 0) next -= 33.3333;
      return next;
    };

    let rafId = 0;
    let prev = performance.now();

    const frame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - prev) / 1000));
      prev = now;
      const p = physicsRef.current;

      const baseSeamSpeed = spinFastRef.current ? -30.3 : -6.17;
      const targetX = p.dragging ? p.x : p.hovering ? p.hx * 11 : 0;
      const targetY = p.dragging ? p.y : p.hovering ? p.hy * 9 : 0;

      if (!p.dragging) {
        if (prefersReduced) {
          p.x += (targetX - p.x) * Math.min(1, dt * 12);
          p.y += (targetY - p.y) * Math.min(1, dt * 12);
          p.vx = 0;
          p.vy = 0;
        } else {
          // Damped spring back to perch (or gentle magnetic hover offset)
          const stiffness = p.hovering ? 110 : 140;
          const damping = p.hovering ? 16 : 13;
          const ax = (targetX - p.x) * stiffness - p.vx * damping;
          const ay = (targetY - p.y) * stiffness - p.vy * damping;
          p.vx += ax * dt;
          p.vy += ay * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
        }

        // Decay flicked spin velocity smoothly back to ambient roll
        const spinBlend = prefersReduced ? 0 : Math.min(1, dt * 2.2);
        p.seamVel += (baseSeamSpeed - p.seamVel) * spinBlend;
        if (!prefersReduced) {
          p.seamOffset = wrapSeam(p.seamOffset + p.seamVel * dt);
        }
      }

      if (!prefersReduced) {
        p.phase += dt * ((Math.PI * 2) / 4.2);
      }

      const idleBob = p.dragging || prefersReduced ? 0 : Math.sin(p.phase) * -3.5;
      const idleRot = p.dragging || prefersReduced ? 0 : Math.sin(p.phase) * 2;

      const desiredTilt = -16 + Math.max(-28, Math.min(28, p.x * 0.22 + p.vx * 0.025));
      const desiredScale = p.dragging ? 1.09 : p.hovering ? 1.05 : 1;
      const desiredSpecX = p.dragging ? p.x * 0.08 : p.hovering ? p.hx * 12 : 0;
      const desiredSpecY = p.dragging ? p.y * 0.08 : p.hovering ? p.hy * 10 : 0;

      const lerp = Math.min(1, dt * 14);
      p.tiltZ += (desiredTilt - p.tiltZ) * lerp;
      p.scale += (desiredScale - p.scale) * lerp;
      p.specX += (desiredSpecX - p.specX) * lerp;
      p.specY += (desiredSpecY - p.specY) * lerp;

      floatEl.style.transform = `translate3d(${p.x.toFixed(2)}px, ${(p.y + idleBob).toFixed(2)}px, 0) rotateZ(${idleRot.toFixed(2)}deg)`;
      sphereEl.style.transform = `scale(${p.scale.toFixed(3)}) rotate(${p.tiltZ.toFixed(2)}deg)`;
      seamEl.style.transform = `translate3d(${p.seamOffset.toFixed(3)}%, 0, 0)`;
      specularEl.style.transform = `translate3d(${p.specX.toFixed(2)}px, ${p.specY.toFixed(2)}px, 0)`;

      const liftRatio = Math.max(-1, Math.min(1, (p.y + idleBob) / 52));
      const shadowScale = Math.max(0.55, Math.min(1.18, 0.96 + liftRatio * 0.22));
      const shadowOpacity = Math.max(0.24, Math.min(0.8, 0.62 + liftRatio * 0.2));
      shadowEl.style.transform = `translate3d(${(p.x * 0.85).toFixed(2)}px, 0, 0) scale(${shadowScale.toFixed(3)})`;
      shadowEl.style.opacity = shadowOpacity.toFixed(3);

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const rubberClamp = (v: number, limit: number) => {
    const abs = Math.abs(v);
    if (abs <= limit) return v;
    const sign = Math.sign(v);
    return sign * (limit + (abs - limit) * 0.22);
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const stage = stageRef.current;
    if (!stage) return;
    stage.setPointerCapture(e.pointerId);
    stage.classList.add('ball-3d-dragging');
    const p = physicsRef.current;
    p.dragging = true;
    p.pointerId = e.pointerId;
    p.anchorX = e.clientX - p.x;
    p.anchorY = e.clientY - p.y;
    p.lastPx = e.clientX;
    p.lastPy = e.clientY;
    p.lastT = performance.now();
    p.vx = 0;
    p.vy = 0;
    e.preventDefault();
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const stage = stageRef.current;
    if (!stage) return;
    const p = physicsRef.current;

    if (p.dragging && e.pointerId === p.pointerId) {
      const now = performance.now();
      const dt = Math.max(0.008, (now - p.lastT) / 1000);
      const dx = e.clientX - p.lastPx;
      const dy = e.clientY - p.lastPy;

      p.x = rubberClamp(e.clientX - p.anchorX, 130);
      p.y = rubberClamp(e.clientY - p.anchorY, 48);
      p.vx = Math.max(-720, Math.min(720, dx / dt));
      p.vy = Math.max(-540, Math.min(540, dy / dt));

      // Roll the white seam directly with horizontal drag distance
      const seamStep = dx * 0.28;
      let nextSeam = (p.seamOffset + seamStep) % 33.3333;
      if (nextSeam > 0) nextSeam -= 33.3333;
      p.seamOffset = nextSeam;
      p.seamVel = Math.max(-160, Math.min(160, seamStep / dt));

      p.lastPx = e.clientX;
      p.lastPy = e.clientY;
      p.lastT = now;
      return;
    }

    if (e.pointerType === 'mouse') {
      const rect = stage.getBoundingClientRect();
      const nx = Math.max(-1, Math.min(1, ((e.clientX - rect.left) / rect.width) * 2 - 1));
      const ny = Math.max(-1, Math.min(1, ((e.clientY - rect.top) / rect.height) * 2 - 1));
      p.hovering = true;
      p.hx = nx;
      p.hy = ny;
    }
  };

  const releaseDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    const stage = stageRef.current;
    const p = physicsRef.current;
    if (p.dragging && e.pointerId === p.pointerId) {
      p.dragging = false;
      p.pointerId = -1;
      stage?.classList.remove('ball-3d-dragging');
      if (stage?.hasPointerCapture(e.pointerId)) {
        stage.releasePointerCapture(e.pointerId);
      }
    }
  };

  const handlePointerLeave = () => {
    const p = physicsRef.current;
    p.hovering = false;
    p.hx = 0;
    p.hy = 0;
  };

  return (
    <div
      ref={stageRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={releaseDrag}
      onPointerCancel={releaseDrag}
      onPointerLeave={handlePointerLeave}
      className={`ball-3d-stage ${spinFast ? 'ball-3d-fast' : ''} ${className}`}
      aria-hidden="true"
    >
      <div className="ball-3d-orbit-2" />
      <div className="ball-3d-orbit" />
      <div ref={floatRef} className="ball-3d-float">
        <div ref={sphereRef} className="ball-3d-sphere">
          <div ref={seamRef} className="ball-3d-seam-track">
            <SeamSegment idSuffix="a" />
            <SeamSegment idSuffix="b" />
            <SeamSegment idSuffix="c" />
          </div>
          <div ref={specularRef} className="ball-3d-specular" />
        </div>
      </div>
      <div ref={shadowRef} className="ball-3d-shadow" />
    </div>
  );
}
