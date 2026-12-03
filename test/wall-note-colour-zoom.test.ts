import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../server/db.ts';
import { rid } from '../server/lib/ids.ts';
import { allMigrations } from '../server/modules/index.ts';
import { addStroke, noteView } from '../server/modules/owlery/note.ts';
import { hexToHsv, hsvToHex, rememberRecent, wheelAt } from '../client/src/wall/note/ColorWheel.tsx';
import { paintLine, readStroke, type InkContext } from '../client/src/wall/note/ink.ts';
import { createNotePad } from '../client/src/wall/note/pad.ts';
import { clampZoom, NO_ZOOM, zoomAround, ZOOM_MAX } from '../client/src/wall/note/WallNote.tsx';

const tmp = mkdtempSync(join(tmpdir(), 'burrow-note-colour-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

describe('the colour wheel (2026-12)', () => {
  test('hsv and hex go both ways, and the wheel reads hue by angle and vividness by distance', () => {
    expect(hsvToHex({ h: 0, s: 1, v: 1 })).toBe('#ff0000');
    expect(hsvToHex({ h: 120, s: 1, v: 1 })).toBe('#00ff00');
    expect(hsvToHex({ h: 240, s: 1, v: 0.5 })).toBe('#000080');
    expect(hsvToHex({ h: 30, s: 0, v: 1 })).toBe('#ffffff');
    const back = hexToHsv('#2563eb');
    expect(hsvToHex(back)).toBe('#2563eb');
    // The top edge is red (hue 0), the right edge a quarter turn on, the centre has no colour.
    expect(wheelAt(120, 0, 240)).toEqual({ h: 0, s: 1 });
    expect(Math.round(wheelAt(240, 120, 240).h)).toBe(90);
    expect(wheelAt(120, 120, 240).s).toBe(0);
  });

  test('recent colours: newest first, no repeats, five at most', () => {
    let list: `#${string}`[] = [];
    for (const c of ['#111111', '#222222', '#333333', '#111111', '#444444', '#555555', '#666666'] as const) list = rememberRecent(list, c);
    expect(list).toEqual(['#666666', '#555555', '#444444', '#111111', '#333333']);
  });
});

describe('custom inks are lines like any other', () => {
  test('the wall reads a hex ink, paints it as itself, and still refuses a colour that is not one', () => {
    expect(readStroke({ id: 'a1', p: [[1, 2]], c: '#ff7a00', w: 2 })?.c).toBe('#ff7a00');
    expect(readStroke({ id: 'a1', p: [[1, 2]], c: 'red', w: 2 })?.c).toBe('red');
    expect(readStroke({ id: 'a1', p: [[1, 2]], c: '#ff7a0', w: 2 })).toBeNull();
    expect(readStroke({ id: 'a1', p: [[1, 2]], c: 'url(x)', w: 2 })).toBeNull();
    const seen: string[] = [];
    const ctx = new Proxy({} as InkContext, {
      get: (_t, key) => (key === 'save' || key === 'restore' || key === 'beginPath' || key === 'arc' || key === 'fill' || key === 'moveTo' || key === 'lineTo' || key === 'quadraticCurveTo' || key === 'stroke' ? () => {} : undefined),
      set: (_t, key, value) => { if (key === 'fillStyle') seen.push(String(value)); return true; },
    });
    paintLine(ctx, { p: [[10, 10]], c: '#ff7a00', w: 1 }, { width: 100, height: 100 }, () => '#000000');
    expect(seen).toEqual(['#ff7a00']);
  });

  test('the house stores a hex ink lower-case and refuses anything else that is not an ink', () => {
    const db = openDb(join(tmp, `${rid('note')}.sqlite`), allMigrations());
    addStroke(db, { id: 'line_hex_01', p: [[1, 1], [500, 500]], c: '#FF7A00', w: 2 }, new Date());
    expect(noteView(db)?.ink.strokes.map((s) => s.c)).toEqual(['#ff7a00']);
    for (const c of ['#ff7a0', 'orange', 'rgb(1,2,3)', '#ff7a00ff']) {
      expect(() => addStroke(db, { id: `line_bad_${c.length}x`, p: [[1, 1]], c, w: 2 }, new Date())).toThrow(/ink/);
    }
    db.close();
  });
});

describe('pinch to zoom (2026-12)', () => {
  test('the zoom stays between whole-sheet and four times, and never pulls an edge inside the frame', () => {
    expect(clampZoom({ s: 0.5, x: 40, y: 40 })).toEqual(NO_ZOOM);
    const big = clampZoom({ s: 9, x: -99_999, y: -99_999 });
    expect(big.s).toBe(ZOOM_MAX);
    expect(big.x).toBe(1296 * (1 - ZOOM_MAX));
    expect(big.y).toBe(792 * (1 - ZOOM_MAX));
  });

  test('zooming about a point keeps that point of the sheet under it', () => {
    const z = zoomAround(NO_ZOOM, 2, 300, 200);
    expect(z.s).toBe(2);
    expect((300 - z.x) / z.s).toBeCloseTo(300);
    expect((200 - z.y) / z.s).toBeCloseTo(200);
  });

  test('a second finger drops the line the first had begun: nothing is saved for a pinch', () => {
    const drawn: unknown[] = [];
    const pad = createNotePad({
      board: { state: () => ({ strokes: [] }) as never, draw: (s) => { drawn.push(s); } },
      newId: () => 'nAAAAAAAA',
      paint: () => {},
    });
    pad.down(1, { left: 0, top: 0, width: 1296, height: 792 }, { clientX: 10, clientY: 10 }, 'blue', 2);
    expect(pad.cancel()).toBe(true);
    expect(pad.live()).toBeNull();
    expect(pad.up(1)).toBeNull();
    expect(drawn).toEqual([]);
    expect(pad.cancel()).toBe(false);
  });
});
