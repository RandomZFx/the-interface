import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, type ListenBrowse, type ListenState, type MusicEntry, type MusicKind } from '../api.ts';
import { Masthead } from '../ui.tsx';
import './listen.css';

const KINDS: { id: MusicKind; label: string }[] = [{ id: 'album', label: 'Albums' }, { id: 'artist', label: 'Artists' }, { id: 'song', label: 'Songs' }];
const cover = (id: string | null) => (id ? `/api/m/listen/cover/${id}` : null);
const message = (e: unknown) => (e instanceof Error ? e.message : 'The house did not answer.');

/**
 * MUSIC in the family portal (2026-12): find something in the family's
 * Jellyfin library and play it on the kitchen wall, then steer it from here.
 */
export function Listen() {
  const [state, setState] = useState<ListenState | null>(null);
  const [kind, setKind] = useState<MusicKind>('album');
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<ListenBrowse | null>(null);
  const [open, setOpen] = useState<MusicEntry | null>(null);
  const [songs, setSongs] = useState<MusicEntry[] | null>(null);
  const [notice, setNotice] = useState('');

  const refresh = useCallback(async () => { try { setState(await api.listenState()); } catch { /* next time */ } }, []);
  useEffect(() => { void refresh(); const id = window.setInterval(refresh, 5000); return () => window.clearInterval(id); }, [refresh]);
  useEffect(() => {
    let live = true;
    setFound(null);
    api.listenBrowse(kind, query).then((a) => { if (live) setFound(a); }).catch((e) => setNotice(message(e)));
    return () => { live = false; };
  }, [kind, query]);
  useEffect(() => {
    if (!open || open.kind === 'song') { setSongs(null); return; }
    let live = true;
    api.listenTracks(open.kind === 'album' ? { album: open.id } : { artist: open.id }).then((a) => { if (live) setSongs(a.songs); }).catch((e) => setNotice(message(e)));
    return () => { live = false; };
  }, [open]);

  const run = async (work: () => Promise<ListenState>, done = '') => {
    try { setState(await work()); setNotice(done); } catch (e) { setNotice(message(e)); }
  };
  const search = (event: FormEvent) => { event.preventDefault(); setOpen(null); setQuery(q.trim()); };
  const current = state?.player.current ?? null;
  const status = state?.player.status ?? 'idle';

  return (
    <main className="listen-screen">
      <Masthead title="Music" sub="Your Jellyfin library, on the kitchen screen" />

      {current ? (
        <section className="listen-card listen-now">
          <Row entry={current} />
          <div className="listen-actions">
            <button type="button" className="listen-button" onClick={() => void run(() => api.listenControl('previous'))}>Previous</button>
            {status === 'playing'
              ? <button type="button" className="listen-button listen-primary" onClick={() => void run(() => api.listenControl('pause'))}>Pause</button>
              : <button type="button" className="listen-button listen-primary" onClick={() => void run(() => api.listenControl('resume'))}>Play</button>}
            <button type="button" className="listen-button" onClick={() => void run(() => api.listenControl('next'))}>Next</button>
            <button type="button" className="listen-button" onClick={() => void run(() => api.listenControl('stop'))}>Stop</button>
          </div>
        </section>
      ) : null}

      <form className="listen-card listen-search" onSubmit={search}>
        <input type="search" placeholder="Search your music" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search your music" />
        <div className="listen-kinds" role="tablist">
          {KINDS.map((one) => (
            <button key={one.id} type="button" role="tab" aria-selected={kind === one.id} onClick={() => { setKind(one.id); setOpen(null); }}>{one.label}</button>
          ))}
        </div>
        {notice ? <p className="listen-notice" role="status">{notice}</p> : null}
      </form>

      {open ? (
        <section className="listen-card">
          <div className="listen-open-head">
            <button type="button" className="listen-button" onClick={() => setOpen(null)}>‹ Back</button>
            <button type="button" className="listen-button listen-primary" disabled={!songs?.length} onClick={() => void run(() => api.listenPlay(open.kind === 'album' ? { album: open.id } : { artist: open.id }), 'Playing on the wall.')}>Play all on the wall</button>
          </div>
          <Row entry={open} />
          <ol className="listen-list">
            {(songs ?? []).map((song, index) => (
              <li key={song.id}>
                <button type="button" onClick={() => void run(() => api.listenPlay(open.kind === 'album' ? { album: open.id, start: index } : { artist: open.id, start: index }), 'Playing on the wall.')}>
                  <Row entry={song} />
                </button>
              </li>
            ))}
          </ol>
        </section>
      ) : (
        <section className="listen-card">
          {found && !found.connected ? <p className="listen-empty">Music isn&rsquo;t connected to Jellyfin yet. Add the Jellyfin key once on the server.</p>
            : found?.problem ? <p className="listen-empty">{found.problem}</p>
            : found && !found.items.length ? <p className="listen-empty">{query ? 'Nothing matches.' : 'No music yet. Add files to the Music folder on the home server.'}</p>
            : (
              <ol className="listen-list">
                {(found?.items ?? []).map((entry, index) => (
                  <li key={entry.id}>
                    <button type="button" onClick={() => entry.kind === 'song'
                      ? void run(() => api.listenPlay({ songs: found!.items.filter((e) => e.kind === 'song'), start: index }), 'Playing on the wall.')
                      : setOpen(entry)}>
                      <Row entry={entry} />
                    </button>
                  </li>
                ))}
              </ol>
            )}
        </section>
      )}
    </main>
  );
}

function Row({ entry }: { entry: MusicEntry }) {
  const src = cover(entry.art);
  return (
    <span className="listen-row">
      {src ? <img src={src} alt="" loading="lazy" /> : <i aria-hidden="true">♪</i>}
      <span><b>{entry.name}</b><small>{entry.kind === 'artist' ? 'Artist' : [entry.by, entry.kind === 'song' ? entry.album : entry.year].filter(Boolean).join(' · ')}</small></span>
    </span>
  );
}
