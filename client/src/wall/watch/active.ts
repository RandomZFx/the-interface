/**
 * Whether the Watch player has a video up. The wall's idle return asks this
 * (views/WallViewHost.tsx `stay`) so a video is never closed because nobody
 * has touched the screen while watching it.
 */
let active = false;

export function setWatchActive(on: boolean): void {
  active = on;
}

/** How much longer the Watch view must stay: a minute at a time while a video is up. */
export function watchStayFor(): number {
  return active ? 60_000 : 0;
}

/** Whether a video is up now: the music holds while it is (music/ListenPlayer.tsx). */
export function isWatchActive(): boolean {
  return active;
}
