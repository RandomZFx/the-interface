import { describe, expect, test } from 'bun:test';
import { createWallAutoView, WALL_IDLE_MS } from '../client/src/wall/views/auto-view.ts';
import { createWallTimers } from '../client/src/wall/timers/controller.ts';
import { TIMER_TIMING, timerSecondsLeft } from '../client/src/wall/timers/model.ts';
import type { WallView } from '../client/src/wall/contract.ts';

/** The wall's own clocks, moved by hand: the idle return, and a timer from start to Stop. */
function fakeClock() {
  let now = Date.parse('2026-12-02T18:00:00Z'), seq = 0;
  const due = new Map<number, { at: number; run: () => void }>();
  return {
    now: () => now,
    schedule: (run: () => void, ms: number) => { due.set(++seq, { at: now + ms, run }); return seq; },
    cancel: (id: unknown) => { due.delete(id as number); },
    advance(ms: number) {
      const end = now + ms;
      for (;;) {
        const next = [...due].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        due.delete(next[0]);
        now = next[1].at;
        next[1].run();
      }
      now = end;
    },
  };
}

describe('the idle return', () => {
  const rig = (stay: (view: WallView) => number = () => 0) => {
    const clock = fakeClock(), went: WallView[] = [];
    const auto = createWallAutoView({ schedule: clock.schedule, cancel: clock.cancel, stay, go: (view) => { went.push(view); auto.update(view); } });
    return { clock, went, auto };
  };
  test('a door untouched for 90 seconds goes home, and a touch starts the count again', () => {
    const { clock, went, auto } = rig();
    auto.update('day');
    clock.advance(WALL_IDLE_MS - 1);
    auto.touch();
    clock.advance(WALL_IDLE_MS - 1);
    expect(went).toEqual([]);
    clock.advance(1);
    expect(went).toEqual(['home']);
  });
  test('the home board never counts down, and a view in use is left only once its use is over', () => {
    let left = 30_000;
    const { clock, went, auto } = rig(() => left);
    clock.advance(WALL_IDLE_MS * 3);
    expect(went).toEqual([]);
    auto.update('note');
    clock.advance(WALL_IDLE_MS);
    left = 0;
    clock.advance(29_999);
    expect(went).toEqual([]);
    clock.advance(1);
    expect(went).toEqual(['home']);
  });
});

describe('a timer the wall counts itself', () => {
  const rig = () => {
    const clock = fakeClock();
    const timers = createWallTimers({ now: clock.now, setTimer: clock.schedule, clearTimer: clock.cancel, onChange: () => {}, send: () => true });
    const start = (id: string, seconds: number, name = '') =>
      timers.frame(JSON.stringify({ event: 'timer_ticking', data: { id, name, total_seconds: seconds, seconds_left: seconds } }));
    return { clock, timers, start };
  };
  test('it counts down, rings the moment it is done, and Stop ends it at once', () => {
    const { clock, timers, start } = rig();
    start('a', 300, 'dinner');
    clock.advance(60_000);
    expect(timerSecondsLeft(timers.state().timers[0]!, clock.now())).toBe(240);
    clock.advance(239_000);
    expect(timers.state().ringing).toBeNull();
    clock.advance(1_000);
    expect(timers.state().ringing?.timers.map((t) => t.id)).toEqual(['a']);
    timers.stop();
    expect(timers.state()).toMatchObject({ ringing: null, timers: [], missed: null });
  });
  test('nobody stops it: it goes quiet after two minutes and says what was missed', () => {
    const { clock, timers, start } = rig();
    start('a', 60, 'laundry');
    clock.advance(60_000 + TIMER_TIMING.ringLimitMs);
    expect(timers.state().ringing).toBeNull();
    expect(timers.state().missed).not.toBeNull();
    timers.dismiss();
    expect(timers.state().missed).toBeNull();
  });
  test('two timers keep their own time, and one can be cancelled', () => {
    const { clock, timers, start } = rig();
    start('a', 120);
    start('b', 600);
    timers.cancel('b');
    expect(timers.state().timers.map((t) => t.id)).toEqual(['a']);
    start('c', 180);
    clock.advance(120_000);
    timers.stop();
    expect(timers.state().timers.map((t) => t.id)).toEqual(['c']);
  });
});
