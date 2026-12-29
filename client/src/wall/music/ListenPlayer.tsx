import { useEffect, useRef, useSyncExternalStore } from 'react';
import { api, type ListenAction, type ListenState } from '../../api.ts';
import { musicVolume } from '../gonzi/duck.ts';
import { isWatchActive } from '../watch/active.ts';
import { WALL_PREVIEW } from '../preview.ts';
import { mediaNow, spotifyDo, useMedia, youtubeDo } from '../media/media.ts';

/**
 * The wall's music player (2026-12): one hidden <audio>, mounted by the wall
 * page for as long as the wall is up, so music plays on under the home board
 * and any door. It follows the house's player (server/modules/listen): reads
 * it every 3 s, and plays, pauses, moves on or stops as it says. A song that
 * ends or will not play moves the house on itself. While a YouTube video is up
 * (Watch, or the Pi's YouTube window), the music holds, and picks up again when
 * the video closes. Spotify on the Pi is the other music: what starts last plays.
 */
const POLL_MS = 3000;

let shared: ListenState | null = null;
const listeners = new Set<() => void>();
// The same answer again is no change: nothing is told, so nothing draws again for a read every few seconds.
const publish = (next: ListenState) => {
  if (shared && JSON.stringify(next) === JSON.stringify(shared)) return;
  shared = next;
  for (const fn of listeners) fn();
};

/** The house's music player as the wall last read it, for the Music screen and the home board. */
export function useListenState(): ListenState | null {
  return useSyncExternalStore((fn) => { listeners.add(fn); return () => listeners.delete(fn); }, () => shared, () => null);
}

/** Send a control from the wall, and show its answer at once. */
export async function listenControl(action: ListenAction, position?: number): Promise<void> {
  try { publish(await api.panelListenControl(action, position)); } catch { /* the next read tries again */ }
}

export async function listenPlay(what: Parameters<typeof api.panelListenPlay>[0]): Promise<void> {
  try { publish(await api.panelListenPlay(what)); } catch { /* the next read tries again */ }
}

export function streamSrc(id: string): string {
  return `/api/panel/m/listen/stream/${id}`;
}
export function coverSrc(id: string | null): string | null {
  return id ? `/api/panel/m/listen/cover/${id}` : null;
}

export function ListenPlayer() {
  const audio = useRef<HTMLAudioElement | null>(null);
  const loaded = useRef<string | null>(null);
  const state = useListenState();

  useEffect(() => {
    let live = true;
    const read = async () => {
      try { const next = await api.panelListenState(); if (live) publish(next); } catch { /* keep the last answer */ }
    };
    void read();
    const id = window.setInterval(read, POLL_MS);
    return () => { live = false; window.clearInterval(id); };
  }, []);

  // Follow the house, and hold while a video is up.
  const current = state?.player.current ?? null;
  const status = state?.player.status ?? 'idle';
  const seq = state?.player.seq ?? 0;
  useEffect(() => {
    const el = audio.current;
    if (!el) return;
    const tick = () => {
      el.volume = musicVolume();
      if (!current || status === 'idle') {
        if (!el.paused) el.pause();
        if (loaded.current) { el.removeAttribute('src'); el.load(); loaded.current = null; }
        return;
      }
      const key = `${current.id}:${state?.player.position}`;
      if (loaded.current !== key) { loaded.current = key; el.src = streamSrc(current.id); }
      const hold = status === 'paused' || isWatchActive() || Boolean(mediaNow()?.youtube.now?.playing);
      if (hold && !el.paused) el.pause();
      if (!hold && el.paused) void el.play().catch(() => undefined);
    };
    tick();
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [current?.id, status, seq, state?.player.position]); // eslint-disable-line react-hooks/exhaustive-deps

  // One music at a time: Spotify starting pauses this, and this starting pauses Spotify (and a video).
  const spotify = useMedia()?.spotify.status === 'playing';
  const playing = status === 'playing' ? seq : null;
  const before = useRef<{ spotify: boolean; playing: number | null }>({ spotify: false, playing: null });
  useEffect(() => {
    const was = before.current;
    before.current = { spotify, playing };
    if (WALL_PREVIEW || playing === null) return;
    if (spotify && !was.spotify) void listenControl('pause');
    else if (playing !== was.playing && was.playing === null) {
      if (spotify) void spotifyDo({ do: 'pause' });
      if (mediaNow()?.youtube.now?.playing) void youtubeDo('pause');
    }
  }, [spotify, playing]);

  // A preview at a desk shows what is playing and leaves the playing to the kitchen.
  if (WALL_PREVIEW) return null;
  return (
    <audio
      ref={audio}
      preload="auto"
      onEnded={() => void listenControl('ended')}
      onError={() => { if (loaded.current) void listenControl('next'); }}
      hidden
    />
  );
}
