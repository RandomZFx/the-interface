/**
 * The family's note board, full screen (run ISA wall-kit F6,
 * ISC-52 to ISC-58, ISC-115, ISC-116; approved mockup beats-4-note): lane E's.
 *
 * The shell's `note` view, opened from the note on the home board
 * (NoteSlip.tsx). A finger writes on the sheet in one of five inks, each named
 * on its pen, at one of three widths, or rubs ink out with the eraser. Close,
 * Undo and Clear sit in the bar and the pens in their own panel, all outside
 * the sheet, so nothing drawn can cover a control (ISC-58).
 *
 * How it writes with no lag (ISC-53): the line under the finger is painted
 * straight onto the canvas from each pointer event, every coalesced point
 * included, with no React render in between (pad.ts); React hears of the line
 * once, when the finger lifts. The pad is an HTML element and the canvas under
 * it only shows (repo CLAUDE.md: touch surfaces are HTML). Everything a
 * handler needs from its event (the sheet's box, the places) is read at event
 * time into locals; no state updater reads an event or a ref (the Owlery ink
 * pad's trap).
 *
 * Each line is handed to the wall's note store the moment the finger lifts
 * (board.ts), which owes it to the house until the house has it; a line still
 * under a finger when the board closes (the idle return, Zone Mode) is
 * finished and handed over the same way (ISC-115). While a finger is down, for
 * HOLD_AFTER_LINE after the last line, while a clear can be undone and while a
 * change is owed, the board holds the wall (hold.ts, ISC-116). It tells the
 * wall's note-in-use (use.ts) as a finger lands and a line is finished: the
 * idle return reads that before it leaves the board, and its renewals touch the
 * hold, which would otherwise lapse four minutes into a long sitting.
 *
 * Its name mark is the kit's painted `mark/note` for the jewel ground, drawn
 * by KitPicture in its 64 px box; with no such picture the box stays empty,
 * never a glyph, and THE NOTE says what the page is.
 */
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type { WallPanel } from '../contract.ts';
import { useWallHold } from '../hold.ts';
import { KitPicture } from '../kit/KitPicture.tsx';
import type { KitLists } from '../kit/kit.ts';
import { wallNoteBoard, type NoteBoard } from './board.ts';
import {
  newNoteId,
  NOTE_ERASER,
  NOTE_INKS,
  NOTE_WIDTHS,
  paintLine,
  paintNote,
  isHexInk,
  type InkColour,
  type InkSize,
  type NoteHexInk,
  type NotePen,
  type NoteWidth,
} from './ink.ts';
import { NoteMark } from './marks.tsx';
import { ColorWheel, readRecent, rememberRecent } from './ColorWheel.tsx';
import { fitCanvas, inkContext, tokenColours } from './NoteSheet.tsx';
import { createNotePad, type NotePad } from './pad.ts';
import { clearWords, HOLD_AFTER_LINE, noteHolds, savingWords, undoLeftWords, undoWords } from './words.ts';
import { wallNoteUse, type NoteUse } from './use.ts';
import './wall-note.css';

export const READY: boolean = true;

/** Pinch-to-zoom: how far in the sheet goes, and the step the + and − buttons take. */
export const ZOOM_MIN = 1;
export const ZOOM_MAX = 4;
const ZOOM_STEP = 1.5;
/** A line this long is being written on purpose; another touch no longer turns it into a pinch. */
const STEADY_POINTS = 12;
/** The sheet's own size on the stage (ink.ts NOTE_SHEET), which the zoom pans within. */
const SHEET_W = 1296, SHEET_H = 792;

export type Zoom = { s: number; x: number; y: number };
export const NO_ZOOM: Zoom = { s: 1, x: 0, y: 0 };

/** Keep the zoomed sheet covering its frame: scale within bounds, and no edge pulled inside the frame. */
export function clampZoom({ s, x, y }: Zoom): Zoom {
  const scale = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, s));
  return {
    s: scale,
    x: Math.min(0, Math.max(SHEET_W * (1 - scale), x)),
    y: Math.min(0, Math.max(SHEET_H * (1 - scale), y)),
  };
}

