import { useCallback, useEffect, useRef, useState } from 'react';
import { WallViewBar } from '../views/WallViewBar.tsx';
import {
  DISPLAY_EVENT,
  bluetoothList,
  helperDo,
  helperStatus,
  stepTime,
  timeWords,
  type HelperDevice,
  type HelperStatus,
} from './helper.ts';
import { MicCard } from './MicCard.tsx';
import './wall-settings.css';

/**
 * SETTINGS on the wall (2026-12): where the sound goes and how loud, Bluetooth
 * speakers and phones, the screen's brightness and overnight sleep, and the
 * microphone Gonzi listens through (MicCard, via the Pi's ears). Every
 * change goes to the Pi's own helper (examples/pi-helper), which answers with
 * the new state; the wall shows only what the helper says is so.
 *
 * Sliders send when the finger lifts (and 300 ms after the last keypress), so a
 * drag is one change, not fifty.
 */
export function WallDeviceSettings({ onHome }: { onHome: () => void }) {
  const [status, setStatus] = useState<HelperStatus | null>(null);
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState('');

  const read = useCallback(async () => {
    const next = await helperStatus();
    if (next) { setStatus(next); setMissing(false); } else setMissing(true);
  }, []);
  useEffect(() => {
    void read();
    // Faster while a Bluetooth scan is running, so found speakers appear as they are heard.
    const id = window.setInterval(read, status?.bluetooth.scanning ? 2000 : 6000);
    return () => window.clearInterval(id);
  }, [read, status?.bluetooth.scanning]);

  const act = async (key: string, path: string, body: Record<string, unknown> = {}) => {
    setBusy(key);
    const answer = await helperDo(path, body);
    setBusy(null);
    if (!answer) { setNote('The kitchen screen’s helper did not answer.'); return; }
    setStatus(answer.status);
    setNote(answer.ok ? '' : answer.message);
    if (path.startsWith('/display')) window.dispatchEvent(new Event(DISPLAY_EVENT));
  };

  if (missing && !status) {
    return (
      <div className="wall-settings">
        <WallViewBar door="settings" onHome={onHome} />
        <div className="wall-set-missing">
          <b>Settings work on the kitchen screen</b>
          <span>This screen has no device helper. Open Settings on the Pi&rsquo;s own display.</span>
        </div>
      </div>
    );
  }
  if (!status) return <div className="wall-settings"><WallViewBar door="settings" onHome={onHome} /></div>;

  const { audio, bluetooth, display, music } = status;
  const devices = bluetoothList(bluetooth.devices);
  return (
    <div className="wall-settings">
      <WallViewBar door="settings" onHome={onHome} />
      {note ? <p className="wall-set-note" role="alert">{note}</p> : null}
      <div className="wall-set-grid">
        <section className="wall-set-card" aria-label="Sound">
          <h2>Sound</h2>
          <p className="wall-set-label">Play sound through</p>
          <div className="wall-set-list">
            {audio.outputs.map((out) => (
              <button
                key={out.id}
                type="button"
                className="wall-set-option"
                aria-pressed={out.default}
                disabled={busy !== null}
                onClick={() => void act(`out-${out.id}`, '/audio/output', { id: out.id })}
              >
                <span className="wall-set-dot" aria-hidden="true" />
                <b>{out.name}</b>
                {out.bluetooth ? <small>Bluetooth</small> : null}
              </button>
            ))}
            {audio.outputs.length === 0 ? <p className="wall-set-hint">No speakers found. Check that the monitor is on, or connect a Bluetooth speaker.</p> : null}
          </div>
          <Slider label="Volume" value={audio.volume ?? 50} onCommit={(level) => void act('volume', '/audio/volume', { level })} />
          <h3>Play music to this screen</h3>
          <ul className="wall-set-music">
            <li data-on={music.spotify}><b>Spotify</b><span>{music.spotify ? `In Spotify, tap the speaker icon and choose “${music.name}”.` : 'Not set up yet on this Pi.'}</span></li>
            <li data-on={music.airplay}><b>AirPlay</b><span>{music.airplay ? `On an iPhone, open AirPlay and choose “${music.name}”.` : 'Not set up yet on this Pi.'}</span></li>
            <li data-on={bluetooth.powered}><b>Bluetooth from a phone</b><span>Turn on &ldquo;Let a phone connect&rdquo; under Bluetooth, then pick this screen on your phone.</span></li>
          </ul>
        </section>

        <section className="wall-set-card" aria-label="Bluetooth">
          <h2>Bluetooth</h2>
          <div className="wall-set-row">
            <Toggle label="Bluetooth" on={bluetooth.powered} disabled={busy !== null} onChange={(on) => void act('bt-power', '/bluetooth/power', { on })} />
          </div>
          {bluetooth.powered ? (
            <>
              <div className="wall-set-row">
                <button type="button" className="wall-btn" disabled={busy !== null || bluetooth.scanning} onClick={() => void act('scan', '/bluetooth/scan')}>
                  {bluetooth.scanning ? 'Looking for speakers…' : 'Find speakers'}
                </button>
                <Toggle label="Let a phone connect" on={bluetooth.discoverable} disabled={busy !== null} onChange={(on) => void act('disc', '/bluetooth/discoverable', { on })} />
              </div>
              <p className="wall-set-hint">Put a speaker in pairing mode, then tap Find speakers.</p>
              <Devices devices={devices} scanning={bluetooth.scanning} busy={busy} act={act} />
            </>
          ) : <p className="wall-set-hint">Turn Bluetooth on to use wireless speakers or play from a phone.</p>}
        </section>

        <section className="wall-set-card" aria-label="Display">
          <h2>Display</h2>
          <Slider
            label={display.hardware_brightness ? 'Brightness' : 'Brightness (dims the screen’s picture)'}
            value={display.hardware_brightness ? display.brightness : display.soft_brightness}
            min={5}
            onCommit={(level) => void act('bright', '/display/brightness', { level })}
          />
          {display.monitor_volume !== null ? (
            <Slider label="Monitor volume" value={display.monitor_volume} onCommit={(level) => void act('mvol', '/display/volume', { level })} />
          ) : null}
          <h3>Screen off at night</h3>
          <Toggle
            label={display.night.enabled ? `Off from ${timeWords(display.night.off)} to ${timeWords(display.night.on)}` : 'Off'}
            on={display.night.enabled}
            disabled={busy !== null}
            onChange={(enabled) => void act('night', '/display/night', { ...display.night, enabled })}
          />
          <div className="wall-set-times">
            <TimeStep label="Turns off" value={display.night.off} onChange={(off) => void act('night', '/display/night', { ...display.night, off })} />
            <TimeStep label="Turns on" value={display.night.on} onChange={(on) => void act('night', '/display/night', { ...display.night, on })} />
          </div>
          <p className="wall-set-hint">At night a touch wakes the screen for 10 minutes.</p>
          <button type="button" className="wall-btn" disabled={busy !== null} onClick={() => void act('off', '/display/screen', { on: false })}>Turn the screen off now</button>
        </section>

        <MicCard />
      </div>
    </div>
  );
}

