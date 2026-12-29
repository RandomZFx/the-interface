import type { WatchAction, WatchState } from '../../api.ts';
import type { YoutubeState } from '../media/media.ts';

/**
 * Keep the Pi's YouTube window and the house's Watch player in step (2026-12).
 * A phone's Play, Pause, Next or Stop moves the house's `seq` and the window is
 * told; a video that ends, is paused or is left in the window is told to the house.
 */
export type Follow = {
  seq: number | null;
  /** The phone-sent video the window was opened on. */
  opened: string | null;
  /** The window needs a moment to do as it was told; until then it is not believed. */
  quietUntil: number;
};
export const FOLLOW_START: Follow = { seq: null, opened: null, quietUntil: 0 };
/** Opening takes the Pi a while; a button does not. */
const OPEN_MS = 30_000;
const BUTTON_MS = 5000;

export type FollowStep =
  | { to: 'window'; act: 'open'; video: string } | { to: 'window'; act: 'play' | 'pause' | 'close' }
  | { to: 'house'; act: WatchAction };

export function follow(was: Follow, house: WatchState, window: YoutubeState, now: number): { next: Follow; step: FollowStep | null } {
  const { seq, status, current } = house.player;
  const video = current?.video_id ?? null;
  const there = window.now?.id ?? null;
  const next: Follow = { ...was, seq };
  const say = (step: FollowStep, quiet = BUTTON_MS) => ({ next: { ...next, quietUntil: now + quiet }, step });
  // The wall just loaded: never jump into an old video, but carry on with one that is up.
  if (was.seq === null) return { next: { ...next, opened: video && video === there ? video : null }, step: null };
  if (seq !== was.seq) {
    if (video && status === 'playing') {
      if (there === video) { next.opened = video; return say({ to: 'window', act: 'play' }); }
      next.opened = video;
      return say({ to: 'window', act: 'open', video }, OPEN_MS);
    }
    if (status === 'paused' && there === video) return say({ to: 'window', act: 'pause' });
    if (status === 'idle' && was.opened) {
      next.opened = null;
      if (there === was.opened || window.opening) return say({ to: 'window', act: 'close' });
    }
    return { next, step: null };
  }
  if (!video || was.opened !== video) return { next, step: null };
  // A cold start can take longer than OPEN_MS: a window not heard from yet has not been closed.
  if (window.opening) return { next: { ...next, quietUntil: now + 2 * BUTTON_MS }, step: null };
  if (there === video) {
    if (window.now!.ended) return now < was.quietUntil && was.quietUntil - now <= BUTTON_MS ? { next, step: null } : say({ to: 'house', act: 'ended' });
    if (now < was.quietUntil) return { next: was.quietUntil - now > BUTTON_MS ? { ...next, quietUntil: now + BUTTON_MS } : next, step: null };
    if (window.now!.playing !== (status === 'playing')) return say({ to: 'house', act: window.now!.playing ? 'resume' : 'pause' });
    return { next, step: null };
  }
  if (now < was.quietUntil) return { next, step: null };
  // Someone went on to another video, or closed the window.
  next.opened = null;
  return say({ to: 'house', act: 'stop' });
}
