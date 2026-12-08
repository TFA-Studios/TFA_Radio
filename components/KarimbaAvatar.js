'use client';

// Karimba's character (a boy): a little golden radio-DJ with headphones and an
// equalizer for hair. Original artwork for TFA SpotFlow.
//   mood 'idle'     smiling, blinks now and then
//   mood 'thinking' looks up, mouth "o", the equalizer bounces
//   mood 'oops'     small worried mouth (used for errors)
export default function KarimbaAvatar({ size = 40, mood = 'idle', bg = null, title }) {
  const thinking = mood === 'thinking';
  const oops = mood === 'oops';
  const eyeY = thinking ? 35 : 37;
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label={title || 'Karimba'} style={{ display: 'block', flex: 'none' }}>
      <style>{`
        @keyframes kb-blink { 0%, 92%, 100% { transform: scaleY(1); } 95% { transform: scaleY(.1); } }
        @keyframes kb-bar { 0%, 100% { transform: scaleY(.55); } 50% { transform: scaleY(1.25); } }
        .kb-eye { transform-box: fill-box; transform-origin: center; animation: kb-blink 5s infinite; }
        .kb-bar { transform-box: fill-box; transform-origin: bottom; }
        .kb-think .kb-bar { animation: kb-bar .7s ease-in-out infinite; }
        .kb-think .kb-bar:nth-child(2) { animation-delay: .15s; }
        .kb-think .kb-bar:nth-child(3) { animation-delay: .3s; }
        @media (prefers-reduced-motion: reduce) { .kb-eye, .kb-think .kb-bar { animation: none !important; } }
      `}</style>
      {bg && <circle cx="32" cy="32" r="32" fill={bg} />}
      <g className={thinking ? 'kb-think' : ''}>
        {/* equalizer "hair" */}
        <rect className="kb-bar" x="22.5" y="6" width="5" height="10" rx="2.5" fill="#1D1D1D" />
        <rect className="kb-bar" x="29.5" y="3" width="5" height="13" rx="2.5" fill="#1D1D1D" />
        <rect className="kb-bar" x="36.5" y="7" width="5" height="9" rx="2.5" fill="#1D1D1D" />
      </g>
      {/* face */}
      <circle cx="32" cy="38" r="21" fill="#E6C858" />
      <circle cx="21.5" cy="43.5" r="3.6" fill="#F2A38C" opacity=".55" />
      <circle cx="42.5" cy="43.5" r="3.6" fill="#F2A38C" opacity=".55" />
      {/* headphones */}
      <path d="M11 38 a21 21 0 0 1 42 0" fill="none" stroke="#1D1D1D" strokeWidth="4" strokeLinecap="round" />
      <rect x="6.5" y="33" width="8" height="14" rx="4" fill="#1D1D1D" />
      <rect x="49.5" y="33" width="8" height="14" rx="4" fill="#1D1D1D" />
      <rect x="8.2" y="36" width="2.2" height="8" rx="1.1" fill="#E6C858" opacity=".7" />
      <rect x="53.6" y="36" width="2.2" height="8" rx="1.1" fill="#E6C858" opacity=".7" />
      {/* eyes */}
      <g>
        <ellipse className="kb-eye" cx="25" cy={eyeY} rx="2.8" ry="3.3" fill="#1D1D1D" />
        <ellipse className="kb-eye" cx="39" cy={eyeY} rx="2.8" ry="3.3" fill="#1D1D1D" />
        <circle cx="26" cy={eyeY - 1.2} r="1" fill="#fff" />
        <circle cx="40" cy={eyeY - 1.2} r="1" fill="#fff" />
      </g>
      {/* mouth */}
      {thinking
        ? <ellipse cx="32" cy="47.5" rx="2.6" ry="2.9" fill="#1D1D1D" />
        : oops
          ? <path d="M26.5 49 q5.5 -4 11 0" fill="none" stroke="#1D1D1D" strokeWidth="2.4" strokeLinecap="round" />
          : <path d="M26 46 q6 6.5 12 0" fill="none" stroke="#1D1D1D" strokeWidth="2.4" strokeLinecap="round" />}
    </svg>
  );
}
