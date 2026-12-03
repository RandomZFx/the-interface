/**
 * The chore timer's saved history (Zone Mode). The feature itself was removed in
 * 2026-12; its tables stay, so this is only what carries them through an export
 * and a restore.
 */
import type { DB } from '../../db.ts';

const ZONE_CUES = ['start', 'finished', 'fifteen', 'five', 'one', 'sweep', 'buzzer', 'extend', 'stop', 'restart'] as const;
const HOUSE_CUES = [...ZONE_CUES, 'lock', 'unlock'] as const;
const ZONE_LOCK_REASONS = ['swept', 'all_done', 'stopped', 'parent', 'superseded'] as const;

const PLACEHOLDER = /\{([^}]*)\}/g;
function validLine(value: unknown): value is string {
  if (typeof value !== 'string' || !value.trim() || value.length > 400) return false;
  return [...value.matchAll(PLACEHOLDER)].every(m => ['name', 'minutes', 'open'].includes(m[1]!));
}

type ZoneSessionRow = {
  id: string; day: string; part: string; minutes: number; music: string | null; round: number;
  started_at: string; ends_at: string; started_by: string | null; started_label: string; via: string;
  ended_at: string | null; outcome: string | null; ended_by: string | null; ended_label: string | null;
  ended_via: string | null; house_lights: string; house_voice: string; house_music: string;
  /** The house lock (F6): null when this session never took it. */
  lock_state: 'locked' | 'lifted' | null; locked_at: string | null; lock_lifted_at: string | null;
  lock_reason: string | null; lock_lifted_by: string | null; lock_lifted_label: string | null;
};
type GirlRow = { session_id: string; user_id: string; finished_at: string | null };

export const ZONE_EXPORT_PATH = 'tasks/zone-mode.json';
const SESSION_KEYS = ['id', 'day', 'part', 'minutes', 'music', 'round', 'started_at', 'ends_at', 'started_by', 'started_label', 'via',
  'ended_at', 'outcome', 'ended_by', 'ended_label', 'ended_via', 'house', 'girls', 'moments'];

/** Written only once Zone Mode holds something, so a house that never used it exports as before. */
export function exportZone(db: DB, name: (id: string) => string): { path: string; content: string } | null {
  const settings = db.query<{ minutes: number; music: string | null; lines: string; updated_at: string }, []>('SELECT minutes,music,lines,updated_at FROM tasks_zone_settings WHERE id=1').get();
  const sessions = db.query<ZoneSessionRow, []>('SELECT * FROM tasks_zone_sessions ORDER BY started_at,id').all();
  if (!settings && !sessions.length) return null;
  const data = {
    settings: settings ? { minutes: settings.minutes, music: settings.music, lines: JSON.parse(settings.lines), updated_at: settings.updated_at } : null,
    sessions: sessions.map(s => ({
      id: s.id, day: s.day, part: s.part, minutes: s.minutes, music: s.music, round: s.round,
      started_at: s.started_at, ends_at: s.ends_at, started_by: s.started_by ? name(s.started_by) : null, started_label: s.started_label, via: s.via,
      ended_at: s.ended_at, outcome: s.outcome, ended_by: s.ended_by ? name(s.ended_by) : null, ended_label: s.ended_label, ended_via: s.ended_via,
      house: { lights: s.house_lights, voice: s.house_voice, music: s.house_music },
      girls: db.query<GirlRow, [string]>('SELECT * FROM tasks_zone_girls WHERE session_id=? ORDER BY user_id').all(s.id)
        .map(g => ({ user: name(g.user_id), finished_at: g.finished_at })).sort((a, b) => a.user.localeCompare(b.user)),
      moments: db.query<{ key: string; cue: string; due_at: string; result: string }, [string]>('SELECT key,cue,due_at,result FROM tasks_zone_moments WHERE session_id=? ORDER BY key').all(s.id),
      // Only a session that took the house lock carries one, so older exports stay byte-identical.
      ...(s.lock_state ? { lock: {
        state: s.lock_state, locked_at: s.locked_at, lifted_at: s.lock_lifted_at, reason: s.lock_reason,
        lifted_by: s.lock_lifted_by ? name(s.lock_lifted_by) : null, lifted_label: s.lock_lifted_label,
      } } : {}),
    })),
  };
  return { path: ZONE_EXPORT_PATH, content: JSON.stringify(data, null, 2) + '\n' };
}

