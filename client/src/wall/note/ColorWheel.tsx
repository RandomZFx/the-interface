/**
 * The note's colour wheel (2026-12): any ink, picked with a finger.
 *
 * A disk of every hue (around) and how vivid it is (white at the centre, full
 * colour at the edge), and a brightness strip under it. Dragging on either
 * changes the pen as the finger moves; lifting the finger keeps the colour in
 * the recent row. Both are HTML elements (touch surfaces are never SVG roots,
 * repo AGENTS.md), and every pointer field is read into locals at event time.
 */
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import type { NoteHexInk } from './ink.ts';

export type Hsv = { h: number; s: number; v: number };

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export function hsvToHex({ h, s, v }: Hsv): NoteHexInk {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  const to = (x: number) => Math.round(clamp(x, 0, 1) * 255).toString(16).padStart(2, '0');
  return `#${to(f(5))}${to(f(3))}${to(f(1))}`;
}

export function hexToHsv(hex: string): Hsv {
  const n = Number.parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  if (d) h = max === r ? 60 * (((g - b) / d) % 6) : max === g ? 60 * ((b - r) / d + 2) : 60 * ((r - g) / d + 4);
  return { h: (h + 360) % 360, s: max ? d / max : 0, v: max };
}

/** The wheel's place for a finger at (x, y) inside a disk of this size: hue by angle from the top, clockwise; vividness by distance. */
export function wheelAt(x: number, y: number, size: number): Pick<Hsv, 'h' | 's'> {
  const r = size / 2;
  const dx = x - r, dy = y - r;
  const h = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
  return { h, s: clamp(Math.hypot(dx, dy) / r, 0, 1) };
}

const RECENT_KEY = 'wall-note-recent-inks';
const RECENT_MAX = 5;

export function readRecent(): NoteHexInk[] {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(raw) ? raw.filter((c): c is NoteHexInk => typeof c === 'string' && /^#[0-9a-f]{6}$/.test(c)).slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}

export function rememberRecent(list: readonly NoteHexInk[], ink: NoteHexInk): NoteHexInk[] {
  const next = [ink, ...list.filter((c) => c !== ink)].slice(0, RECENT_MAX);
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* a wall without storage still draws */ }
  return next;
}

const HUES = 'conic-gradient(from 0deg, rgb(255 0 0), rgb(255 255 0), rgb(0 255 0), rgb(0 255 255), rgb(0 0 255), rgb(255 0 255), rgb(255 0 0))';

export function ColorWheel({ value, onPick, onDone }: {
  /** The custom ink in hand, if the pen is one. */
  value: NoteHexInk | null;
  /** The pen changes as the finger moves. */
  onPick: (ink: NoteHexInk) => void;
  /** The finger lifted: the colour is kept in the recent row. */
  onDone: (ink: NoteHexInk) => void;
}) {
  const [hsv, setHsv] = useState<Hsv>(() => (value ? hexToHsv(value) : { h: 210, s: 0.85, v: 0.85 }));
  const held = useRef<'wheel' | 'bright' | null>(null);
  // A recent colour chosen outside the wheel moves the marker to it.
  useEffect(() => { if (value && hsvToHex(hsv) !== value) setHsv(hexToHsv(value)); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps

  const pick = (next: Hsv) => { setHsv(next); onPick(hsvToHex(next)); };

  const onWheel = (event: ReactPointerEvent<HTMLDivElement>, start = false) => {
    if (!start && held.current !== 'wheel') return;
    const box = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - box.left) / box.width) * 240;
    const y = ((event.clientY - box.top) / box.height) * 240;
    const id = event.pointerId;
    if (start) { held.current = 'wheel'; try { event.currentTarget.setPointerCapture(id); } catch { /* touch is captured by the browser */ } }
    const { h, s } = wheelAt(x, y, 240);
    pick({ h, s, v: hsv.v < 0.15 ? 0.85 : hsv.v });
  };
  const onBright = (event: ReactPointerEvent<HTMLDivElement>, start = false) => {
    if (!start && held.current !== 'bright') return;
    const box = event.currentTarget.getBoundingClientRect();
    const v = clamp((event.clientX - box.left) / box.width, 0, 1);
    const id = event.pointerId;
    if (start) { held.current = 'bright'; try { event.currentTarget.setPointerCapture(id); } catch { /* touch is captured by the browser */ } }
    pick({ ...hsv, v });
  };
  const lift = () => {
    if (held.current === null) return;
    held.current = null;
    onDone(hsvToHex(hsv));
  };

  const rad = (hsv.h * Math.PI) / 180;
  const marker = { left: `${50 + Math.sin(rad) * hsv.s * 50}%`, top: `${50 - Math.cos(rad) * hsv.s * 50}%` };
  const full = hsvToHex({ h: hsv.h, s: hsv.s, v: 1 });
  return (
    <div className="wall-note-wheel-wrap">
      <div
        className="wall-note-wheel"
        data-note-wheel=""
        role="slider"
        aria-label="Colour wheel: drag to choose a colour"
        aria-valuetext={hsvToHex(hsv)}
        style={{ '--wheel-hues': HUES, '--wheel-dim': String(1 - hsv.v) } as CSSProperties}
        onPointerDown={(e) => onWheel(e, true)}
        onPointerMove={(e) => onWheel(e)}
        onPointerUp={lift}
        onPointerCancel={lift}
      >
        <span className="wall-note-wheel-mark" style={{ ...marker, background: hsvToHex(hsv) }} aria-hidden="true" />
      </div>
      <div
        className="wall-note-bright"
        data-note-bright=""
        role="slider"
        aria-label="Brightness"
        aria-valuenow={Math.round(hsv.v * 100)}
        aria-valuemin={0}
        aria-valuemax={100}
        style={{ '--bright-full': full } as CSSProperties}
        onPointerDown={(e) => onBright(e, true)}
        onPointerMove={(e) => onBright(e)}
        onPointerUp={lift}
        onPointerCancel={lift}
      >
        <span className="wall-note-bright-mark" style={{ left: `${hsv.v * 100}%` }} aria-hidden="true" />
      </div>
    </div>
  );
}
