/**
 * Gonzi at the wall (server/gonzi.ts): only the wall's networks reach Gonzi,
 * only a WAV goes through, and the key stays on this server. A fake Gonzi
 * answers here; every value is made up.
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import { gonziConfig } from '../server/gonzi.ts';
import { rid } from '../server/lib/ids.ts';

const KEY = 'gw_' + 'k'.repeat(43);
const WALL_IP = '192.0.2.40';
const keep = { nets: process.env.BURROW_WALL_NETS, url: process.env.GONZI_URL, key: process.env.GONZI_WALL_KEY };
let tmp: string;
let gonzi: ReturnType<typeof Bun.serve>;
const seen: { path: string; auth: string | null }[] = [];

beforeAll(() => {
  tmp = mkdtempSync(join(tmpdir(), 'burrow-gonzi-'));
  gonzi = Bun.serve({
    port: 0,
    async fetch(req) {
      const path = new URL(req.url).pathname;
      seen.push({ path, auth: req.headers.get('authorization') });
      if (req.headers.get('authorization') !== `Bearer ${KEY}`) return Response.json({ error: 'not the wall' }, { status: 401 });
      if (path === '/api/device/hear') return Response.json({ text: 'add milk to the list', language: 'en' });
      if (path === '/api/device/turn' && ((await req.json()) as { stream?: boolean }).stream) {
        const lines = [{ type: 'say', text: 'Milk is on the list.' }, { type: 'done', conversationId: 'c_1', reply: 'Milk is on the list.', state: 'happy', tools: [], confirm: null, error: null }];
        return new Response(lines.map((l) => JSON.stringify(l) + '\n').join(''), { headers: { 'content-type': 'application/x-ndjson' } });
      }
      if (path === '/api/device/turn') return Response.json({ conversationId: 'c_1', reply: 'Milk is on the list.', state: 'happy', tools: ['burrow_grocery_add'], confirm: null, error: null });
      if (path === '/api/device/reminders') return Response.json({ reminders: [{ id: 'rem_1', text: 'Water the plants', dueAt: 5 }, { id: 2 }] });
      if (path === '/api/device/reminders/rem_1/seen') return Response.json({ ok: true });
      return Response.json({ error: 'no' }, { status: 404 });
    },
  });
});
afterAll(() => {
  gonzi.stop(true);
  rmSync(tmp, { recursive: true, force: true });
});
afterEach(() => {
  seen.length = 0;
  for (const [k, v] of [['BURROW_WALL_NETS', keep.nets], ['GONZI_URL', keep.url], ['GONZI_WALL_KEY', keep.key]] as const) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

function wav(): Uint8Array<ArrayBuffer> {
  const b = Buffer.alloc(44 + 3200);
  b.write('RIFF', 0, 'latin1');
  b.writeUInt32LE(b.length - 8, 4);
  b.write('WAVE', 8, 'latin1');
  return new Uint8Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)) as Uint8Array<ArrayBuffer>;
}

async function post(path: string, body: Uint8Array<ArrayBuffer>, ip = WALL_IP) {
  const app = createApp(join(tmp, `${rid('g')}.sqlite`));
  const res = await app.fetch(new Request(`http://burrow.local${path}`, { method: 'POST', headers: { host: 'burrow.local', 'content-type': 'audio/wav' }, body }), ip);
  return { status: res.status, json: await res.json().catch(() => null) };
}

describe('Gonzi at the wall', () => {
  test('due reminders reach the wall only, and can be closed', async () => {
    process.env.BURROW_WALL_NETS = WALL_IP;
    process.env.GONZI_URL = `http://127.0.0.1:${gonzi.port}`;
    process.env.GONZI_WALL_KEY = KEY;
    const list = await post('/api/panel/gonzi/reminders', new Uint8Array(0));
    expect(list.json).toEqual({ reminders: [{ id: 'rem_1', text: 'Water the plants', dueAt: 5 }] });
    expect((await post('/api/panel/gonzi/reminders', new Uint8Array(0), '203.0.113.9')).status).toBe(403);
  });

  test('the key must look like a wall key, and the address must be plain', () => {
    expect(gonziConfig({ GONZI_URL: 'https://192.168.1.85:7790/x?y', GONZI_WALL_KEY: KEY })).toEqual({ url: 'https://192.168.1.85:7790', key: KEY, ca: null });
    expect(gonziConfig({ GONZI_URL: 'https://u:p@192.168.1.85:7790', GONZI_WALL_KEY: KEY })).toBeNull();
    expect(gonziConfig({ GONZI_URL: 'https://192.168.1.85:7790', GONZI_WALL_KEY: 'bt_nope' })).toBeNull();
    expect(gonziConfig({ GONZI_URL: 'https://192.168.1.85:7790', GONZI_WALL_KEY: KEY, GONZI_CA: '/no/such/file.pem' })).toBeNull();
  });

  test('only the wall talks to Gonzi, and only once it is set up', async () => {
    process.env.BURROW_WALL_NETS = `${WALL_IP}/32`;
    expect((await post('/api/panel/gonzi/turn', wav())).status).toBe(409);
    process.env.GONZI_URL = `http://127.0.0.1:${gonzi.port}`;
    process.env.GONZI_WALL_KEY = KEY;
    expect((await post('/api/panel/gonzi/turn', wav(), '198.51.100.9')).status).toBe(403);
    expect(seen).toHaveLength(0);
  });

  test('a WAV goes to Gonzi with the key; anything else does not', async () => {
    process.env.BURROW_WALL_NETS = `${WALL_IP}/32`;
    process.env.GONZI_URL = `http://127.0.0.1:${gonzi.port}`;
    process.env.GONZI_WALL_KEY = KEY;
    expect((await post('/api/panel/gonzi/turn', new TextEncoder().encode('{"not":"audio"}') as Uint8Array<ArrayBuffer>)).status).toBe(400);
    expect(seen).toHaveLength(0);
    const r = await post('/api/panel/gonzi/turn', wav());
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ heard: 'add milk to the list', reply: 'Milk is on the list.', state: 'happy', conversationId: 'c_1', tools: ['burrow_grocery_add'] });
    expect(seen.map((s) => s.path)).toEqual(['/api/device/hear', '/api/device/turn']);
    expect(seen.every((s) => s.auth === `Bearer ${KEY}`)).toBe(true);
    expect(JSON.stringify(r.json)).not.toContain(KEY);
  });

  test('asked to stream, the wall gets what was heard, each sentence, then the whole reply', async () => {
    process.env.BURROW_WALL_NETS = `${WALL_IP}/32`;
    process.env.GONZI_URL = `http://127.0.0.1:${gonzi.port}`;
    process.env.GONZI_WALL_KEY = KEY;
    const app = createApp(join(tmp, `${rid('g')}.sqlite`));
    const res = await app.fetch(new Request('http://burrow.local/api/panel/gonzi/turn?stream=1', { method: 'POST', headers: { host: 'burrow.local', 'content-type': 'audio/wav' }, body: wav() }), WALL_IP);
    expect(res.headers.get('content-type')).toBe('application/x-ndjson');
    const lines = (await res.text()).trim().split('\n').map((l) => JSON.parse(l));
    expect(lines.map((l) => l.type)).toEqual(['heard', 'say', 'done']);
    expect(lines[0]).toMatchObject({ heard: 'add milk to the list', language: 'en' });
    expect(lines[2]).toMatchObject({ heard: 'add milk to the list', reply: 'Milk is on the list.', conversationId: 'c_1' });
  });

  test('a key Gonzi no longer knows is "Gonzi isn\'t set up", not the wall\'s fault', async () => {
    process.env.BURROW_WALL_NETS = `${WALL_IP}/32`;
    process.env.GONZI_URL = `http://127.0.0.1:${gonzi.port}`;
    process.env.GONZI_WALL_KEY = 'gw_' + 'x'.repeat(43);
    const r = await post('/api/panel/gonzi/turn', wav());
    expect(r.status).toBe(503);
    expect(r.json.message).toBe('not the wall');
  });
});
