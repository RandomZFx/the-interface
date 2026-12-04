import { useEffect, useState, type ReactNode } from 'react';
import { api, type WatchState } from '../../api.ts';
import { coverSrc, listenControl, useListenState } from '../music/ListenPlayer.tsx';
import { clock, spotifyCover, spotifyDo, useMedia, youtubeDo } from '../media/media.ts';
import { nowPlaying, type NowPlaying } from '../media/now.ts';

export function watchThumb(videoId: string): string {
  return `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/mqdefault.jpg`;
}

const BADGE: Record<NowPlaying['source'], string> = { spotify: 'Spotify', youtube: 'YouTube', sent: 'YouTube', library: 'Your library' };

/**
 * NOW PLAYING on the home board: one card for Spotify, YouTube and the house's
 * own music, with its buttons. Nothing playing, it offers Music and a video.
 */
export function NowCard({ watch, onWatch, onMusic }: { watch: WatchState | null | undefined; onWatch: (video?: string) => void; onMusic: () => void }) {
  const media = useMedia();
  const listen = useListenState();
  const now = nowPlaying(media, listen, watch);
  return <NowCardView now={now} sent={watch?.queue ?? []} onWatch={onWatch} onMusic={onMusic} onPress={(press) => { if (now) void pressNow(now, press, watch, media?.youtube.now?.id); }} />;
}

type Press = 'toggle' | 'next' | 'previous';

async function pressNow(now: NowPlaying, press: Press, watch: WatchState | null | undefined, open: string | undefined): Promise<void> {
  try {
    if (now.source === 'spotify') await spotifyDo({ do: press === 'toggle' ? (now.playing ? 'pause' : 'play') : press === 'next' ? 'next' : 'prev' });
    else if (now.source === 'library') await listenControl(press === 'toggle' ? (now.playing ? 'pause' : 'resume') : press);
    // A video a phone queued goes before YouTube's own next one.
    else if (now.source === 'youtube' && !(press === 'next' && watch?.queue.length && watch.player.current?.video_id === open)) await youtubeDo(press === 'toggle' ? (now.playing ? 'pause' : 'play') : 'next');
    else await api.panelWatchControl(press === 'toggle' ? (now.playing ? 'pause' : 'resume') : 'next');
  } catch { /* the card shows what is playing; the next tap tries again */ }
}

export function NowCardView({ now, sent, onWatch, onMusic, onPress }: {
  now: NowPlaying | null; sent: WatchState['queue']; onWatch: (video?: string) => void; onMusic: () => void; onPress: (press: Press) => void;
}) {
  const video = now?.source === 'youtube' || now?.source === 'sent';
  const art = !now?.art ? null : now.source === 'spotify' ? spotifyCover(now.art) : video ? watchThumb(now.art) : coverSrc(now.art);
  return (
    <section className="wall-card wall-now" data-wall-card="now" aria-label="Now playing">
      <h2 className="wall-label">Now playing {now ? <em className="wall-source" data-source={video ? 'youtube' : now.source}>{BADGE[now.source]}</em> : null}</h2>
      {now ? (
        <>
          <button type="button" className="wall-now-what" data-video={video} aria-label={video ? `Open ${now.title}` : `Open Music: ${now.title}`} onClick={() => (video ? onWatch() : onMusic())}>
            <span className="wall-now-art">{art ? <img src={art} alt="" /> : <i aria-hidden="true">♪</i>}</span>
            <span className="wall-now-words"><b>{now.title}</b><span>{now.by}</span></span>
          </button>
          <Progress position={now.position} duration={now.duration} playing={now.playing} />
          <div className="wall-now-keys">
            {video
              ? <><Key label={now.playing ? 'Pause' : 'Play'} onPress={() => onPress('toggle')}>{now.playing ? PAUSE : PLAY}</Key><button type="button" className="wall-btn wall-btn-primary" onClick={() => onWatch()}>Open player</button></>
              : <><Key label="Previous song" onPress={() => onPress('previous')}>{PREVIOUS}</Key><Key label={now.playing ? 'Pause' : 'Play'} primary onPress={() => onPress('toggle')}>{now.playing ? PAUSE : PLAY}</Key></>}
            <Key label={video ? 'Next video' : 'Next song'} onPress={() => onPress('next')}>{NEXT}</Key>
          </div>
        </>
      ) : (
        <>
          <div className="wall-now-none">
            <b>Nothing playing</b>
            <span>{sent[0] ? `Waiting from a phone: ${sent[0].title}` : 'Play from Spotify on your phone, or pick something here.'}</span>
          </div>
          <div className="wall-now-keys">
            <button type="button" className="wall-btn" onClick={onMusic}>Music</button>
            {sent[0] ? <button type="button" className="wall-btn wall-btn-primary" onClick={() => onWatch(sent[0]!.id)}>Play video</button> : null}
            <button type="button" className="wall-btn" onClick={() => onWatch()}>Find a video</button>
          </div>
        </>
      )}
    </section>
  );
}

function Key({ label, primary = false, onPress, children }: { label: string; primary?: boolean; onPress: () => void; children: ReactNode }) {
  return <button type="button" className={`wall-btn wall-key${primary ? ' wall-btn-primary' : ''}`} aria-label={label} onClick={onPress}>{children}</button>;
}

/** How far it is, moved on each second between the player's own answers. */
export function Progress({ position, duration, playing }: { position: number | null; duration: number | null; playing: boolean }) {
  const [at, setAt] = useState(position ?? 0);
  useEffect(() => {
    if (position === null) return;
    setAt(position);
    if (!playing) return;
    const from = Date.now();
    const id = window.setInterval(() => setAt(position + (Date.now() - from) / 1000), 1000);
    return () => window.clearInterval(id);
  }, [position, playing]);
  if (position === null || !duration) return <div className="wall-progress" />;
  const shown = Math.min(at, duration);
  return (
    <div className="wall-progress">
      <i aria-hidden="true"><s style={{ transform: `scaleX(${shown / duration})` }} /></i>
      <span>{clock(shown)}</span><span>{clock(duration)}</span>
    </div>
  );
}

const svg = (d: string) => <svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>;
export const PLAY = svg('M8 5.5v13l10-6.5z');
export const PAUSE = svg('M7 5h3.6v14H7zM13.4 5H17v14h-3.6z');
export const NEXT = svg('M6 5.5v13l9-6.5zM16 5.5h2.6v13H16z');
export const PREVIOUS = svg('M18 5.5v13L9 12zM5.4 5.5H8v13H5.4z');
