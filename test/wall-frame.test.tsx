import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { Frame } from '../client/src/wall/frame/PictureFrame.tsx';
import { FRAME_AFTER_MS, frameMayShow, type FrameNow } from '../client/src/wall/frame/rule.ts';

const idle: FrameNow = { quietMs: FRAME_AFTER_MS, home: true, timers: false, held: false, playing: false, night: false };

describe('the picture frame', () => {
  test('comes up only on a wall left alone with nothing going on', () => {
    expect(frameMayShow(idle)).toBe(true);
    expect(frameMayShow({ ...idle, quietMs: FRAME_AFTER_MS - 1 })).toBe(false);
    for (const change of [{ home: false }, { timers: true }, { held: true }, { playing: true }, { night: true }]) {
      expect(frameMayShow({ ...idle, ...change })).toBe(false);
    }
  });
  test('is one control over the whole wall, with the time', () => {
    const html = renderToStaticMarkup(<Frame slides={[{ year: 2025, ago: 'last year', people: [], place: null, src: '/api/panel/m/pensieve/asset/a/preview' }]} calendar={null} now={new Date('2026-12-22T18:00:00Z')} onClose={() => {}} />);
    expect(html).toStartWith('<button');
    expect(html).toContain('aria-label="Back to the dashboard"');
    expect(html).toContain('wall-frame-now');
  });
});
