import { useEffect, useState } from 'react';
import { api, type ListenBrowse, type MusicEntry, type MusicKind } from '../../api.ts';
import { Icon } from '../../icons.tsx';
import { Keyboard } from '../kit/Keyboard.tsx';
import { WallViewBar } from '../views/WallViewBar.tsx';
import { coverSrc, listenControl, listenPlay, useListenState } from './ListenPlayer.tsx';
import { useMedia } from '../media/media.ts';
import { SpotifyPage } from './SpotifyPage.tsx';
import './wall-music.css';

/**
 * MUSIC on the wall (2026-12): Spotify on the Pi (SpotifyPage.tsx), and the house's own Jellyfin music. Albums, artists or
 * songs a page at a time (nothing scrolls), a search typed on the wall's own
 * keyboard, an album's or artist's songs, and what is playing with big
 * controls. Playback is the wall page's one player (ListenPlayer.tsx), so it
 * carries on after this screen closes.
 */
const PER_PAGE = 12;
const KINDS: { id: MusicKind; label: string }[] = [{ id: 'album', label: 'Albums' }, { id: 'artist', label: 'Artists' }, { id: 'song', label: 'Songs' }];

const PAGES = [{ id: 'spotify', label: 'Spotify' }, { id: 'library', label: 'Your library' }] as const;

export function WallMusic({ onHome }: { onHome: () => void }) {
  const media = useMedia();
  const own = useListenState()?.player.status === 'playing';
  const [chosen, setChosen] = useState<string | null>(null);
  // Only the Pi has Spotify; any other screen goes straight to the library.
  const page = !media ? 'library' : chosen ?? (own ? 'library' : 'spotify');
  return (
    <div className="wall-listen">
      <WallViewBar door="music" onHome={onHome} pages={media ? PAGES : []} page={page} onPage={setChosen} />
      {media && page === 'spotify' ? <SpotifyPage spotify={media.spotify} /> : <Library />}
    </div>
  );
}

