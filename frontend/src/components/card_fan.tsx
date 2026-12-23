/** Five plain cards in a fan, the front one with a rising value: the link preview's drawing, for
 *  a dark background. */
export function CardFan({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="24 150 520 372" className={className} fill="none">
      <defs>
        <linearGradient id="fan_card" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#2d3136" />
          <stop offset="1" stopColor="#1b1e21" />
        </linearGradient>
        <linearGradient id="fan_value" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#d9a857" stopOpacity="0.38" />
          <stop offset="1" stopColor="#d9a857" stopOpacity="0" />
        </linearGradient>
        <filter id="fan_shadow" x="-30%" y="-30%" width="160%" height="160%">
          <feDropShadow dx="0" dy="10" stdDeviation="14" floodColor="#000" floodOpacity="0.5" />
        </filter>
      </defs>
      <g transform="translate(74 88) scale(0.78)">
        {[-22, -11, 0, 11, 22].map((turn) => {
          const front = turn === 22;
          return (
            <g key={turn} transform={`rotate(${turn} 270 640)`} filter="url(#fan_shadow)">
              <g transform="translate(152 128)">
                <rect
                  width="236"
                  height="330"
                  rx="15"
                  fill="url(#fan_card)"
                  stroke={front ? "#d9a857" : "#5d5138"}
                  strokeWidth={front ? 3 : 2}
                />
                <rect
                  x="13"
                  y="13"
                  width="210"
                  height="304"
                  rx="7"
                  stroke="#d9a857"
                  strokeOpacity={front ? 0.45 : 0.22}
                  strokeWidth="1.5"
                />
                {front && (
                  <>
                    <path d="M30 248L62 226L90 236L122 188L150 198L206 118V286H30Z" fill="url(#fan_value)" />
                    <g strokeWidth="6" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M30 248L62 226L90 236L122 188L150 198L206 118" stroke="#d9a857" />
                      <path d="M30 50H128M30 70H92" stroke="#ebe8e1" strokeOpacity="0.55" />
                    </g>
                    <circle cx="206" cy="118" r="9" fill="#ebe8e1" />
                  </>
                )}
              </g>
            </g>
          );
        })}
      </g>
    </svg>
  );
}
