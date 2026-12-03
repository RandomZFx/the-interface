import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type WatchAction, type WatchState } from '../../api.ts';
import { watchThumb } from '../home/WatchCard.tsx';
import { setWatchActive } from './active.ts';
import { WALL_PREVIEW } from '../preview.ts';
import './wall-watch.css';

/**
 * WATCH, full screen on the wall: the YouTube player filling the stage, with a
 * bar of big controls (Home, Pause/Play, Next) and the queue beside them.
 *
 * The wall follows the server's player (server/modules/watch): it reads it
 * every two seconds, so Play, Pause, Next or Stop sent from a phone reaches the
 * screen within a moment. When a video ends the wall says so, and the server
 * moves to the next one or closes the player; a closed player takes the wall
 * back to the home board.
 */
const POLL_MS = 2000;
/** How long the wall says why a video would not play before it moves on. */
export const REFUSED_SHOW_MS = 6000;

/** YouTube's player error, in words, as the server words it (server/modules/watch problemWords). */
export function refusedWords(code: number): string {
  if (code === 101 || code === 150) return "YouTube won't let this video play outside youtube.com — the uploader blocked it. Try a lyric or audio version.";
  if (code === 100) return 'YouTube says this video was removed or made private.';
  return "YouTube couldn't play this video.";
}

type YTPlayer = {
  loadVideoById: (id: string) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  stopVideo: () => void;
  destroy: () => void;
  getVideoData?: () => { video_id?: string };
};
type YTNamespace = {
  Player: new (el: HTMLElement, options: Record<string, unknown>) => YTPlayer;
  PlayerState: { ENDED: number };
};
declare global {
  interface Window { YT?: YTNamespace; onYouTubeIframeAPIReady?: () => void }
}

let apiLoading: Promise<YTNamespace> | null = null;
function loadYouTube(): Promise<YTNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (apiLoading) return apiLoading;
  apiLoading = new Promise((resolve, reject) => {
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { previous?.(); if (window.YT) resolve(window.YT); };
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.async = true;
    script.onerror = () => { apiLoading = null; reject(new Error('YouTube could not be reached')); };
    document.head.appendChild(script);
  });
  return apiLoading;
}

