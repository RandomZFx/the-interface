import { useCallback, useEffect, useState } from 'react';
import { call } from '../../api.ts';
import { earsDo, earsLevel, earsStatus, type EarsStatus } from './ears.ts';
import { Slider } from './WallDeviceSettings.tsx';

const TEST_SECONDS = 6;

/**
 * The Microphone card in the wall's Settings: which microphone Gonzi listens
 * through, how loud it hears, and a test that shows the level as you talk.
 * Nothing is recorded by the test; the Pi's ears only measure.
 */
export function MicCard() {
  const [ears, setEars] = useState<EarsStatus | null>(null);
  const [missing, setMissing] = useState(false);
  const [gonzi, setGonzi] = useState<boolean | null>(null);
  const [level, setLevel] = useState<number | null>(null);
  const [heard, setHeard] = useState(0);
  const [note, setNote] = useState('');

  const read = useCallback(async () => {
    const next = await earsStatus();
    if (next) { setEars(next); setMissing(false); } else setMissing(true);
  }, []);
  useEffect(() => {
    void read();
    call<{ ready: boolean }>('/api/panel/gonzi').then((r) => setGonzi(r.ready), () => setGonzi(false));
    const id = window.setInterval(read, 8000);
    return () => window.clearInterval(id);
  }, [read]);

  // While testing, read the level often so the bar follows the voice.
  useEffect(() => {
    if (level === null) return;
    const id = window.setInterval(async () => {
      const now = await earsLevel();
      if (!now || now.state !== 'testing') { setLevel(null); return; }
      setLevel(now.level);
      setHeard((h) => Math.max(h, now.level));
    }, 150);
    return () => window.clearInterval(id);
  }, [level === null]); // eslint-disable-line react-hooks/exhaustive-deps

  const choose = async (name: string) => {
    const r = await earsDo('/mic', { name });
    setNote(r?.ok ? '' : r?.error ?? 'The Pi did not answer.');
    await read();
  };
  const test = async () => {
    setHeard(0);
    const r = await earsDo('/test', { seconds: TEST_SECONDS });
    if (r?.ok) setLevel(0); else setNote(r?.error === 'the microphone is busy' ? 'Gonzi is listening right now. Try again in a moment.' : r?.error ?? 'The Pi did not answer.');
  };

  const testing = level !== null;
  return (
    <section className="wall-set-card" aria-label="Microphone">
      <h2>Microphone</h2>
      {missing && !ears ? (
        <p className="wall-set-hint">Gonzi&rsquo;s ears are not installed on this screen. They run on the kitchen Pi.</p>
      ) : !ears ? null : (
        <>
          <p className="wall-set-label">Gonzi listens through</p>
          <div className="wall-set-list">
            {ears.mics.map((m) => (
              <button key={m.name} type="button" className="wall-set-option" aria-pressed={m.name === ears.mic} disabled={testing} onClick={() => void choose(m.name)}>
                <span className="wall-set-dot" aria-hidden="true" />
                <b>{m.label}</b>
                {m.bluetooth ? <small>Bluetooth</small> : null}
              </button>
            ))}
            {ears.mics.length === 0 ? <p className="wall-set-hint">No microphone found. Plug a USB microphone or webcam into the Pi.</p> : null}
          </div>
          {ears.mics.find((m) => m.name === ears.mic)?.bluetooth ? <p className="wall-set-hint">A speaker&rsquo;s microphone turns its music down to phone-call sound while Gonzi listens.</p> : null}
          {ears.mic ? (
            <>
              {ears.gain !== null ? <Slider label="Microphone level" value={ears.gain} onCommit={(lvl) => void earsDo('/gain', { level: lvl }).then(read)} /> : null}
              <div className="wall-set-meter" aria-hidden="true"><span style={{ width: `${Math.min(100, Math.round(Math.sqrt(level ?? 0) * 100))}%` }} /></div>
              <button type="button" className="wall-btn" disabled={testing} onClick={() => void test()}>{testing ? 'Say something…' : 'Test the microphone'}</button>
              {!testing && heard > 0 ? (
                <p className="wall-set-hint">{heard > 0.15 ? 'Heard you clearly.' : heard > 0.05 ? 'Heard you, a little quietly. Raise the level or speak closer.' : 'Heard almost nothing. Check the microphone and its level.'}</p>
              ) : null}
            </>
          ) : null}
        </>
      )}
      {note ? <p className="wall-set-hint" role="alert">{note}</p> : null}
      <p className="wall-set-hint wall-set-foot">{gonzi === null ? '' : gonzi ? 'Gonzi is connected.' : 'Gonzi is not connected to the wall yet.'}</p>
    </section>
  );
}
