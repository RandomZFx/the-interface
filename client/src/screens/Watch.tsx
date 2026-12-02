import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, type WatchAction, type WatchItem, type WatchState } from '../api.ts';
import { watchThumb } from '../wall/home/WatchCard.tsx';
import { Masthead } from '../ui.tsx';
import './watch.css';

/** A link handed over by a phone's Share sheet (?url= or ?text=), so sharing from the YouTube app lands here ready to send. */
function sharedLink(): string {
  if (typeof location === 'undefined') return '';
  const params = new URLSearchParams(location.search);
  return params.get('url') ?? params.get('text') ?? '';
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : 'The house did not answer. Try again.';
}

/**
 * WATCH in the family portal: send a YouTube video to the kitchen wall and
 * steer it from here. Play now puts it on the wall straight away; Add to queue
 * plays it after what is on. The wall follows within a couple of seconds.
 */
export function Watch() {
  const [state, setState] = useState<WatchState | null>(null);
  const [link, setLink] = useState(sharedLink);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  const refresh = useCallback(async () => {
    try { setState(await api.watchState()); } catch (error) { setNotice(message(error)); }
  }, []);
  useEffect(() => {
    void refresh();
    const id = window.setInterval(refresh, 5000);
    return () => window.clearInterval(id);
  }, [refresh]);

  const run = async (work: () => Promise<WatchState>, done?: string) => {
    setBusy(true);
    try { setState(await work()); setNotice(done ?? ''); return true; }
    catch (error) { setNotice(message(error)); return false; }
    finally { setBusy(false); }
  };
  const send = (play: boolean) => async (event?: FormEvent) => {
    event?.preventDefault();
    if (!link.trim()) { setNotice('Paste a YouTube link first.'); return; }
    if (await run(() => api.watchAdd(link.trim(), play), play ? 'Playing on the wall.' : 'Added to the queue.')) setLink('');
  };
  const control = (action: WatchAction, id?: string) => () => void run(() => api.watchControl(action, id));

  const current = state?.player.current ?? null;
  const status = state?.player.status ?? 'idle';
  // The newest played video, if YouTube refused it: said at the top until another plays.
  const refused = !current && state?.recent[0]?.problem ? state.recent[0] : null;
  return (
    <main className="watch-screen">
      <Masthead title="Watch" sub="YouTube on the kitchen screen" />

      <form className="watch-card watch-send" onSubmit={send(true)}>
        <label htmlFor="watch-link">YouTube link</label>
        <input
          id="watch-link"
          type="url"
          inputMode="url"
          autoComplete="off"
          placeholder="youtube.com/watch?v=… or youtu.be/…"
          value={link}
          onChange={(event) => setLink(event.target.value)}
        />
        <div className="watch-actions">
          <button type="submit" className="watch-button watch-primary" disabled={busy}>Play now</button>
          <button type="button" className="watch-button" disabled={busy} onClick={() => void send(false)()}>Add to queue</button>
        </div>
        {notice ? <p className="watch-notice" role="status">{notice}</p> : null}
      </form>

      {refused ? (
        <section className="watch-card watch-refused" role="alert">
          <h2>Couldn&rsquo;t play on the wall</h2>
          <VideoRow item={refused} />
        </section>
      ) : null}

      <section className="watch-card">
        <h2>On the wall</h2>
        {current ? (
          <>
            <VideoRow item={current} />
            <div className="watch-actions">
              {status === 'paused'
                ? <button type="button" className="watch-button watch-primary" disabled={busy} onClick={control('resume')}>Play</button>
                : <button type="button" className="watch-button watch-primary" disabled={busy} onClick={control('pause')}>Pause</button>}
              <button type="button" className="watch-button" disabled={busy} onClick={control('next')}>Next</button>
              <button type="button" className="watch-button watch-danger" disabled={busy} onClick={control('stop')}>Stop</button>
            </div>
          </>
        ) : <p className="watch-empty">Nothing is playing.</p>}
      </section>

      <section className="watch-card">
        <h2>Up next <span>{state?.queue.length ?? 0}</span></h2>
        {state?.queue.length ? (
          <ul className="watch-list">
            {state.queue.map((item) => (
              <li key={item.id}>
                <VideoRow item={item} />
                <div className="watch-row-actions">
                  <button type="button" className="watch-button watch-small" disabled={busy} onClick={control('play', item.id)}>Play</button>
                  <button type="button" className="watch-button watch-small" disabled={busy} onClick={() => void run(() => api.watchRemove(item.id))}>Remove</button>
                </div>
              </li>
            ))}
          </ul>
        ) : <p className="watch-empty">The queue is empty.</p>}
      </section>

      {state?.recent.length ? (
        <section className="watch-card">
          <h2>Recently played</h2>
          <ul className="watch-list">
            {state.recent.map((item) => (
              <li key={item.id}>
                <VideoRow item={item} />
                <div className="watch-row-actions">
                  <button type="button" className="watch-button watch-small" disabled={busy} onClick={control('play', item.id)}>Play again</button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </main>
  );
}

function VideoRow({ item }: { item: WatchItem }) {
  return (
    <div className="watch-video">
      <img src={watchThumb(item.video_id)} alt="" loading="lazy" />
      <div>
        <b>{item.title}</b>
        <span>{[item.channel, item.added_by ? `sent by ${item.added_by}` : null].filter(Boolean).join(' · ')}</span>
        {item.problem ? <em className="watch-problem">{item.problem}</em> : null}
      </div>
    </div>
  );
}
