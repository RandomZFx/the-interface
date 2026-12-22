import { useId } from 'react';
import './bear.css';

export type AvatarState = 'idle' | 'listening' | 'thinking' | 'speaking' | 'happy' | 'excited' | 'confused' | 'sleeping';

/**
 * Gonzi: the pink teddy bear in pink camo, as the Gonzi app draws him
 * (gonzi: web/src/Avatar.tsx), so he is the same bear on the wall. His colours
 * are the --g-* tokens in design/tokens.css; bear.css moves him.
 */
type Eyes = 'open' | 'up' | 'happy' | 'hearts' | 'closed' | 'wide';
type Mouth = 'smile' | 'grin' | 'talk' | 'wavy' | 'o' | 'soft';

const LOOK: Record<AvatarState, { eyes: Eyes; mouth: Mouth }> = {
  idle: { eyes: 'open', mouth: 'smile' },
  listening: { eyes: 'wide', mouth: 'soft' },
  thinking: { eyes: 'up', mouth: 'soft' },
  speaking: { eyes: 'open', mouth: 'talk' },
  happy: { eyes: 'happy', mouth: 'grin' },
  excited: { eyes: 'hearts', mouth: 'grin' },
  confused: { eyes: 'open', mouth: 'wavy' },
  sleeping: { eyes: 'closed', mouth: 'o' },
};

const HEART = 'M0 -3.2 C0 -6.4 -5 -6.4 -5 -2.6 C-5 0.6 -1.6 2.8 0 4.4 C1.6 2.8 5 0.6 5 -2.6 C5 -6.4 0 -6.4 0 -3.2 Z';

function Eye({ x, kind }: { x: number; kind: Eyes }) {
  switch (kind) {
    case 'happy':
      return <path d={`M${x - 11} 116 Q${x} 102 ${x + 11} 116`} className="g-line" strokeWidth="5" />;
    case 'closed':
      return <path d={`M${x - 11} 113 Q${x} 121 ${x + 11} 113`} className="g-line" strokeWidth="4.5" />;
    case 'hearts':
      return <path d={HEART} transform={`translate(${x} 112) scale(2.6)`} fill="var(--g-rose)" className="g-heart-eye" />;
    default: {
      const big = kind === 'wide' ? 1.12 : 1;
      return (
        <g transform={`translate(${x} 112) scale(${big})`}>
          <g className="g-eye">
            <ellipse rx="11" ry="13" fill="var(--g-eye)" />
            <g transform={kind === 'up' ? 'translate(-3 -6)' : undefined}>
              <ellipse rx="7" ry="8.5" fill="var(--g-eye-deep)" />
              <path d={HEART} transform="translate(3 -4) scale(0.85)" fill="var(--g-shine)" />
              <circle cx="-4" cy="4" r="1.8" fill="var(--g-shine)" opacity="0.8" />
            </g>
          </g>
        </g>
      );
    }
  }
}

function Mouth({ kind }: { kind: Mouth }) {
  switch (kind) {
    case 'grin':
      return (
        <g className="g-mouth">
          <path d="M84 147 Q100 174 116 147 Z" fill="var(--g-mouth)" />
          <path d="M91 160 Q100 170 109 160 Q100 155 91 160 Z" fill="var(--g-tongue)" />
        </g>
      );
    case 'talk':
      return (
        <g className="g-mouth g-talk">
          <ellipse cx="100" cy="153" rx="11" ry="9" fill="var(--g-mouth)" />
          <ellipse cx="100" cy="158" rx="7" ry="3.5" fill="var(--g-tongue)" />
        </g>
      );
    case 'wavy':
      return <path className="g-mouth g-line" d="M86 153 Q93 147 100 153 T114 152" strokeWidth="4" />;
    case 'o':
      return <ellipse className="g-mouth" cx="100" cy="153" rx="4.5" ry="5" fill="var(--g-mouth)" />;
    case 'soft':
      return <path className="g-mouth g-line" d="M90 150 Q100 157 110 150" strokeWidth="4" />;
    default:
      return (
        <g className="g-mouth">
          <path d="M86 148 Q100 166 114 148 Z" fill="var(--g-mouth)" />
          <path d="M93 157 Q100 163 107 157 Q100 154 93 157 Z" fill="var(--g-tongue)" />
        </g>
      );
  }
}

