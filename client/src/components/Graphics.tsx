/**
 * Original local SVG brand mark, fictional club crests, and broadcast cricket ball illustration.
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
      <rect width="64" height="64" rx="16" fill="#0B1633" stroke="rgba(245,248,255,0.16)" strokeWidth="2" />
      <path d="M18 14H27V50H18V14Z" fill="#F5F8FF" />
      <path d="M46 14L30 33L47 50H35L23 34L35 14H46Z" fill="#C6FF57" />
      <line x1="15" y1="53" x2="49" y2="53" stroke="#FF627B" strokeWidth="2.5" strokeLinecap="round" />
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
          <stop offset="100%" stopColor="#091326" stopOpacity="0.95" />
        </linearGradient>
      </defs>
      <path
        d="M20 3L35 9.5V21C35 29.8 28.4 35.2 20 37.5C11.6 35.2 5 29.8 5 21V9.5L20 3Z"
        fill={`url(#crest-${shortName})`}
        stroke="rgba(245,248,255,0.28)"
        strokeWidth="1.4"
      />
      <text
        x="20"
        y="24"
        textAnchor="middle"
        fill="#F5F8FF"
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

/**
 * Dimensional pink-red leather cricket ball with curved double stitching, rim glow,
 * subtle dimple texture, cast shadow, and sweeping stadium arcs.
 */
export function CricketBallArt({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 220 200"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <radialGradient id="kb-ball-body" cx="34%" cy="28%" r="72%">
          <stop offset="0%" stopColor="#FF9EB0" />
          <stop offset="28%" stopColor="#E13B63" />
          <stop offset="68%" stopColor="#8F1435" />
          <stop offset="100%" stopColor="#3B0617" />
        </radialGradient>
        <radialGradient id="kb-ball-rim" cx="78%" cy="76%" r="55%">
          <stop offset="0%" stopColor="#C6FF57" stopOpacity="0.28" />
          <stop offset="55%" stopColor="#59A8FF" stopOpacity="0.16" />
          <stop offset="100%" stopColor="transparent" />
        </radialGradient>
        <radialGradient id="kb-shadow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#02050E" stopOpacity="0.72" />
          <stop offset="100%" stopColor="#02050E" stopOpacity="0" />
        </radialGradient>
        <clipPath id="kb-ball-clip">
          <circle cx="118" cy="96" r="64" />
        </clipPath>
      </defs>

      {/* Thin sweeping stadium arcs */}
      <path
        d="M16 146C42 62 126 14 206 34"
        stroke="rgba(245,248,255,0.22)"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
      <path
        d="M28 164C64 90 144 52 214 64"
        stroke="rgba(198,255,87,0.24)"
        strokeWidth="1.1"
        strokeLinecap="round"
      />

      {/* Deep cast shadow */}
      <ellipse cx="122" cy="172" rx="64" ry="14" fill="url(#kb-shadow)" />

      {/* Leather sphere */}
      <circle cx="118" cy="96" r="64" fill="url(#kb-ball-body)" />
      <circle cx="118" cy="96" r="64" fill="url(#kb-ball-rim)" />

      {/* Subtle dimple texture clipped inside sphere */}
      <g clipPath="url(#kb-ball-clip)" opacity="0.18" fill="#FFF1F4">
        <circle cx="88" cy="68" r="1.4" />
        <circle cx="102" cy="58" r="1.2" />
        <circle cx="78" cy="86" r="1.1" />
        <circle cx="144" cy="126" r="1.3" />
        <circle cx="154" cy="108" r="1.1" />
        <circle cx="132" cy="138" r="1.2" />
        <circle cx="96" cy="128" r="1.0" />
        <circle cx="148" cy="74" r="1.2" />
      </g>

      {/* Specular glossy highlight */}
      <ellipse
        cx="94"
        cy="66"
        rx="20"
        ry="11"
        transform="rotate(-28 94 66)"
        fill="rgba(255,255,255,0.28)"
      />

      {/* Curved double-stitched white seam */}
      <g clipPath="url(#kb-ball-clip)">
        <path
          d="M72 36C106 72 132 110 156 164"
          stroke="rgba(42,6,18,0.55)"
          strokeWidth="12"
          strokeLinecap="round"
        />
        <path
          d="M68 38C102 74 128 112 152 166"
          stroke="#F8FAFC"
          strokeWidth="2.4"
          strokeDasharray="6 5"
          strokeLinecap="round"
        />
        <path
          d="M76 34C110 70 136 108 160 162"
          stroke="#F8FAFC"
          strokeWidth="2.4"
          strokeDasharray="6 5"
          strokeLinecap="round"
        />
      </g>

      {/* Bright outer rim line */}
      <circle
        cx="118"
        cy="96"
        r="63.5"
        stroke="rgba(255,228,236,0.34)"
        strokeWidth="1"
      />
    </svg>
  );
}
