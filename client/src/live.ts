/**
 * Live screens: one shared check of the house's change revision (server/live.ts)
 * for everything on the page that wants to know. When it moves, each listener
 * reads its own data again. A screen's own write asks at once; a hidden page
 * asks nothing until it is seen again.
 */
import { useEffect, useRef } from 'react';
import { WRITE_EVENT } from './api.ts';

export const LIVE_POLL_MS = 2_000;
export type LiveAt = 'wall' | 'portal';
const PATH: Record<LiveAt, string> = { wall: '/api/panel/rev', portal: '/api/rev' };

type Feed = { listeners: Set<() => void>; last: string | null; stop: () => void };
const feeds: Partial<Record<LiveAt, Feed>> = {};

function open(at: LiveAt): Feed {
  const feed: Feed = { listeners: new Set(), last: null, stop: () => {} };
  let busy = false;
  const check = async () => {
    if (busy || document.visibilityState === 'hidden') return;
    busy = true;
    try {
      const response = await fetch(PATH[at], { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(8_000) });
      if (!response.ok) return;
      const { rev } = (await response.json()) as { rev?: unknown };
      if (typeof rev !== 'string') return;
      const moved = feed.last !== null && feed.last !== rev;
      feed.last = rev;
      if (moved) for (const run of [...feed.listeners]) run();
    } catch {
      // The screens keep their own slower reads; the next check tries again.
    } finally {
      busy = false;
    }
  };
  const now = () => { void check(); };
  const timer = window.setInterval(now, LIVE_POLL_MS);
  document.addEventListener('visibilitychange', now);
  window.addEventListener(WRITE_EVENT, now);
  now();
  feed.stop = () => {
    window.clearInterval(timer);
    document.removeEventListener('visibilitychange', now);
    window.removeEventListener(WRITE_EVENT, now);
  };
  return feed;
}

/** Call `run` whenever the calendar or a list changes, until the returned stop. */
export function onHouseChange(at: LiveAt, run: () => void): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return () => {};
  const feed = (feeds[at] ??= open(at));
  feed.listeners.add(run);
  return () => {
    feed.listeners.delete(run);
    if (feed.listeners.size === 0 && feeds[at] === feed) {
      feed.stop();
      delete feeds[at];
    }
  };
}

export function useHouseChange(at: LiveAt, run: () => void): void {
  const latest = useRef(run);
  latest.current = run;
  useEffect(() => onHouseChange(at, () => latest.current()), [at]);
}