function Library() {
  const state = useListenState();
  const [kind, setKind] = useState<MusicKind>('album');
  const [query, setQuery] = useState('');
  const [typing, setTyping] = useState(false);
  const [draft, setDraft] = useState('');
  const [page, setPage] = useState(0);
  const [found, setFound] = useState<ListenBrowse | null>(null);
  const [open, setOpen] = useState<MusicEntry | null>(null);
  const [songs, setSongs] = useState<MusicEntry[] | null>(null);

  useEffect(() => {
    let live = true;
    setFound(null);
    api.panelListenBrowse(kind, query, page * PER_PAGE).then((answer) => { if (live) setFound({ ...answer, items: answer.items.slice(0, PER_PAGE) }); }).catch(() => undefined);
    return () => { live = false; };
  }, [kind, query, page]);
  useEffect(() => {
    if (!open || open.kind === 'song') { setSongs(null); return; }
    let live = true;
    api.panelListenTracks(open.kind === 'album' ? { album: open.id } : { artist: open.id }).then((answer) => { if (live) setSongs(answer.songs); }).catch(() => setSongs([]));
    return () => { live = false; };
  }, [open]);

  const choose = (entry: MusicEntry, index: number) => {
    if (entry.kind === 'song') void listenPlay({ songs: (found?.items ?? []).filter((e) => e.kind === 'song'), start: index });
    else setOpen(entry);
  };

  const pages = Math.max(1, Math.ceil((found?.total ?? 0) / PER_PAGE));
  const current = state?.player.current ?? null;
  const status = state?.player.status ?? 'idle';
  const position = state?.player.position ?? null;
  return (
    <>
      <div className="wall-listen-body">
        <section className="wall-listen-browse" aria-label="Your music">
          {open ? (
            <>
              <div className="wall-listen-head">
                <button type="button" className="wall-btn" onClick={() => setOpen(null)}>‹ Back</button>
                <div className="wall-listen-title"><b>{open.name}</b><span>{open.kind === 'album' ? open.by : 'Artist'}</span></div>
                <button type="button" className="wall-btn wall-btn-primary" disabled={!songs?.length} onClick={() => void listenPlay(open.kind === 'album' ? { album: open.id } : { artist: open.id })}>▶ Play all</button>
              </div>
              <ol className="wall-listen-tracks">
                {(songs ?? []).slice(0, 11).map((song, index) => (
                  <li key={song.id}>
                    <button type="button" onClick={() => void listenPlay(open.kind === 'album' ? { album: open.id, start: index } : { artist: open.id, start: index })}>
                      <span className="wall-listen-n">{index + 1}</span><b>{song.name}</b><em>{clock(song.seconds)}</em>
                    </button>
                  </li>
                ))}
                {songs && songs.length > 11 ? <li className="wall-listen-more">+{songs.length - 11} more · Play all plays every song</li> : null}
                {songs?.length === 0 ? <li className="wall-listen-more">No songs here.</li> : null}
              </ol>
            </>
          ) : (
            <>
              <div className="wall-listen-head">
                <div className="wall-listen-kinds" role="tablist">
                  {KINDS.map((one) => (
                    <button key={one.id} type="button" role="tab" aria-selected={kind === one.id} className="wall-listen-kind" onClick={() => { setKind(one.id); setPage(0); }}>{one.label}</button>
                  ))}
                </div>
                <button type="button" className="wall-btn" onClick={() => { setDraft(query); setTyping(true); }}>{query ? `“${query}” ×` : 'Search'}</button>
              </div>
              {found && !found.connected ? <Empty title="Music isn’t connected yet" line="Add the Jellyfin key once on the server; then your music shows here." />
                : found?.problem ? <Empty title="Jellyfin didn’t answer" line={found.problem} />
                : found && found.items.length === 0 ? <Empty title={query ? 'Nothing matches' : 'No music yet'} line={query ? 'Try other words.' : 'Add music files to the Music folder on the home server; Jellyfin finds them.'} />
                : (
                  <div className={`wall-listen-grid wall-listen-grid-${kind}`}>
                    {(found?.items ?? []).map((entry, index) => (
                      <button key={entry.id} type="button" className="wall-listen-tile" onClick={() => choose(entry, index)}>
                        <span className="wall-listen-cover">{coverSrc(entry.art) ? <img src={coverSrc(entry.art)!} alt="" loading="lazy" /> : <i aria-hidden="true">♪</i>}</span>
                        <b>{entry.name}</b>
                        <span>{entry.kind === 'album' ? entry.by : entry.kind === 'song' ? `${entry.by}${entry.album ? ` · ${entry.album}` : ''}` : ''}</span>
                      </button>
                    ))}
                  </div>
                )}
              {pages > 1 ? (
                <div className="wall-listen-pager">
                  <button type="button" className="wall-btn" disabled={page === 0} onClick={() => setPage(page - 1)}>‹ Previous</button>
                  <span>Page {page + 1} of {pages}</span>
                  <button type="button" className="wall-btn" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Next ›</button>
                </div>
              ) : null}
            </>
          )}
        </section>

        <section className="wall-listen-now" aria-label="Now playing">
          <span className="wall-listen-art">{current && coverSrc(current.art) ? <img src={coverSrc(current.art)!} alt="" /> : <i aria-hidden="true">♪</i>}</span>
          <b className="wall-listen-song">{current ? current.name : 'Nothing playing'}</b>
          <span className="wall-listen-by">{current ? current.by : 'Pick an album, an artist or a song.'}</span>
          <div className="wall-listen-controls">
            <button type="button" className="wall-btn" aria-label="Previous song" disabled={!current} onClick={() => void listenControl('previous')}><Icon name="previous" /></button>
            {status === 'playing'
              ? <button type="button" className="wall-btn wall-btn-primary wall-listen-big" aria-label="Pause" onClick={() => void listenControl('pause')}><Icon name="paused" /></button>
              : <button type="button" className="wall-btn wall-btn-primary wall-listen-big" aria-label="Play" disabled={!current} onClick={() => void listenControl('resume')}><Icon name="play" /></button>}
            <button type="button" className="wall-btn" aria-label="Next song" disabled={!current} onClick={() => void listenControl('next')}><Icon name="skip" /></button>
            <button type="button" className="wall-btn" aria-label="Stop" disabled={!current} onClick={() => void listenControl('stop')}><Icon name="halt" /></button>
          </div>
          {state && position !== null && state.queue.length > position + 1 ? (
            <ol className="wall-listen-queue" aria-label="Up next">
              {state.queue.slice(position + 1, position + 5).map((song, i) => (
                <li key={`${song.id}-${i}`}><button type="button" onClick={() => void listenControl('jump', position + 1 + i)}><b>{song.name}</b><span>{song.by}</span></button></li>
              ))}
            </ol>
          ) : null}
        </section>
      </div>

      {typing ? (
        <div className="wall-listen-search" role="dialog" aria-label="Search music">
          <div className="wall-listen-search-card">
            <div className="wall-listen-search-field"><b>{draft || 'Type to search'}</b></div>
            <Keyboard value={draft} onChange={setDraft} label="Search music" />
            <div className="wall-listen-search-actions">
              <button type="button" className="wall-btn" onClick={() => { setTyping(false); setQuery(''); setPage(0); }}>Clear</button>
              <button type="button" className="wall-btn" onClick={() => setTyping(false)}>Cancel</button>
              <button type="button" className="wall-btn wall-btn-primary" onClick={() => { setTyping(false); setQuery(draft.trim()); setPage(0); }}>Search</button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

function Empty({ title, line }: { title: string; line: string }) {
  return <div className="wall-listen-empty"><b>{title}</b><span>{line}</span></div>;
}

function clock(seconds?: number | null): string {
  if (!seconds) return '';
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