const PER_PAGE = 4;

/** Nothing scrolls on the wall, so a long list turns its pages. */
function Devices({ devices, scanning, busy, act }: { devices: HelperDevice[]; scanning: boolean; busy: string | null; act: (key: string, path: string, body?: Record<string, unknown>) => Promise<void> }) {
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(devices.length / PER_PAGE));
  const at = Math.min(page, pages - 1);
  if (devices.length === 0) return <p className="wall-set-hint">{scanning ? 'Listening for speakers…' : 'No speakers yet.'}</p>;
  return (
    <div className="wall-set-devices">
      {devices.slice(at * PER_PAGE, (at + 1) * PER_PAGE).map((d) => <Device key={d.mac} device={d} busy={busy} act={act} />)}
      {pages > 1 ? (
        <div className="wall-set-pager">
          <button type="button" className="wall-btn" disabled={at === 0} onClick={() => setPage(at - 1)}>Back</button>
          <span>{at + 1} of {pages}</span>
          <button type="button" className="wall-btn" disabled={at === pages - 1} onClick={() => setPage(at + 1)}>More</button>
        </div>
      ) : null}
    </div>
  );
}

function Device({ device, busy, act }: { device: HelperDevice; busy: string | null; act: (key: string, path: string, body?: Record<string, unknown>) => Promise<void> }) {
  const key = `bt-${device.mac}`;
  return (
    <div className="wall-set-device" data-connected={device.connected}>
      <span className="wall-set-device-name"><b>{device.name}</b><small>{device.phone ? 'Phone · ' : ''}{device.connected ? 'Connected' : device.paired ? 'Paired' : 'New'}</small></span>
      {device.connected
        ? <button type="button" className="wall-btn" disabled={busy !== null} onClick={() => void act(key, '/bluetooth/disconnect', { mac: device.mac })}>Disconnect</button>
        : <button type="button" className="wall-btn wall-btn-primary" disabled={busy !== null} onClick={() => void act(key, '/bluetooth/connect', { mac: device.mac })}>{busy === key ? 'Connecting…' : 'Connect'}</button>}
      {device.paired ? <button type="button" className="wall-btn" disabled={busy !== null} onClick={() => void act(key, '/bluetooth/forget', { mac: device.mac })}>Forget</button> : null}
    </div>
  );
}

function Toggle({ label, on, disabled, onChange }: { label: string; on: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  return (
    <button type="button" className="wall-set-toggle" role="switch" aria-checked={on} disabled={disabled} onClick={() => onChange(!on)}>
      <span className="wall-set-switch" aria-hidden="true"><i /></span>
      <b>{label}</b>
    </button>
  );
}

export function Slider({ label, value, min = 0, onCommit }: { label: string; value: number; min?: number; onCommit: (level: number) => void }) {
  const [shown, setShown] = useState(value);
  const held = useRef(false);
  const timer = useRef<number | null>(null);
  useEffect(() => { if (!held.current) setShown(value); }, [value]);
  const send = (level: number) => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => onCommit(level), 300);
  };
  return (
    <label className="wall-set-slider">
      <span><b>{label}</b><em>{shown}%</em></span>
      <input
        type="range"
        min={min}
        max={100}
        value={shown}
        onPointerDown={() => { held.current = true; }}
        onPointerUp={(e) => { const level = Number(e.currentTarget.value); held.current = false; send(level); }}
        onChange={(e) => { const level = Number(e.currentTarget.value); setShown(level); if (!held.current) send(level); }}
      />
    </label>
  );
}

function TimeStep({ label, value, onChange }: { label: string; value: string; onChange: (next: string) => void }) {
  return (
    <div className="wall-set-time">
      <span>{label}</span>
      <button type="button" className="wall-btn" aria-label={`${label} 30 minutes earlier`} onClick={() => onChange(stepTime(value, -30))}>−</button>
      <b>{timeWords(value)}</b>
      <button type="button" className="wall-btn" aria-label={`${label} 30 minutes later`} onClick={() => onChange(stepTime(value, 30))}>+</button>
    </div>
  );
}