export function Bear({ state, size = 96 }: { state: AvatarState; size?: number }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const look = LOOK[state];
  const camo = `camo${id}`;
  const fur = `fur${id}`;
  const collar = size >= 110;
  return (
    <div className="gonzi" data-state={state} style={{ width: size, height: size }} role="img" aria-label={`Gonzi is ${state}`}>
      <svg viewBox={collar ? '-6 -6 212 226' : '-6 -6 212 212'} aria-hidden>
        <defs>
          <pattern id={camo} width="60" height="44" patternUnits="userSpaceOnUse" patternTransform="rotate(-8)">
            <rect width="60" height="44" fill="var(--g-camo-1)" />
            <path d="M4 6 q10 -8 20 0 q6 8 -4 12 q-12 4 -16 -4z M34 24 q12 -6 20 2 q4 10 -8 10 q-14 0 -12 -12z" fill="var(--g-camo-2)" />
            <path d="M22 26 q8 -4 12 2 q2 8 -6 8 q-8 0 -6 -10z M44 2 q8 -2 10 4 q0 6 -8 6 q-6 -2 -2 -10z" fill="var(--g-camo-3)" />
          </pattern>
          <radialGradient id={fur} cx="45%" cy="38%" r="70%">
            <stop offset="0" stopColor="var(--g-fur-light)" />
            <stop offset="0.65" stopColor="var(--g-fur)" />
            <stop offset="1" stopColor="var(--g-fur-deep)" />
          </radialGradient>
        </defs>

        <g className="g-bob">
          {collar && (
            <g className="g-collar">
              <path d="M38 214 Q40 178 70 172 L100 186 L130 172 Q160 178 162 214 Z" fill={`url(#${camo})`} />
              <path d="M70 172 L86 194 L100 186 L114 194 L130 172 L120 168 L100 182 L80 168 Z" fill="var(--g-camo-2)" />
              <rect x="48" y="196" width="44" height="11" rx="2" fill="var(--g-cream)" />
              <text x="70" y="204.5" textAnchor="middle" fontSize="7.5" fontWeight="800" fill="var(--g-rose)" fontFamily="system-ui, sans-serif">♥ GONZI ♥</text>
              <path d={HEART} transform="translate(134 200) scale(1.6)" fill="var(--g-rose-soft)" />
            </g>
          )}

          <g className="g-ear g-ear-left">
            <circle cx="46" cy="66" r="27" fill={`url(#${fur})`} />
            <circle cx="48" cy="68" r="15" fill="var(--g-cream)" />
          </g>
          <g className="g-ear g-ear-right">
            <circle cx="154" cy="66" r="27" fill={`url(#${fur})`} />
            <circle cx="152" cy="68" r="15" fill="var(--g-cream)" />
          </g>

          <g className="g-head">
            <ellipse cx="100" cy="116" rx="72" ry="64" fill={`url(#${fur})`} />
            <path d="M34 128 q4 10 10 14 M166 128 q-4 10 -10 14 M60 170 q6 4 12 5 M140 170 q-6 4 -12 5" className="g-fluff" />
            <ellipse cx="60" cy="138" rx="10" ry="6" fill="var(--g-blush)" />
            <ellipse cx="140" cy="138" rx="10" ry="6" fill="var(--g-blush)" />
            <ellipse cx="100" cy="146" rx="33" ry="25" fill="var(--g-cream)" />

            <g className="g-brows">
              <path className="g-brow g-brow-left g-line" d="M66 93 Q76 87 86 92" strokeWidth="3.5" />
              <path className="g-brow g-brow-right g-line" d="M114 92 Q124 87 134 93" strokeWidth="3.5" />
            </g>
            <g className="g-eyes">
              <Eye x={76} kind={look.eyes} />
              <Eye x={124} kind={look.eyes} />
            </g>
            <path d="M89 128 Q100 121 111 128 Q111 137 100 140 Q89 137 89 128 Z" fill="var(--g-nose)" />
            <ellipse cx="96" cy="127" rx="4" ry="2" fill="var(--g-shine)" opacity="0.45" />
            <Mouth kind={look.mouth} />
          </g>

          <g className="g-cap">
            <path d="M36 92 Q34 34 100 30 Q166 34 164 92 Q100 76 36 92 Z" fill={`url(#${camo})`} />
            <path d="M36 92 Q100 76 164 92 L164 98 Q100 82 36 98 Z" fill="var(--g-camo-3)" />
            <path d="M44 96 Q102 78 176 100 Q182 108 170 110 Q104 92 42 106 Q34 104 44 96 Z" fill="var(--g-camo-2)" />
            <path d={HEART} transform="translate(100 56) scale(2.4)" fill="var(--g-rose)" />
          </g>
        </g>

        {state === 'thinking' && (
          <g className="g-think">
            <circle cx="172" cy="40" r="5" /><circle cx="184" cy="22" r="7" /><circle cx="164" cy="8" r="9" />
          </g>
        )}
        {state === 'sleeping' && (
          <g className="g-zzz">
            <text x="160" y="46">z</text><text x="174" y="30">z</text><text x="188" y="14">z</text>
          </g>
        )}
        {state === 'confused' && <text className="g-question" x="168" y="46">?</text>}
        {state === 'excited' && (
          <g className="g-float-hearts">
            <path d={HEART} transform="translate(16 40) scale(2)" /><path d={HEART} transform="translate(186 70) scale(1.6)" /><path d={HEART} transform="translate(180 150) scale(1.3)" />
          </g>
        )}
        {state === 'listening' && <circle className="g-listen-ring" cx="100" cy="110" r="100" />}
      </svg>
    </div>
  );
}
