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
 * Animated 3D leather cricket ball using CSS 3D perspective, orbital rings,
 * fixed studio specular highlight, breathing shadow, and seamless rolling white seam.
 * Spins faster momentarily on FOUR, SIX, or WICKET events!
 */
export function CricketBallArt({
  className = '',
  spinFast = false,
}: {
  className?: string;
  spinFast?: boolean;
}) {
  return (
    <div
      className={`ball-3d-stage ${spinFast ? 'ball-3d-fast' : ''} ${className}`}
      aria-hidden="true"
    >
      <div className="ball-3d-orbit-2" />
      <div className="ball-3d-orbit" />
      <div className="ball-3d-float">
        <div className="ball-3d-sphere">
          <div className="ball-3d-seam-track">
            <SeamSegment idSuffix="a" />
            <SeamSegment idSuffix="b" />
            <SeamSegment idSuffix="c" />
          </div>
          <div className="ball-3d-specular" />
        </div>
      </div>
      <div className="ball-3d-shadow" />
    </div>
  );
}
