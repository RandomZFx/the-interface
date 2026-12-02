import type { WatchState } from '../../api.ts';

export function watchThumb(videoId: string): string {
  return `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/mqdefault.jpg`;
}

/**
 * WATCH on the home board: what is playing (or first in the queue), who sent
 * it, and a big button that opens it full screen. With nothing queued it says
 * how to send one from a phone.
 */
export function WatchCard({ watch, onOpen }: { watch: WatchState | null | undefined; onOpen: () => void }) {
  const current = watch?.player.current ?? null;
  const shown = current ?? watch?.queue[0] ?? null;
  const upNext = current ? watch?.queue[0] : watch?.queue[1];
  const queued = watch?.queue.length ?? 0;
  const label = watch?.player.status === 'playing' ? 'Playing' : watch?.player.status === 'paused' ? 'Paused' : queued ? `${queued} in queue` : '';
  return (
    <section className="wall-card wall-watch" data-wall-card="watch" aria-label="Watch">
      <h2 className="wall-label">Watch {label ? <em>{label}</em> : null}</h2>
      {shown ? (
        <>
          <div className="wall-watch-now">
            <span className="wall-watch-thumb"><img src={watchThumb(shown.video_id)} alt="" /></span>
            <span className="wall-watch-words">
              <span className="wall-watch-badge">YouTube</span>
              <b>{shown.title}</b>
              <span>{shown.added_by ? `Sent by ${shown.added_by}` : shown.channel ?? ''}</span>
            </span>
          </div>
          <div className="wall-watch-foot">
            <button type="button" className="wall-btn wall-btn-primary" onClick={onOpen}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10-6.5z" /></svg>
              {current ? 'Open player' : 'Play on screen'}
            </button>
            {upNext ? <span className="wall-watch-next">Up next: {upNext.title}</span> : null}
          </div>
        </>
      ) : (
        <div className="wall-watch-empty">
          <b>Nothing queued</b>
          <span>Open the family portal on your phone and paste a YouTube link under Watch.</span>
        </div>
      )}
    </section>
  );
}
