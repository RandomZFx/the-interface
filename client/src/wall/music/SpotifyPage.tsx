import { useState } from 'react';
import { NEXT, PAUSE, PLAY, PREVIOUS, Progress } from '../home/NowCard.tsx';
import { spotifyCover, spotifyDo, type SpotifyAsk, type SpotifyState } from '../media/media.ts';
import { Slider } from '../settings/WallDeviceSettings.tsx';

/**
 * Spotify on the Music screen: what is playing with every control, what comes
 * next, and the last playlists and albums to play again. Finding something new
 * stays in Spotify's own app, on a phone.
 */
const REPEAT: Record<SpotifyState['repeat'], { next: SpotifyState['repeat']; words: string }> = {
  off: { next: 'context', words: 'Repeat is off' },
  context: { next: 'track', words: 'Repeating all' },
  track: { next: 'off', words: 'Repeating this song' },
};

export function SpotifyPage({ spotify }: { spotify: SpotifyState }) {
  const [problem, setProblem] = useState('');
  const press = (ask: SpotifyAsk) => { void spotifyDo(ask).then(setProblem); };
  const { now, repeat } = spotify;
  const playing = spotify.status === 'playing' || spotify.status === 'buffering';
  return (
    <div className="wall-spotify">
      <section className="wall-spotify-card wall-spotify-now" aria-label="Playing on Spotify">
        <Cover of={now?.cover} />
        <div className="wall-spotify-words">
          <em className="wall-source" data-source="spotify">Spotify</em>
          <b>{now ? now.title : spotify.ready ? 'Nothing playing' : 'Spotify is starting'}</b>
          <span>{now ? now.artist : 'In Spotify on your phone, tap the devices button and pick The Interface.'}</span>
          {now?.from ? <small>From {now.from.kind === 'playlist' ? 'the playlist' : now.from.kind === 'album' ? 'the album' : ''} “{now.from.name}”</small> : null}
          {now ? (
            <>
              <Progress position={now.position / 1000} duration={now.duration / 1000} playing={playing} />
              <div className="wall-spotify-keys">
                <button type="button" className="wall-btn wall-line" aria-label="Shuffle" aria-pressed={spotify.shuffle} onClick={() => press({ do: 'shuffle', on: !spotify.shuffle })}>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h3l9 10h4M4 17h3l3-3.4M13 9.4 16 7h4M18 5l2.500 2L18 9M18 15l2.500 2-2.500 2" /></svg>
                </button>
                <button type="button" className="wall-btn wall-key" aria-label="Previous song" onClick={() => press({ do: 'prev' })}>{PREVIOUS}</button>
                <button type="button" className="wall-btn wall-key wall-btn-primary wall-spotify-play" aria-label={playing ? 'Pause' : 'Play'} onClick={() => press({ do: playing ? 'pause' : 'play' })}>{playing ? PAUSE : PLAY}</button>
                <button type="button" className="wall-btn wall-key" aria-label="Next song" onClick={() => press({ do: 'next' })}>{NEXT}</button>
                <button type="button" className="wall-btn wall-line" aria-label={REPEAT[repeat].words} aria-pressed={repeat !== 'off'} onClick={() => press({ do: 'repeat', mode: REPEAT[repeat].next })}>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 11V9a2 2 0 0 1 2-2h11M16 4.500 18.500 7 16 9.500M19 13v2a2 2 0 0 1-2 2H6M8 19.500 5.500 17 8 14.500" /></svg>
                  {repeat === 'track' ? <i>1</i> : null}
                </button>
              </div>
            </>
          ) : null}
          {spotify.volume !== null && now ? <Slider label="Spotify volume" value={spotify.volume} onCommit={(level) => press({ do: 'volume', level })} /> : null}
          {problem ? <p role="alert">{problem}</p> : null}
        </div>
      </section>
      <div className="wall-spotify-side">
        <section className="wall-spotify-card" aria-label="Up next">
          <h2>Up next</h2>
          {spotify.queue.length ? (
            <ol>{spotify.queue.slice(0, 5).map((song, i) => <li key={`${song.title}-${i}`}><Cover of={song.cover} /><span><b>{song.title}</b><span>{song.artist}</span></span></li>)}</ol>
          ) : <p>Songs you queue in Spotify show here.</p>}
        </section>
        <section className="wall-spotify-card" aria-label="Play again">
          <h2>Play again</h2>
          {spotify.again.length ? (
            <div className="wall-spotify-again">
              {spotify.again.map((one) => <button key={one.uri} type="button" onClick={() => press({ do: 'again', uri: one.uri })}><Cover of={one.cover} /><b>{one.name}</b></button>)}
            </div>
          ) : <p>Playlists and albums you play show here.</p>}
        </section>
      </div>
    </div>
  );
}

function Cover({ of }: { of: string | null | undefined }) {
  const src = spotifyCover(of);
  return <span className="wall-spotify-cover">{src ? <img src={src} alt="" /> : <i aria-hidden="true">♪</i>}</span>;
}
