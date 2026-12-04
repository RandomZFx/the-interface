import type { ListenState, WatchState } from '../../api.ts';
import type { Media } from './media.ts';

/** What the Now playing card shows: one thing, whichever of the house's players it comes from. */
export type NowPlaying = {
  source: 'spotify' | 'youtube' | 'library' | 'sent';
  title: string; by: string; playing: boolean;
  /** Which picture: a Spotify cover's key, a YouTube video's id, or a library cover's id. */
  art: string | null;
  /** Seconds; null where the player does not say. */
  position: number | null; duration: number | null;
};

/**
 * What is playing, and failing that what is paused: YouTube, then Spotify, then
 * the house's own library. `sent` is a video a phone sent to a screen that has no
 * YouTube window of its own (any screen but the Pi).
 */
export function nowPlaying(media: Media | null, listen: ListenState | null, watch: WatchState | null | undefined): NowPlaying | null {
  const all: NowPlaying[] = [];
  const yt = media?.youtube.now;
  if (yt && !yt.ended) all.push({ source: 'youtube', title: yt.title, by: yt.channel, playing: yt.playing, art: yt.id, position: yt.ad ? null : yt.position, duration: yt.ad ? null : yt.duration });
  const sent = media ? null : watch?.player.current;
  if (sent) all.push({ source: 'sent', title: sent.title, by: sent.channel ?? (sent.added_by ? `Sent by ${sent.added_by}` : ''), playing: watch?.player.status === 'playing', art: sent.video_id, position: null, duration: null });
  const song = media?.spotify.now;
  if (song) all.push({ source: 'spotify', title: song.title, by: song.artist, playing: media.spotify.status !== 'paused', art: song.cover, position: song.position / 1000, duration: song.duration / 1000 });
  const own = listen?.player.current;
  if (own) all.push({ source: 'library', title: own.name, by: own.by, playing: listen.player.status === 'playing', art: own.art, position: null, duration: null });
  return all.find((one) => one.playing) ?? all[0] ?? null;
}
