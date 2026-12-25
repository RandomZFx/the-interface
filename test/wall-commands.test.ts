/**
 * Agents asking the kitchen wall to do things, and reading what it shows:
 * commands come from a core:write token, only from the fixed list, and only the
 * wall's networks read them back; /api/wall/now is words, read with core:read.
 * Every value here is made up.
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import { mintToken } from '../server/auth.ts';
import { rid } from '../server/lib/ids.ts';
import { seedUsers, userId } from '../server/seed.ts';
import { readWallCommand, resetWallCommands } from '../server/wall-commands.ts';
import { resetWallReport } from '../server/wall-report.ts';
import { wallNow } from '../server/wall-now.ts';

let tmp: string;
const saved = process.env.BURROW_WALL_NETS;
beforeAll(() => { tmp = mkdtempSync(join(tmpdir(), 'burrow-wall-cmd-')); });
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
afterEach(() => {
  resetWallCommands();
  resetWallReport();
  if (saved === undefined) delete process.env.BURROW_WALL_NETS; else process.env.BURROW_WALL_NETS = saved;
});

const WALL_IP = '192.0.2.40';
function freshApp() {
  const app = createApp(join(tmp, `${rid('wall')}.sqlite`));
  seedUsers(app.db);
  return app;
}
async function send(app: ReturnType<typeof createApp>, path: string, init: { method?: string; body?: unknown; bearer?: string; ip?: string } = {}) {
  const headers: Record<string, string> = { host: 'burrow.local' };
  if (init.bearer) headers.authorization = `Bearer ${init.bearer}`;
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  const res = await app.fetch(new Request(`http://burrow.local${path}`, { method: init.method ?? 'GET', headers, body: init.body === undefined ? undefined : JSON.stringify(init.body) }), init.ip ?? WALL_IP);
  const text = await res.text();
  return { status: res.status, body: (text ? JSON.parse(text) : null) as any };
}

describe('wall commands', () => {
  test('a core:write agent queues; the wall reads only what is new, from its own network', async () => {
    process.env.BURROW_WALL_NETS = '192.0.2.0/24';
    const app = freshApp();
    const gonzi = mintToken(app.db, 'gonzi', ['core:read', 'core:write'], userId('Alex')).token;
    // The wall's first read only learns where the queue is.
    const first = await send(app, '/api/panel/wall/commands');
    expect(first.status).toBe(200);
    expect(first.body.commands).toEqual([]);

    const q = await send(app, '/api/wall/command', { method: 'POST', bearer: gonzi, body: { kind: 'show', view: 'music' } });
    expect(q.status).toBe(200);
    await send(app, '/api/wall/command', { method: 'POST', bearer: gonzi, body: { kind: 'brightness', level: 40 } });
    const next = await send(app, `/api/panel/wall/commands?after=${first.body.last}`);
    expect(next.body.commands.map((c: any) => c.kind)).toEqual(['show', 'brightness']);
    expect(next.body.commands[0]).toMatchObject({ view: 'music', by: 'gonzi' });
    expect((await send(app, `/api/panel/wall/commands?after=${next.body.last}`)).body.commands).toEqual([]);

    // Not the wall's network: no commands for you.
    expect((await send(app, '/api/panel/wall/commands', { ip: '198.51.100.7' })).status).toBe(403);
    // Audited.
    const row = app.db.query<{ n: number }, []>("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'wall.command'").get();
    expect(row?.n).toBe(2);
  });

  test('read-only tokens and anything off the list are refused', async () => {
    const app = freshApp();
    const reader = mintToken(app.db, 'reader', ['core:read'], userId('Alex')).token;
    expect((await send(app, '/api/wall/command', { method: 'POST', bearer: reader, body: { kind: 'wake' } })).status).toBe(403);
    const gonzi = mintToken(app.db, 'gonzi', ['core:write'], userId('Alex')).token;
    for (const bad of [{ kind: 'show', view: 'settings' }, { kind: 'reboot' }, { kind: 'volume', level: 101 }, { kind: 'brightness', level: 5.5 }, { kind: 'screen', on: 'yes' }, { kind: 'wake', url: 'http://x' }]) {
      expect((await send(app, '/api/wall/command', { method: 'POST', bearer: gonzi, body: bad })).status).toBe(400);
    }
    expect(() => readWallCommand({ kind: 'screen', on: false })).not.toThrow();
  });

  test('Spotify: a song by its address, or a transport button', () => {
    const uri = `spotify:track:${'a'.repeat(22)}`;
    expect(readWallCommand({ kind: 'spotify', do: 'play', uri })).toEqual({ kind: 'spotify', do: 'play', uri });
    expect(readWallCommand({ kind: 'spotify', do: 'pause' })).toEqual({ kind: 'spotify', do: 'pause' });
    for (const bad of [{ do: 'stop' }, { do: 'pause', uri }, { do: 'play', uri: 'http://x' }]) expect(() => readWallCommand({ kind: 'spotify', ...bad })).toThrow();
  });

  test('/api/wall/now is the wall in words, for core:read', async () => {
    const app = freshApp();
    const token = mintToken(app.db, 'gonzi', ['core:read'], userId('Alex')).token;
    const res = await send(app, '/api/wall/now', { bearer: token });
    expect(res.status).toBe(200);
    expect(Object.keys(res.body)).toEqual(expect.arrayContaining(['wall', 'weather', 'calendar', 'tasks', 'dinner', 'music', 'note_board']));
    expect(res.body.wall.online).toBe(false);
    expect((await send(app, '/api/wall/now')).status).not.toBe(200);
  });

  test('the digest reads the blocks the wall draws', () => {
    const now = wallNow(
      {
        today: '2026-12-09T22:00:00.000Z',
        blocks: {
          todo: { people: [{ id: 'u1', name: 'Alex' }], today: [{ name: 'Feed the cat', who: ['u1'], repeat: 'every day', due: '2026-12-09', done: false }], upcoming: [] },
          grocery: { needs: 3, dinner: [{ day: '2026-12-09', dish: 'Tacos' }, { day: '2026-12-10', dish: 'Soup' }] },
          calendar: { events: [{ title: 'Dentist', start_label: '2:00 PM', all_day: false }], countdowns: [{ label: 'Trip', words: '5 days' }], pill: { text: 'At work until 5' } },
          listen: { player: { status: 'playing', current: { title: 'Made-up Song', artist: 'Nobody' } }, queue: [{}, {}] },
          map: { weather: { now: { condition: 'sunny', temperature: 61.4, unit: '°F' }, forecast: [{ condition: 'cloudy', high: 64, low: 40 }] } },
          owlery: { note: { ink: { strokes: [{}, {}, {}] } } },
        },
      },
      { online: true, seconds_since: 20, helper: { display: { screen_on: true, brightness: 80 }, audio: { volume: 35 } }, page: { view: 'music' } },
    );
    expect(now.wall).toMatchObject({ online: true, showing: 'music', screen_on: true, brightness: 80, volume: 35 });
    expect(now.tasks.today).toEqual(['Feed the cat (every day, for Alex)']);
    expect(now.dinner).toEqual({ today: 'Tacos', ahead: ['2026-12-10: Soup'] });
    expect(now.calendar.events).toEqual(['Dentist (2:00 PM)']);
    expect(now.music).toEqual({ playing: 'Made-up Song by Nobody', status: 'playing', queued: 2 });
    expect(now.weather.now).toBe('sunny 61°F');
    expect(now.note_board).toContain('3 strokes');
  });
});