export function WallWatch({ panelWatch, onHome }: { panelWatch?: WatchState | null; onHome: () => void }) {
  const [state, setState] = useState<WatchState | null>(panelWatch ?? null);
  const [problem, setProblem] = useState('');
  /** A video YouTube refused, said on the wall for a few seconds before the player moves on. */
  const [refused, setRefused] = useState<{ title: string; words: string } | null>(null);
  const currentTitle = useRef('');
  const host = useRef<HTMLDivElement | null>(null);
  const player = useRef<YTPlayer | null>(null);
  const loaded = useRef<string | null>(null);
  const ready = useRef(false);
  const seenSeq = useRef<number>(-1);
  /** Closes by itself only after it has shown a video: opened with nothing up, it waits for one. */
  const wasActive = useRef(false);

  const send = useCallback(async (action: WatchAction, id?: string, code?: number) => {
    try { setState(await api.panelWatchControl(action, id, code)); setProblem(''); }
    catch { setProblem('The wall could not reach the house. Try again in a moment.'); }
  }, []);

  // Read the player every two seconds while this view is up.
  useEffect(() => {
    let live = true;
    const read = async () => {
      try { const next = await api.panelWatchState(); if (live) setState(next); } catch { /* keep the last answer */ }
    };
    void read();
    const id = window.setInterval(read, POLL_MS);
    return () => { live = false; window.clearInterval(id); };
  }, []);

  // Build the player once.
  useEffect(() => {
    let gone = false;
    loadYouTube().then((YT) => {
      if (gone || !host.current) return;
      player.current = new YT.Player(host.current, {
        host: 'https://www.youtube-nocookie.com',
        width: '100%', height: '100%',
        playerVars: { autoplay: 1, ...(WALL_PREVIEW ? { mute: 1 } : {}), playsinline: 1, rel: 0, modestbranding: 1, fs: 0, iv_load_policy: 3 },
        events: {
          onReady: () => { ready.current = true; seenSeq.current = -1; setState((s) => (s ? { ...s } : s)); },
          onStateChange: (event: { data: number }) => { if (event.data === YT.PlayerState.ENDED && !WALL_PREVIEW) void send('ended'); },
          // YouTube refused the video (often the uploader's block on other sites): say so, then go on.
          onError: (event: { data: number }) => {
            const code = event.data;
            setRefused({ title: currentTitle.current, words: refusedWords(code) });
            window.setTimeout(() => { setRefused(null); if (!WALL_PREVIEW) void send('failed', undefined, code); }, REFUSED_SHOW_MS);
          },
        },
      });
    }).catch(() => setProblem('YouTube could not be reached from this screen.'));
    return () => { gone = true; player.current?.destroy(); player.current = null; ready.current = false; loaded.current = null; };
  }, [send]);

  // Follow the server's player.
  const status = state?.player.status ?? 'idle';
  const current = state?.player.current ?? null;
  const seq = state?.player.seq ?? 0;
  currentTitle.current = current?.title ?? '';
  useEffect(() => {
    setWatchActive(status !== 'idle');
    if (status !== 'idle') wasActive.current = true;
    if (state && status === 'idle' && wasActive.current) { onHome(); return; }
    const p = player.current;
    if (!p || !ready.current || !current) return;
    if (loaded.current !== current.video_id) { loaded.current = current.video_id; p.loadVideoById(current.video_id); }
    if (seenSeq.current !== seq) {
      seenSeq.current = seq;
      if (status === 'paused') p.pauseVideo(); else p.playVideo();
    }
  }, [state, status, current, seq, onHome]);
  useEffect(() => () => setWatchActive(false), []);

  const close = () => { void send('stop'); onHome(); };
  const upNext = state?.queue ?? [];
  return (
    <div className="wall-watch-view" data-status={status}>
      <div className="wall-watch-stage">
        <div ref={host} className="wall-watch-player" />
        {refused ? (
          <div className="wall-watch-idle wall-watch-refused" role="alert" data-watch-refused="">
            <b>Can&rsquo;t play {refused.title ? `“${refused.title}”` : 'this video'}</b>
            <span>{refused.words}</span>
          </div>
        ) : null}
        {status === 'idle' ? (
          <div className="wall-watch-idle">
            <b>Nothing is playing</b>
            <span>On your phone, open the family portal, go to Watch and paste a YouTube link. It will start here.</span>
          </div>
        ) : null}
      </div>
      <div className="wall-watch-bar">
        <button type="button" className="wall-btn" onClick={close} aria-label="Close the video and go home">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11l8-7 8 7M6 9.5V20h12V9.5" /></svg>Home
        </button>
        {status === 'paused'
          ? <button type="button" className="wall-btn wall-btn-primary" onClick={() => void send('resume')}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10-6.5z" /></svg>Play</button>
          : <button type="button" className="wall-btn wall-btn-primary" onClick={() => void send('pause')} disabled={status !== 'playing'}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" /></svg>Pause</button>}
        <button type="button" className="wall-btn" onClick={() => void send('next')} disabled={!current}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5.5v13l9-6.5zM16 5h3v14h-3z" /></svg>Next
        </button>
        <div className="wall-watch-title">
          <b>{current?.title ?? 'Starting…'}</b>
          <span>{problem || (current?.added_by ? `Sent by ${current.added_by}` : current?.channel ?? '')}</span>
        </div>
        {upNext.length ? (
          <div className="wall-watch-queue" aria-label="Up next">
            {upNext.slice(0, 3).map((item) => (
              <button key={item.id} type="button" className="wall-watch-q" onClick={() => void send('play', item.id)} aria-label={`Play ${item.title}`}>
                <img src={watchThumb(item.video_id)} alt="" />
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
