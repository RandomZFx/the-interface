import { useSyncExternalStore } from 'react';
import { HELPER_URL } from '../settings/helper.ts';

/**
 * What is playing on the kitchen Pi (2026-12): Spotify and the YouTube window,
 * as the Pi's helper tells it (examples/pi-helper/media.py). Any other screen
 * has no helper: `useMedia` is null there, and the wall shows what it always did.
 */
export type SpotifySong = { title: string; artist: string; cover: string | null };
export type SpotifyState = {
  /** The player on the Pi is answering. */
  ready: boolean;
  status: 'idle' | 'playing' | 'paused' | 'buffering';
  now: (SpotifySong & { position: number; duration: number; from: { kind: string; name: string } | null }) | null;
  volume: number | null; shuffle: boolean; repeat: 'off' | 'context' | 'track';
  queue: SpotifySong[];
  again: { uri: string; name: string; cover: string | null }[];
};
export type YoutubeState = {
  open: boolean; opening: boolean; shown: boolean;
  /** Seconds, unlike Spotify's milliseconds. */
  now: { id: string; title: string; channel: string; playing: boolean; ended: boolean; ad: boolean; position: number; duration: number } | null;
};
export type Media = { spotify: SpotifyState; youtube: YoutubeState };

let shared: Media | null = null;
const listeners = new Set<() => void>();
function publish(next: Media | null): void { shared = next; for (const fn of listeners) fn(); }

export function useMedia(): Media | null {
  return useSyncExternalStore((fn) => { listeners.add(fn); return () => listeners.delete(fn); }, () => shared, () => null);
}
export function mediaNow(): Media | null { return shared; }

/** Read the helper until stopped: every 2 s on the Pi, once a minute on a screen that has none. */
export function startMedia(): () => void {
  let live = true;
  let timer = 0;
  let missed = 0;
  const look = async () => {
    const next = await fetch(`${HELPER_URL}/media`, { signal: AbortSignal.timeout(6000) })
      .then((res) => (res.ok ? (res.json() as Promise<Media>) : null)).catch(() => null);
    if (!live) return;
    missed = next ? 0 : missed + 1;
    // One late answer is not a helper that went away.
    if (next || missed > 2) publish(next);
    timer = window.setTimeout(look, next || missed < 4 ? 2000 : 60_000);
  };
  void look();
  return () => { live = false; window.clearTimeout(timer); };
}

async function tell(path: string, body: Record<string, unknown>): Promise<string> {
  try {
    const res = await fetch(`${HELPER_URL}/media/${path}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(30_000),
    });
    const answer = (await res.json()) as { ok?: boolean; message?: string; media?: Media };
    if (answer.media) publish(answer.media);
    return answer.ok ? '' : answer.message || 'That did not work. Try again.';
  } catch {
    return 'This screen could not reach its helper. Try again in a moment.';
  }
}

export type SpotifyAsk =
  | { do: 'play' | 'pause' | 'next' | 'prev' } | { do: 'volume'; level: number } | { do: 'seek'; ms: number }
  | { do: 'shuffle'; on: boolean } | { do: 'repeat'; mode: SpotifyState['repeat'] } | { do: 'again'; uri: string };
/** Press one of Spotify's buttons; the answer is what went wrong, or ''. */
export const spotifyDo = (ask: SpotifyAsk): Promise<string> => tell('spotify', ask);
export const youtubeDo = (act: 'play' | 'pause' | 'next' | 'hide'): Promise<string> => tell('youtube', { do: act });
/** Open YouTube over the wall, on a video when one is named; already open, bring it back. */
export const youtubeOpen = (video?: string): Promise<string> => tell('youtube/open', video ? { video } : {});
export const youtubeClose = (): Promise<string> => tell('youtube/close', {});

export function spotifyCover(key: string | null | undefined): string | null {
  return key ? `${HELPER_URL}/media/cover/${key}` : null;
}

/** "2:56", or "1:02:07" for a long video. */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s % 60).padStart(2, '0')}`;
}
