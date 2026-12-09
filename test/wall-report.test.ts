/**
 * The kitchen wall's minute report: only the wall's networks may send it, it is
 * kept in memory and trimmed, and a token with core:read can read it back.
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
import { resetWallReport, tidy, wallStatus } from '../server/wall-report.ts';

let tmp: string;
const saved = process.env.BURROW_WALL_NETS;
beforeAll(() => { tmp = mkdtempSync(join(tmpdir(), 'burrow-wall-report-')); });
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
afterEach(() => {
  resetWallReport();
  if (saved === undefined) delete process.env.BURROW_WALL_NETS; else process.env.BURROW_WALL_NETS = saved;
});

const WALL_IP = '192.0.2.40';
const REPORT = {
  helper: { system: { hostname: 'pi-test', uptime_s: 93_600, cpu_temp_c: 51.2, load: [0.3, 0.2, 0.1] }, playing: { spotify: { status: 'playing', title: 'Made-up Song', artist: 'Nobody' } } },
  page: { uptime_s: 300, width: 1920, height: 1080, visible: true },
};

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

describe('wall report', () => {
  test('only the wall networks may report; an agent with core:read reads it back', async () => {
    process.env.BURROW_WALL_NETS = '192.0.2.0/24';
    const app = freshApp();
    expect((await send(app, '/api/panel/wall/report', { method: 'POST', body: REPORT, ip: '198.51.100.7' })).status).toBe(403);
    expect(wallStatus().online).toBe(false);

    expect((await send(app, '/api/panel/wall/report', { method: 'POST', body: REPORT })).status).toBe(200);
    const token = mintToken(app.db, 'gonzi', ['core:read'], userId('Alex')).token;
    const read = await send(app, '/api/wall/status', { bearer: token });
    expect(read.status).toBe(200);
    expect(read.body.online).toBe(true);
    expect(read.body.helper.system.uptime_s).toBe(93_600);
    expect(read.body.helper.playing.spotify.title).toBe('Made-up Song');

    const noScope = mintToken(app.db, 'other', ['grocery:read'], userId('Alex')).token;
    expect((await send(app, '/api/wall/status', { bearer: noScope })).status).toBe(403);
    expect((await send(app, '/api/wall/status')).status).not.toBe(200);
  });

  test('a report from behind a proxy is not even seen', async () => {
    process.env.BURROW_WALL_NETS = '192.0.2.0/24';
    const app = freshApp();
    const res = await app.fetch(new Request('http://burrow.local/api/panel/wall/report', { method: 'POST', headers: { host: 'burrow.local', 'content-type': 'application/json', 'x-forwarded-for': '192.0.2.40' }, body: JSON.stringify(REPORT) }), WALL_IP);
    expect(res.status).toBe(404);
  });

  test('goes offline after three quiet minutes', () => {
    process.env.BURROW_WALL_NETS = '192.0.2.0/24';
    const later = new Date(Date.now() + 4 * 60_000);
    expect(wallStatus(later).online).toBe(false);
  });

  test('untrusted report is trimmed', () => {
    const t = tidy({ s: 'x'.repeat(1000), a: Array(100).fill(1), deep: { a: { b: { c: { d: { e: { f: 1 } } } } } }, 'bad key!': 1, n: Infinity }) as any;
    expect(t.s.length).toBe(160);
    expect(t.a.length).toBe(20);
    expect(t.deep.a.b.c.d).toBeNull();
    expect('bad key!' in t).toBe(false);
    expect(t.n).toBeNull();
  });
});