/** The reader of `exportZone`. Throws naming the file on anything malformed. */
export function restoreZone(db: DB, content: string, person: (value: unknown) => string | null | undefined, hasId: (id: string) => boolean): void {
  const fail = (): never => { throw new Error(`${ZONE_EXPORT_PATH}: malformed row`); };
  const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
  const keys = (v: Record<string, unknown>, want: string[]) => Object.keys(v).sort().join() === [...want].sort().join();
  const isoish = (v: unknown): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v));
  const str = (v: unknown, max: number): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;
  const one = <T extends string>(v: unknown, set: readonly T[]): v is T => typeof v === 'string' && (set as readonly string[]).includes(v);
  const who = (v: unknown): string | null => {
    if (v === null) return null;
    const id = person(v);
    if (!id || !hasId(id)) fail();
    return id!;
  };
  let data: unknown;
  try { data = JSON.parse(content); } catch { throw new Error(`${ZONE_EXPORT_PATH} must contain valid JSON`); }
  if (!obj(data) || !keys(data, ['settings', 'sessions']) || !Array.isArray(data.sessions)) fail();
  const root = data as { settings: unknown; sessions: unknown[] };
  if (root.settings !== null) {
    const st = root.settings;
    if (!obj(st) || !keys(st, ['minutes', 'music', 'lines', 'updated_at']) || !Number.isInteger(st.minutes) || Number(st.minutes) < 5 || Number(st.minutes) > 120
      || !(st.music === null || str(st.music, 500)) || !isoish(st.updated_at) || !obj(st.lines)
      || Object.entries(st.lines).some(([k, v]) => !(ZONE_CUES as readonly string[]).includes(k) || !validLine(v))) fail();
    const s = st as { minutes: number; music: string | null; lines: Record<string, string>; updated_at: string };
    db.query('INSERT INTO tasks_zone_settings(id,minutes,music,lines,updated_at) VALUES (1,?,?,?,?)').run(s.minutes, s.music, JSON.stringify(s.lines), s.updated_at);
  }
  const parts = ['ok', 'failed', 'off'] as const;
  for (const raw of root.sessions) {
    if (!obj(raw) || !(keys(raw, SESSION_KEYS) || keys(raw, [...SESSION_KEYS, 'lock'])) || !str(raw.id, 100) || typeof raw.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw.day)
      || !one(raw.part, ['morning', 'evening', 'anytime'] as const) || !Number.isInteger(raw.minutes) || Number(raw.minutes) < 5 || Number(raw.minutes) > 120
      || !(raw.music === null || str(raw.music, 500)) || !Number.isInteger(raw.round) || Number(raw.round) < 0
      || !isoish(raw.started_at) || !isoish(raw.ends_at) || !str(raw.started_label, 200) || !one(raw.via, ['home', 'wall', 'voice', 'agent'] as const)
      || !(raw.ended_at === null || isoish(raw.ended_at)) || !(raw.outcome === null || one(raw.outcome, ['swept', 'buzzer', 'stopped'] as const))
      || (raw.ended_at === null) !== (raw.outcome === null)
      || !(raw.ended_label === null || str(raw.ended_label, 200)) || !(raw.ended_via === null || one(raw.ended_via, ['home', 'wall', 'voice', 'agent', 'mark', 'clock'] as const))
      || !obj(raw.house) || !keys(raw.house, ['lights', 'voice', 'music']) || !one(raw.house.lights, parts) || !one(raw.house.voice, parts) || !one(raw.house.music, parts)
      || !Array.isArray(raw.girls) || !Array.isArray(raw.moments)) fail();
    const s = raw as Record<string, unknown> & { house: Record<string, string>; girls: unknown[]; moments: unknown[] };
    // The house lock (F6), present only on a session that took it.
    let lock: { state: string; locked_at: string; lifted_at: string | null; reason: string | null; lifted_by: string | null; lifted_label: string | null } | null = null;
    if ('lock' in s) {
      const l = s.lock;
      if (!obj(l) || !keys(l, ['state', 'locked_at', 'lifted_at', 'reason', 'lifted_by', 'lifted_label']) || !one(l.state, ['locked', 'lifted'] as const) || !isoish(l.locked_at)
        || (l.state === 'locked'
          ? l.lifted_at !== null || l.reason !== null || l.lifted_by !== null || l.lifted_label !== null
          : !isoish(l.lifted_at) || !one(l.reason, ZONE_LOCK_REASONS) || !(l.lifted_label === null || str(l.lifted_label, 200)))) fail();
      const v = l as Record<string, unknown>;
      lock = { state: String(v.state), locked_at: String(v.locked_at), lifted_at: v.lifted_at as string | null, reason: v.reason as string | null,
        lifted_by: who(v.lifted_by), lifted_label: v.lifted_label as string | null };
    }
    db.query(`INSERT INTO tasks_zone_sessions(id,day,part,minutes,music,round,started_at,ends_at,started_by,started_label,via,ended_at,outcome,ended_by,ended_label,ended_via,house_lights,house_voice,house_music,
      lock_state,locked_at,lock_lifted_at,lock_reason,lock_lifted_by,lock_lifted_label)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(String(s.id), String(s.day), String(s.part), Number(s.minutes), s.music as string | null, Number(s.round),
      String(s.started_at), String(s.ends_at), who(s.started_by), String(s.started_label), String(s.via), s.ended_at as string | null, s.outcome as string | null,
      who(s.ended_by), s.ended_label as string | null, s.ended_via as string | null, s.house.lights!, s.house.voice!, s.house.music!,
      lock?.state ?? null, lock?.locked_at ?? null, lock?.lifted_at ?? null, lock?.reason ?? null, lock?.lifted_by ?? null, lock?.lifted_label ?? null);
    for (const g of s.girls) {
      if (!obj(g) || !keys(g, ['user', 'finished_at']) || !(g.finished_at === null || isoish(g.finished_at))) fail();
      const user = who((g as Record<string, unknown>).user);
      if (!user) fail();
      db.query('INSERT INTO tasks_zone_girls(session_id,user_id,finished_at) VALUES (?,?,?)').run(String(s.id), user, (g as Record<string, unknown>).finished_at as string | null);
    }
    for (const m of s.moments) {
      if (!obj(m) || !keys(m, ['key', 'cue', 'due_at', 'result']) || !str(m.key, 200) || !one(m.cue, HOUSE_CUES) || !isoish(m.due_at)
        || !one(m.result, ['pending', 'ok', 'failed', 'off', 'skipped', 'folded'] as const)) fail();
      const row = m as Record<string, unknown>;
      db.query('INSERT INTO tasks_zone_moments(session_id,key,cue,due_at,result) VALUES (?,?,?,?,?)').run(String(s.id), String(row.key), String(row.cue), String(row.due_at), String(row.result));
    }
  }
}
