/**
 * The wall goes back to its board by itself (ISC-31). Pure timing, no React and
 * no DOM, so the rule is proven with a fake clock; `useWallAutoView` is the
 * thin hook around it. A door left untouched for WALL_IDLE_MS goes home; a view
 * still in use (`stay`: the note board while it is written on, a video that is
 * playing) is left only once that use is over.
 */
import type { WallView } from '../contract.ts';

/** A door untouched this long goes home (ISC-31). */
export const WALL_IDLE_MS = 90_000;

export type WallAutoViewDeps = {
  schedule: (run: () => void, ms: number) => number;
  cancel: (timer: number) => void;
  go: (view: WallView) => void;
  /** How much longer, in ms, the view on screen must stay; 0 (or absent) when it may go now. */
  stay?: (view: WallView) => number;
};

export type WallAutoView = {
  /** The shell's current view, on every render. */
  update: (view: WallView) => void;
  /** A finger (or a key) on the wall: the untouched count starts again. */
  touch: () => void;
  stop: () => void;
};

export function createWallAutoView(deps: WallAutoViewDeps): WallAutoView {
  let view: WallView = 'home';
  let timer: number | null = null;
  let stopped = false;

  const arm = () => {
    if (timer !== null) deps.cancel(timer);
    timer = null;
    if (stopped || view === 'home') return;
    const due = () => {
      timer = null;
      if (stopped || view === 'home') return;
      const stay = deps.stay?.(view) ?? 0;
      if (stay > 0) { timer = deps.schedule(due, stay); return; }
      deps.go('home');
    };
    timer = deps.schedule(due, WALL_IDLE_MS);
  };

  return {
    update(next) {
      if (next === view) return;
      view = next;
      arm();
    },
    touch() { if (timer !== null) arm(); },
    stop() { stopped = true; if (timer !== null) deps.cancel(timer); timer = null; },
  };
}