/** Zoom to `scale` keeping the sheet point under (fx, fy) — frame coordinates — where it is. */
export function zoomAround(z: Zoom, scale: number, fx: number, fy: number): Zoom {
  const cx = (fx - z.x) / z.s, cy = (fy - z.y) / z.s;
  const next = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, scale));
  return clampZoom({ s: next, x: fx - cx * next, y: fy - cy * next });
}

export type WallNoteProps = {
  panel: WallPanel;
  /** Read /api/panel again now; resolves once the shell holds the answer. */
  reload: () => Promise<void>;
  /** Close: back to the home board. */
  onHome: () => void;
  /** The note store; the wall's own unless a test hands one in. */
  board?: NoteBoard;
  /** The note-in-use the idle return reads; the wall's own unless a test hands one in. */
  use?: NoteUse;
  /** The kit's lists: KIT on the wall, a test's own lists in a test. */
  kit?: KitLists;
};

export function WallNote({ panel, onHome, board: given, use: givenUse, kit }: WallNoteProps) {
  const board = given ?? wallNoteBoard();
  const use = givenUse ?? wallNoteUse();
  const state = useSyncExternalStore(board.subscribe, board.state, board.state);
  const [pen, setPen] = useState<NotePen>('blue');
  const [width, setWidth] = useState<NoteWidth>(2);
  const [fingerDown, setFingerDown] = useState(false);
  const [lastLineAt, setLastLineAt] = useState<number | null>(null);
  const [noRoom, setNoRoom] = useState(false);
  const [recent, setRecent] = useState<NoteHexInk[]>(() => readRecent());
  const [zoom, setZoomState] = useState<Zoom>(NO_ZOOM);
  /** The zoom as the gesture last set it, read by handlers between renders. */
  const zoomNow = useRef<Zoom>(NO_ZOOM);
  /** Move the sheet under the fingers now, with no render: a pinch on a small computer must not wait for one. */
  const slide = (next: Zoom) => {
    zoomNow.current = next;
    if (layerRef.current) layerRef.current.style.transform = `translate(${next.x}px, ${next.y}px) scale(${next.s})`;
  };
  const setZoom = (next: Zoom) => { slide(next); setZoomState(next); };
  /** Every finger on the sheet now, in screen px: two or more are a pinch, never a line. */
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  /** The pinch under way: where it started (frame px, the stage's own) and the zoom then. */
  const pinch = useRef<{ dist: number; mid: { x: number; y: number }; from: Zoom } | null>(null);
  /** After a pinch no new line starts until every finger has lifted. */
  const settling = useRef(false);
  const layerRef = useRef<HTMLDivElement | null>(null);
  const [now, setNow] = useState(() => Date.now());
  /** The note-in-use's renewal count (use.ts): each new one touches the hold. */
  const [renewal, setRenewal] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  /** The ids of the lines on the canvas now, in order, so a line just lifted is not painted twice. */
  const painted = useRef<string[]>([]);
  /** The line a finger just lifted, painted already as it was written. */
  const lifted = useRef<string | null>(null);
  const size = useRef<InkSize | null>(null);
  const colour = useRef<InkColour | null>(null);

  // The pad paints each new piece of a line straight onto the canvas.
  const [pad] = useState<NotePad>(() => createNotePad({
    board,
    newId: () => newNoteId(),
    paint: (line, from) => {
      const ctx = inkContext(canvasRef.current);
      if (ctx && size.current && colour.current) paintLine(ctx, line, size.current, colour.current, from);
    },
  }));

  // The house's note as the panel carries it, and a fresh read on opening.
  const panelNote = panel.blocks.owlery?.note;
  useEffect(() => { board.adopt(panelNote); }, [board, panelNote]);
  useEffect(() => { void board.refresh(); }, [board]);

  // ISC-116: the board holds the wall while it is being written on.
  const holding = noteHolds({ fingerDown, lastLineAt, now: Date.now(), offered: state.cleared !== null, owed: state.owed });
  useWallHold(holding, 'the note board is being written on', renewal);
  // A finger landing, a line finished, and every half minute a finger stays down touch the hold (use.ts).
  useEffect(() => use.onRenew(setRenewal), [use]);
  // The board closed (Close, the idle return, Zone Mode): nothing of it is in use any more.
  useEffect(() => () => { use.end(); }, [use]);
  useEffect(() => {
    if (lastLineAt === null) return;
    const timer = window.setTimeout(() => setLastLineAt(null), Math.max(0, lastLineAt + HOLD_AFTER_LINE - Date.now()));
    return () => window.clearTimeout(timer);
  }, [lastLineAt]);

  // The Undo offered after a clear counts down in words.
  useEffect(() => {
    if (!state.cleared) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [state.cleared]);

  /** Paint the whole note, and the line under a finger on top of it. */
  const repaint = () => {
    const canvas = canvasRef.current;
    const ctx = inkContext(canvas);
    if (!canvas || !ctx) return;
    size.current = fitCanvas(canvas);
    colour.current ??= tokenColours(canvas);
    if (!size.current) return;
    paintNote(ctx, state.strokes, size.current, colour.current);
    const under = pad.live();
    if (under) paintLine(ctx, under, size.current, colour.current);
    painted.current = state.strokes.map((stroke) => stroke.id);
  };

  // After every render: repaint only when the note's lines changed, and not for the line just lifted.
  useLayoutEffect(() => {
    const ids = state.strokes.map((stroke) => stroke.id);
    const before = painted.current;
    const same = ids.length === before.length && ids.every((id, index) => before[index] === id);
    const justLifted = lifted.current !== null && ids.at(-1) === lifted.current
      && ids.length === before.length + 1 && before.every((id, index) => ids[index] === id);
    lifted.current = null;
    if (size.current && (same || justLifted)) painted.current = ids;
    else repaint();
  });

  useEffect(() => {
    window.addEventListener('resize', repaint);
    return () => window.removeEventListener('resize', repaint);
  });

  // Closed with a finger still down (the idle return, Zone Mode): the line so far is a finished line (ISC-115).
  useEffect(() => () => { pad.finishAny(); }, [pad]);

  /** A line was finished: the wall stays on the board for HOLD_AFTER_LINE. */
  const finished = (id: string) => {
    lifted.current = id;
    use.lifted();
    setFingerDown(false);
    setLastLineAt(Date.now());
  };

  /** Frame px (the stage's own, before its fit-to-window scale) of a screen point, against the pad's box. */
  const framePoint = (frame: DOMRect, x: number, y: number) => {
    const k = SHEET_W / frame.width;
    return { x: (x - frame.left) * k, y: (y - frame.top) * k };
  };
  const pinchShape = (frame: DOMRect) => {
    const [a, b] = [...fingers.current.values()];
    const pa = framePoint(frame, a!.x, a!.y), pb = framePoint(frame, b!.x, b!.y);
    return { dist: Math.max(1, Math.hypot(pa.x - pb.x, pa.y - pb.y)), mid: { x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2 } };
  };

  const down = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const target = event.currentTarget;
    const frame = target.getBoundingClientRect();
    const pointer = event.pointerId;
    // A palm or a second hand resting on the sheet while a line is well under way is not a pinch: the line goes on.
    if (pad.pointer() !== null && (pad.live()?.p.length ?? 0) > STEADY_POINTS) { event.preventDefault(); return; }
    fingers.current.set(pointer, { x: event.clientX, y: event.clientY });
    try { target.setPointerCapture(pointer); } catch { /* a touch is captured by the browser itself */ }
    event.preventDefault();
    if (fingers.current.size >= 2) {
      // A second finger: this is a pinch. A line the first finger just began is dropped, not saved.
      if (pad.cancel()) { setFingerDown(false); repaint(); }
      if (!pinch.current) pinch.current = { ...pinchShape(frame), from: zoomNow.current };
      settling.current = true;
      return;
    }
    if (settling.current) return;
    // The sheet's box on screen as the zoom has it: the pad's box, moved and scaled (frame px to screen px by k).
    const z = zoomNow.current, k = frame.width / SHEET_W;
    const bounds = { left: frame.left + z.x * k, top: frame.top + z.y * k, width: frame.width * z.s, height: frame.height * z.s };
    const at = { clientX: event.clientX, clientY: event.clientY };
    const before = pad.pointer();
    const started = pad.down(pointer, bounds, at, pen, width);
    if (before !== null) {
      use.lifted();
      setLastLineAt(Date.now());
    }
    if (started === 'full') {
      setNoRoom(true);
      return;
    }
    use.down();
    setNoRoom(false);
    setFingerDown(true);
  };

  const move = (event: ReactPointerEvent<HTMLDivElement>) => {
    const pointer = event.pointerId;
    if (fingers.current.has(pointer)) fingers.current.set(pointer, { x: event.clientX, y: event.clientY });
    if (pinch.current && fingers.current.size >= 2) {
      event.preventDefault();
      const frame = event.currentTarget.getBoundingClientRect();
      const now = pinchShape(frame);
      const start = pinch.current;
      const scale = start.from.s * (now.dist / start.dist);
      // Keep the sheet point under the pinch's first midpoint under its midpoint now: a pinch zooms and pans in one.
      const cx = (start.mid.x - start.from.x) / start.from.s, cy = (start.mid.y - start.from.y) / start.from.s;
      const s2 = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, scale));
      slide(clampZoom({ s: s2, x: now.mid.x - cx * s2, y: now.mid.y - cy * s2 }));
      return;
    }
    if (pad.pointer() !== pointer) return;
    event.preventDefault();
    const native = event.nativeEvent;
    const coalesced = typeof native.getCoalescedEvents === 'function' ? native.getCoalescedEvents() : [];
    const places = (coalesced.length ? coalesced : [native]).map((one) => ({ clientX: one.clientX, clientY: one.clientY }));
    if (pad.move(pointer, places) === 'full') setNoRoom(true);
  };

  const release = (pointer: number) => {
    fingers.current.delete(pointer);
    if (pinch.current && fingers.current.size < 2) {
      pinch.current = null;
      setZoomState(zoomNow.current); // the page hears of it once, and the sheet is drawn sharp at the new zoom
    }
    if (fingers.current.size === 0) settling.current = false;
  };

  const up = (event: ReactPointerEvent<HTMLDivElement>) => {
    const pointer = event.pointerId;
    const target = event.currentTarget;
    const at = event.type === 'pointercancel' ? undefined : { clientX: event.clientX, clientY: event.clientY };
    if (target.hasPointerCapture(pointer)) target.releasePointerCapture(pointer);
    if (pad.pointer() === pointer) {
      if (at && pad.move(pointer, [at]) === 'full') setNoRoom(true);
      const line = pad.up(pointer);
      if (line) finished(line.id);
    }
    release(pointer);
  };

  const lost = (event: ReactPointerEvent<HTMLDivElement>) => {
    const line = pad.up(event.pointerId);
    if (line) finished(line.id);
    release(event.pointerId);
  };

  /** A mouse's wheel (or a trackpad's pinch) zooms around the pointer, for a desk or a test. */
  const wheel = (event: React.WheelEvent<HTMLDivElement>) => {
    const frame = event.currentTarget.getBoundingClientRect();
    const at = framePoint(frame, event.clientX, event.clientY);
    const zoomBy = Math.exp(-event.deltaY / 300);
    setZoom(zoomAround(zoomNow.current, zoomNow.current.s * zoomBy, at.x, at.y));
  };
  /** The + and − buttons and Fit: zoom about the sheet's centre (or back to the whole sheet). */
  const stepZoom = (dir: 1 | -1 | 0) => {
    const z = zoomNow.current;
    const next = dir === 0 ? NO_ZOOM : zoomAround(z, dir > 0 ? z.s * ZOOM_STEP : z.s / ZOOM_STEP, SHEET_W / 2, SHEET_H / 2);
    setZoom(next);
  };
  // After a zoom settles, paint the sheet again at its new size so the ink stays sharp.
  useEffect(() => {
    if (pinch.current) return;
    const id = window.setTimeout(() => repaint(), 60);
    return () => window.clearTimeout(id);
  }, [zoom.s, zoom.x, zoom.y]); // eslint-disable-line react-hooks/exhaustive-deps

  const undo = undoWords(state);
  const clear = clearWords(state);
  const saving = savingWords(state);
  const empty = state.strokes.length === 0 && !fingerDown;
  /** The ink last in hand, so a pen size tapped while erasing goes back to it. */
  const lastInk = useRef<NotePen>('blue');
  const choose = (next: NotePen) => { if (next !== NOTE_ERASER) lastInk.current = next; setPen(next); };

  return (
    <div className="wall-note" data-wall-note="">
      <header className="wall-note-bar">
        <button type="button" className="wall-home-btn" data-wall-home="" aria-label="Close the note: back to the board" onClick={onHome}>
          <NoteMark kind="close" />
          <span>Close</span>
        </button>
        <div className="wall-note-name">
          <span className="wall-note-name-mark" aria-hidden="true"><KitPicture place="mark" name="note" on="ground" size={64} kit={kit} /></span>
          <div>
            <h1>Notes</h1>
            <p>Draw with one finger · pinch with two to zoom · stays until someone clears it</p>
          </div>
        </div>
        <button type="button" className="wall-note-act" data-note-undo="" disabled={!undo.can} onClick={() => board.undo()}>
          <NoteMark kind="undo" />
          <span><b>Undo</b><small>{undo.sub}</small></span>
        </button>
        <button type="button" className="wall-note-act" data-note-clear="" disabled={!clear.can} onClick={() => board.clear()}>
          <NoteMark kind="clear" />
          <span><b>Clear</b><small>{clear.sub}</small></span>
        </button>
      </header>

      <div className="wall-note-body">
        <section className="wall-note-paper" aria-label="The note">
          <span className="wall-note-pin wall-note-pin-l" aria-hidden="true" />
          <span className="wall-note-pin wall-note-pin-r" aria-hidden="true" />
                    <div
            className="wall-note-pad"
            data-note-pad=""
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={up}
            onLostPointerCapture={lost}
            onWheel={wheel}
          >
            <div
              ref={layerRef}
              className="wall-note-zoom"
              data-note-zoom={zoom.s.toFixed(2)}
              style={{ transform: `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.s})` }}
            >
              <canvas ref={canvasRef} className="wall-note-ink" aria-hidden="true" />
            </div>
            {empty && !state.cleared ? (
              <div className="wall-note-clean" aria-hidden="true">
                <p className="wall-note-clean-head">A clean sheet.</p>
                <p>Write with a finger. It stays until someone clears it.</p>
              </div>
            ) : null}
          </div>
          {state.cleared ? (
            <div className="wall-note-cleared" role="status" data-note-cleared="">
              <NoteMark kind="clear" />
              <div className="wall-note-cleared-words">
                <p className="wall-note-cleared-head">The note was cleared.</p>
                <p>{undoLeftWords(state.cleared.until, now)}</p>
                <p>After that, you can still bring it back from a phone today.</p>
              </div>
              <button type="button" className="wall-note-unclear" data-note-unclear="" onClick={() => board.undo()}>
                <NoteMark kind="undo" />
                <span>Undo</span>
              </button>
              <span className="wall-note-left" aria-hidden="true" key={state.cleared.op} />
            </div>
          ) : null}
        </section>

        <aside className="wall-note-tools" aria-label="Pens" style={{ '--pen-now': isHexInk(pen) ? pen : `var(${NOTE_INKS.find((ink) => ink.id === pen)?.token ?? '--ink-2'})` } as CSSProperties}>
          <p className="wall-note-tools-label"><span>Colour</span><em>{pen === NOTE_ERASER ? 'eraser in hand' : isHexInk(pen) ? 'custom colour' : NOTE_INKS.find((ink) => ink.id === pen)?.label}</em></p>
          <div className="wall-note-swatches">
            {NOTE_INKS.map((ink) => (
              <button
                key={ink.id}
                type="button"
                className="wall-note-swatch"
                data-note-pen={ink.id}
                aria-pressed={pen === ink.id}
                aria-label={ink.label}
                style={{ '--pen': `var(${ink.token})` } as CSSProperties}
                onClick={() => choose(ink.id)}
              />
            ))}
            {recent.map((ink) => (
              <button
                key={ink}
                type="button"
                className="wall-note-swatch"
                data-note-pen={ink}
                aria-pressed={pen === ink}
                aria-label={`Recent colour ${ink}`}
                style={{ '--pen': ink } as CSSProperties}
                onClick={() => choose(ink)}
              />
            ))}
          </div>
          <ColorWheel
            value={isHexInk(pen) ? pen : null}
            onPick={(ink) => choose(ink)}
            onDone={(ink) => setRecent(rememberRecent(recent, ink))}
          />
          <p className="wall-note-tools-label"><span>Pen</span></p>
          <div className="wall-note-widths">
            {NOTE_WIDTHS.map((one) => (
              <button
                key={one.id}
                type="button"
                className="wall-note-width"
                data-note-width={one.id}
                aria-pressed={width === one.id && pen !== NOTE_ERASER}
                onClick={() => { setWidth(one.id); if (pen === NOTE_ERASER) choose(lastInk.current); }}
              >
                <svg className="wall-note-sample" viewBox="0 0 80 24" aria-hidden="true" focusable="false">
                  <path d="M6 15c10-9 18 3 28-3s18-6 26 0 10 2 14-2" style={{ strokeWidth: [0, 3, 6, 11][one.id] }} />
                </svg>
                <b>{one.label}</b>
              </button>
            ))}
            <button type="button" className="wall-note-width wall-note-eraser" data-note-pen={NOTE_ERASER} aria-pressed={pen === NOTE_ERASER} onClick={() => choose(NOTE_ERASER)}>
              <NoteMark kind="eraser" />
              <b>Eraser</b>
            </button>
          </div>
          <div className="wall-note-zoombar" aria-label="Zoom">
            <button type="button" className="wall-note-zoombtn" data-note-zoom-out="" aria-label="Zoom out" disabled={zoom.s <= ZOOM_MIN} onClick={() => stepZoom(-1)}>−</button>
            <span className="wall-note-zoomlevel" aria-live="polite">{Math.round(zoom.s * 100)}%</span>
            <button type="button" className="wall-note-zoombtn" data-note-zoom-in="" aria-label="Zoom in" disabled={zoom.s >= ZOOM_MAX} onClick={() => stepZoom(1)}>+</button>
            <button type="button" className="wall-note-zoombtn wall-note-zoomfit" data-note-zoom-fit="" disabled={zoom.s === 1} onClick={() => stepZoom(0)}>Fit</button>
          </div>
          <div className="wall-note-saving" role="status" data-note-saving={state.saving}>
            <NoteMark kind={saving.saved ? 'saved' : 'owed'} />
            <p><b>{noRoom && state.strokes.length > 0 && state.saving !== 'full' ? 'The note is full' : saving.line}</b><span>{noRoom && state.strokes.length > 0 && state.saving !== 'full' ? 'clear it to write more' : saving.sub}</span></p>
          </div>
        </aside>
      </div>
    </div>
  );
}
