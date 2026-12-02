/**
 * Light/dark scheme by the clock: light from DAY_START to NIGHT_START (house
 * local time), dark otherwise. Painted as data-scheme on <html>; the dark
 * token block in design/tokens.css keys off it. `?scheme=light|dark` pins a
 * scheme for one page load (handy for screenshots and testing).
 */
export const DAY_START_HOUR = 7;
export const NIGHT_START_HOUR = 19;

export type Scheme = 'light' | 'dark';

export function schemeAt(now: Date): Scheme {
  const h = now.getHours();
  return h >= DAY_START_HOUR && h < NIGHT_START_HOUR ? 'light' : 'dark';
}

function pinnedScheme(): Scheme | null {
  if (typeof location === 'undefined') return null;
  const raw = new URLSearchParams(location.search).get('scheme');
  return raw === 'light' || raw === 'dark' ? raw : null;
}

export function paintScheme(now: Date = new Date()): Scheme {
  const scheme = pinnedScheme() ?? schemeAt(now);
  if (typeof document !== 'undefined' && document.documentElement.dataset.scheme !== scheme) {
    document.documentElement.dataset.scheme = scheme;
  }
  return scheme;
}

/** Paint now and re-check once a minute, so the wall flips at 7 AM and 7 PM by itself. */
export function startSchemeClock(): () => void {
  paintScheme();
  const id = setInterval(() => paintScheme(), 60_000);
  return () => clearInterval(id);
}
