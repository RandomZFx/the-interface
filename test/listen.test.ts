import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb, type DB } from '../server/db.ts';
import { rid } from '../server/lib/ids.ts';
import { allMigrations } from '../server/modules/index.ts';
import { controlListen, listen, listenState } from '../server/modules/listen/index.ts';
import type { PanelApiCtx } from '../server/module.ts';

const KEY = 'fake-jellyfin-key-0123456789';
const USER = 'a'.repeat(32);
const ALBUM = 'b'.repeat(32);
const SONGS = ['c', 'd', 'e'].map((ch) => ch.repeat(32));
const seen: { path: string; key: string | null; url: string; range: string | null }[] = [];
const item = (id: string, n: number) => ({ Id: id, Type: 'Audio', Name: `Song ${n}`, Artists: ['The Band'], Album: 'Best Of', AlbumId: ALBUM, RunTimeTicks: 1_800_000_000, AlbumPrimaryImageTag: 'x' });

let server: ReturnType<typeof Bun.serve>;
const tmp = mkdtempSync(join(tmpdir(), 'burrow-listen-'));
beforeAll(() => {
  server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch(req) {
      const url = new URL(req.url);
      seen.push({ path: url.pathname, key: req.headers.get('x-emby-token'), url: req.url, range: req.headers.get('range') });
      if (req.headers.get('x-emby-token') !== KEY) return new Response('no', { status: 401 });
      if (url.pathname === '/Users') return Response.json([{ Id: USER, Name: 'elian', Policy: { IsAdministrator: true } }]);
      if (url.pathname === `/Users/${USER}/Items`) {
        const types = url.searchParams.get('IncludeItemTypes');
        if (types === 'MusicAlbum') return Response.json({ Items: [{ Id: ALBUM, Type: 'MusicAlbum', Name: 'Best Of', AlbumArtist: 'The Band', ProductionYear: 2020, ImageTags: { Primary: 't' } }], TotalRecordCount: 1 });
        if (types === 'Audio') return Response.json({ Items: SONGS.map(item), TotalRecordCount: 3 });
        return Response.json({ Items: [], TotalRecordCount: 0 });
      }
      if (url.pathname.startsWith('/Audio/')) {
        return new Response('ID3audio', { status: req.headers.get('range') ? 206 : 200, headers: { 'content-type': 'audio/mpeg', 'accept-ranges': 'bytes', ...(req.headers.get('range') ? { 'content-range': 'bytes 0-7/8' } : {}) } });
      }
      return new Response('?', { status: 404 });
    },
  });
  process.env.BURROW_JELLYFIN_URL = `http://127.0.0.1:${server.port}`;
  process.env.BURROW_JELLYFIN_KEY = KEY;
  process.env.BURROW_WALL_NETS = '127.0.0.1';
});
afterAll(() => {
  server.stop(true);
  delete process.env.BURROW_JELLYFIN_URL;
  delete process.env.BURROW_JELLYFIN_KEY;
  delete process.env.BURROW_WALL_NETS;
  rmSync(tmp, { recursive: true, force: true });
});

function panel(db: DB, method: string, subPath: string, body: unknown = null, headers: Record<string, string> = {}, ip = '127.0.0.1') {
  const req = new Request(`http://wall.local/api/panel/m/listen${subPath}`, { method, headers });
  const ctx: PanelApiCtx = { db, req, ip, method, subPath: subPath.split('?')[0]!, body: async <T,>() => body as T };
  return listen.panelApi!(ctx) as Promise<Response>;
}

describe('Music from Jellyfin (2026-12)', () => {
  test('browse, play an album, steer it, and stream only what is queued, the key only ever in the header', async () => {
    const db = openDb(join(tmp, `${rid('listen')}.sqlite`), allMigrations());
    const albums = await (await panel(db, 'GET', '/browse?kind=album')).json();
    expect(albums).toMatchObject({ connected: true, kind: 'album', total: 1, items: [{ id: ALBUM, kind: 'album', name: 'Best Of', by: 'The Band', year: 2020, art: ALBUM }] });

    // Nothing queued: no song can be streamed through the wall.
    expect((await panel(db, 'GET', `/stream/${SONGS[0]}`)).status).toBe(404);

    const played = await (await panel(db, 'POST', '/play', { album: ALBUM, start: 1 })).json();
    expect(played.player).toMatchObject({ status: 'playing', position: 1, current: { id: SONGS[1], name: 'Song 1', by: 'The Band', seconds: 180 } });
    expect(played.queue).toHaveLength(3);

    const audio = await panel(db, 'GET', `/stream/${SONGS[1]}`, null, { range: 'bytes=0-' });
    expect(audio.status).toBe(206);
    expect(audio.headers.get('content-type')).toBe('audio/mpeg');
    expect(await audio.text()).toBe('ID3audio');
    expect(seen.find((s) => s.path.startsWith('/Audio/'))?.range).toBe('bytes=0-');

    controlListen(db, 'next');
    expect(listenState(db).player.position).toBe(2);
    controlListen(db, 'pause');
    expect(listenState(db).player.status).toBe('paused');
    controlListen(db, 'previous');
    expect(listenState(db).player).toMatchObject({ status: 'playing', position: 1 });
    controlListen(db, 'jump', 2);
    controlListen(db, 'ended');
    expect(listenState(db).player.status).toBe('idle');
    expect(() => controlListen(db, 'jump', 9)).toThrow(/not in the queue/);
    for (const s of seen) {
      expect(s.key).toBe(KEY);
      expect(s.url.includes(KEY)).toBe(false);
    }
    db.close();
  });

  test('controls from off the wall\'s network are refused; a guest-free state reads when Jellyfin is not set up', async () => {
    const db = openDb(join(tmp, `${rid('listen')}.sqlite`), allMigrations());
    await expect(panel(db, 'POST', '/control', { action: 'pause' }, {}, '203.0.113.9')).rejects.toThrow(/kitchen wall/);
    const url = process.env.BURROW_JELLYFIN_URL;
    delete process.env.BURROW_JELLYFIN_URL;
    try {
      expect(listenState(db).connected).toBe(false);
      expect(await (await panel(db, 'GET', '/browse?kind=song')).json()).toMatchObject({ connected: false, items: [] });
    } finally {
      process.env.BURROW_JELLYFIN_URL = url;
    }
    db.close();
  });
});
