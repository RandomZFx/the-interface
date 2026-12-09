/**
 * The wall tells The Burrow how the kitchen Pi is doing, once a minute: the Pi
 * helper's /report (uptime, temperature, screen, sound, what is playing). Only
 * a screen with the helper reports, so a phone or iPad showing the wall stays
 * quiet, and the server takes it only from the wall's networks.
 */
import { call } from '../api.ts';
import { HELPER_URL } from './settings/helper.ts';

const EVERY_MS = 60_000;
const pageStarted = Date.now();
let view = 'home';

/** The page the wall is showing, for the report (WallPage sets it). */
export function reportWallView(next: string): void {
  view = next;
}

async function once(): Promise<void> {
  let report: unknown;
  try {
    const res = await fetch(`${HELPER_URL}/report`, { signal: AbortSignal.timeout(20_000) });
    if (!res.ok) return;
    report = await res.json();
  } catch {
    return;
  }
  const page = { uptime_s: Math.round((Date.now() - pageStarted) / 1000), width: innerWidth, height: innerHeight, visible: document.visibilityState === 'visible', view };
  await call('/api/panel/wall/report', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ helper: report, page }) }).catch(() => {});
}

/** Starts the minute report; returns its stop, for a useEffect. */
export function startWallReport(): () => void {
  void once();
  const t = setInterval(() => void once(), EVERY_MS);
  return () => clearInterval(t);
}
