/**
 * The kitchen wall's minute report (client/src/wall/report.ts): how the Pi is
 * doing, kept in memory only. It is a live reading, not household content, so
 * nothing is written to SQLite and a restart simply waits for the next minute.
 */

type Report = { received_at: string; helper: unknown; page: unknown };
let last: Report | null = null;

/** Bounded copy of untrusted JSON: short strings, small arrays, shallow depth. */
export function tidy(v: unknown, depth = 0): unknown {
  if (v === null || typeof v === 'boolean') return v;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string') return v.slice(0, 160);
  if (depth >= 5) return null;
  if (Array.isArray(v)) return v.slice(0, 20).map((x) => tidy(x, depth + 1));
  if (typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>).slice(0, 40)) {
      if (/^[a-z_][a-z0-9_]{0,40}$/i.test(k)) out[k] = tidy(x, depth + 1);
    }
    return out;
  }
  return null;
}

export function saveWallReport(body: { helper?: unknown; page?: unknown }, at = new Date()): void {
  last = { received_at: at.toISOString(), helper: tidy(body.helper ?? null), page: tidy(body.page ?? null) };
}

/** Online means a report arrived in the last 3 minutes. */
export function wallStatus(at = new Date()): { online: boolean; last_seen: string | null; seconds_since: number | null; helper: unknown; page: unknown } {
  if (!last) return { online: false, last_seen: null, seconds_since: null, helper: null, page: null };
  const seconds = Math.round((at.getTime() - Date.parse(last.received_at)) / 1000);
  return { online: seconds < 180, last_seen: last.received_at, seconds_since: seconds, helper: last.helper, page: last.page };
}

export function resetWallReport(): void {
  last = null;
}
