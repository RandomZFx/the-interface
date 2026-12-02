import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Actor } from '../../auth.ts';
import { audit } from '../../audit.ts';
import type { DB } from '../../db.ts';
import { badRequest, forbidden, json } from '../../lib/http.ts';
import { now } from '../../lib/ids.ts';
import { inNets } from '../../lib/nets.ts';
import type { BurrowModule, Ctx, PanelApiCtx } from '../../module.ts';
import { audio, browse, cover, jellyfinConfig, jellyfinId, JellyfinError, songsOf, type BrowseKind, type MusicEntry } from './jellyfin.ts';

/**
 * MUSIC (2026-12): the family's own music from Jellyfin, played on the kitchen
 * wall. Browse albums, artists and songs from the wall or a phone; play an
 * album, an artist or a pick of songs; the wall's player follows the one
 * player row here (its `seq` moves on every change), as Watch does.
 *
 * The wall fetches audio and covers through this module, never from Jellyfin,
 * so the key stays on the server. A song plays only while it is in the queue.
 */

export type ListenStatus = 'idle' | 'playing' | 'paused';
export type ListenState = {
  connected: boolean;
  player: { status: ListenStatus; seq: number; position: number | null; current: MusicEntry | null };
  queue: MusicEntry[];
};
export type ListenAction = 'pause' | 'resume' | 'next' | 'previous' | 'stop' | 'ended' | 'jump';

const PANEL_ACTOR = { kind: 'agent', id: 'panel', name: 'Kitchen panel', scopes: [] } as const satisfies Actor;
const MAX_QUEUE = 300;
const PAGE = 60;

function queueOf(db: DB): MusicEntry[] {
  return db.query<{ item: string }, []>('SELECT item FROM listen_queue ORDER BY position').all().map((row) => JSON.parse(row.item) as MusicEntry);
}

export function listenState(db: DB): ListenState {
  const player = db.query<{ position: number | null; status: ListenStatus; seq: number }, []>('SELECT position, status, seq FROM listen_player WHERE id = 1').get()
    ?? { position: null, status: 'idle' as const, seq: 0 };
  const queue = queueOf(db);
  const current = player.status !== 'idle' && player.position !== null ? queue[player.position] ?? null : null;
  return {
    connected: jellyfinConfig() !== null,
    player: { status: current ? player.status : 'idle', seq: player.seq, position: current ? player.position : null, current },
    queue,
  };
}

function setPlayer(db: DB, position: number | null, status: ListenStatus): void {
  db.query('UPDATE listen_player SET position = ?, status = ?, seq = seq + 1, updated_at = ? WHERE id = 1').run(position, status, now());
}

/** Replace the queue with these songs and start at `start`. */
export function playSongs(db: DB, songs: readonly MusicEntry[], start = 0): void {
  const list = songs.filter((song) => song.kind === 'song').slice(0, MAX_QUEUE);
  if (!list.length) throw badRequest('There are no songs to play there.');
  db.transaction(() => {
    db.query('DELETE FROM listen_queue').run();
    const insert = db.query('INSERT INTO listen_queue (position, item) VALUES (?, ?)');
    list.forEach((song, index) => insert.run(index, JSON.stringify(song)));
    setPlayer(db, Math.min(Math.max(0, start), list.length - 1), 'playing');
  }).immediate();
}

export function controlListen(db: DB, act: ListenAction, position?: unknown): void {
  db.transaction(() => {
    const state = listenState(db);
    const at = state.player.position;
    const last = state.queue.length - 1;
    switch (act) {
      case 'pause':
        if (state.player.status === 'playing') setPlayer(db, at, 'paused');
        break;
      case 'resume':
        if (state.player.status === 'paused') setPlayer(db, at, 'playing');
        break;
      case 'next':
      case 'ended':
        if (at !== null && at < last) setPlayer(db, at + 1, 'playing');
        else setPlayer(db, null, 'idle');
        break;
      case 'previous':
        if (at !== null) setPlayer(db, Math.max(0, at - 1), 'playing');
        break;
      case 'jump': {
        const to = typeof position === 'number' && Number.isInteger(position) ? position : -1;
        if (to < 0 || to > last) throw badRequest('That song is not in the queue.');
        setPlayer(db, to, 'playing');
        break;
      }
      case 'stop':
        setPlayer(db, null, 'idle');
        break;
    }
  }).immediate();
}

const ACTIONS: readonly ListenAction[] = ['pause', 'resume', 'next', 'previous', 'stop', 'ended', 'jump'];
function actionOf(raw: unknown): ListenAction {
  if (typeof raw === 'string' && (ACTIONS as readonly string[]).includes(raw)) return raw as ListenAction;
  throw badRequest('Choose pause, resume, next, previous, jump or stop.');
}

function connected() {
  const cfg = jellyfinConfig();
  if (!cfg) throw badRequest('Music is not connected to Jellyfin yet.');
  return cfg;
}

const KINDS: readonly BrowseKind[] = ['album', 'artist', 'song'];

/** Browse, shared by phones and the wall: albums, artists or songs, with words to match, a page at a time. */
async function browseFrom(params: URLSearchParams, signal?: AbortSignal) {
  const cfg = jellyfinConfig();
  const kind = (KINDS as readonly string[]).includes(params.get('kind') ?? '') ? (params.get('kind') as BrowseKind) : 'album';
  if (!cfg) return { connected: false, kind, items: [], total: 0 };
  const start = Math.max(0, Number.parseInt(params.get('start') ?? '0', 10) || 0);
  try {
    return { connected: true, kind, ...(await browse(cfg, kind, (params.get('q') ?? '').trim(), start, PAGE, signal)) };
  } catch (e) {
    return { connected: true, kind, items: [], total: 0, problem: e instanceof JellyfinError ? 'Jellyfin did not answer.' : 'Music could not be read.' };
  }
}

/** What to play: an album's or an artist's songs (from `start`), or songs picked one by one. */
async function songsFor(body: Record<string, unknown>, signal?: AbortSignal): Promise<{ songs: MusicEntry[]; start: number }> {
  const cfg = connected();
  const album = jellyfinId(body.album);
  const artist = jellyfinId(body.artist);
  const start = typeof body.start === 'number' && Number.isInteger(body.start) ? body.start : 0;
  if (album) return { songs: await songsOf(cfg, { album }, signal), start };
  if (artist) return { songs: await songsOf(cfg, { artist }, signal), start };
  if (Array.isArray(body.songs)) {
    const songs = body.songs.filter((s): s is MusicEntry => !!s && typeof s === 'object' && jellyfinId((s as MusicEntry).id) !== null && (s as MusicEntry).kind === 'song')
      .map((s) => ({ ...s, id: jellyfinId(s.id)!, name: String(s.name).slice(0, 200), by: String(s.by ?? '').slice(0, 200), art: jellyfinId(s.art) }));
    return { songs, start };
  }
  throw badRequest('Choose an album, an artist or some songs.');
}

async function tracksFrom(params: URLSearchParams, signal?: AbortSignal) {
  const cfg = connected();
  const album = jellyfinId(params.get('album'));
  const artist = jellyfinId(params.get('artist'));
  if (!album && !artist) throw badRequest('Choose an album or an artist.');
  return { songs: await songsOf(cfg, album ? { album } : { artist: artist! }, signal) };
}

function familyOnly(ctx: Ctx): void {
  if (ctx.actor.kind === 'user' && ctx.actor.user.role === 'guest') throw forbidden('Music is for the family.');
}

/** A song's audio for the wall: only a song in the queue, passed through with its range. */
async function streamFor(db: DB, raw: string, req: Request): Promise<Response> {
  const id = jellyfinId(raw);
  if (!id || !queueOf(db).some((song) => song.id === id)) return json({ error: 'not in the queue' }, { status: 404 });
  const upstream = await audio(connected(), id, req.headers.get('range'), req.signal);
  const headers = new Headers({ 'cache-control': 'no-store' });
  for (const name of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
    const value = upstream.headers.get(name);
    if (value) headers.set(name, value);
  }
  return new Response(upstream.body, { status: upstream.status, headers });
}

async function coverFor(raw: string, signal: AbortSignal): Promise<Response> {
  const id = jellyfinId(raw);
  const cfg = jellyfinConfig();
  if (!id || !cfg) return new Response(null, { status: 404 });
  const upstream = await cover(cfg, id, signal).catch(() => null);
  const type = upstream?.headers.get('content-type') ?? '';
  if (!upstream?.ok || !/^image\/(jpeg|png|webp)$/.test(type)) return new Response(null, { status: 404 });
  return new Response(await upstream.arrayBuffer(), { headers: { 'content-type': type, 'cache-control': 'private, max-age=86400' } });
}

async function panelApi(ctx: PanelApiCtx): Promise<Response | null> {
  const url = new URL(ctx.req.url);
  if (ctx.method === 'GET' && ctx.subPath === '/state') return json(listenState(ctx.db));
  if (ctx.method === 'GET' && ctx.subPath === '/browse') return json(await browseFrom(url.searchParams, ctx.req.signal));
  if (ctx.method === 'GET' && ctx.subPath === '/tracks') return json(await tracksFrom(url.searchParams, ctx.req.signal));
  let m: RegExpExecArray | null;
  if (ctx.method === 'GET' && (m = /^\/stream\/([0-9a-f]{32})$/i.exec(ctx.subPath))) return streamFor(ctx.db, m[1]!, ctx.req);
  if (ctx.method === 'GET' && (m = /^\/cover\/([0-9a-f]{32})$/i.exec(ctx.subPath))) return coverFor(m[1]!, ctx.req.signal);
  if (ctx.method === 'POST' && (ctx.subPath === '/play' || ctx.subPath === '/control')) {
    if (!inNets(ctx.ip, process.env.BURROW_WALL_NETS)) throw forbidden('Music is played from the kitchen wall or a family phone.');
    const body = (await ctx.body<Record<string, unknown>>()) ?? {};
    if (ctx.subPath === '/play') {
      const { songs, start } = await songsFor(body, ctx.req.signal);
      playSongs(ctx.db, songs, start);
      audit(ctx.db, PANEL_ACTOR, 'listen.panel.play', null, { songs: songs.length });
    } else {
      const act = actionOf(body.action);
      controlListen(ctx.db, act, body.position);
      audit(ctx.db, PANEL_ACTOR, `listen.panel.${act}`, null, {});
    }
    return json(listenState(ctx.db));
  }
  return null;
}

export const listen: BurrowModule = {
  id: 'listen',
  title: 'Music (Jellyfin)',
  nav: { label: 'Music', glyph: '♫', href: '/listen', order: 63 },
  migrations: [{ name: 'listen/001_schema.sql', sql: readFileSync(join(import.meta.dir, 'schema.sql'), 'utf8') }],
  routes: [
    { method: 'GET', path: '/state', scope: 'listen:read', handler: (ctx) => { familyOnly(ctx); return listenState(ctx.db); } },
    { method: 'GET', path: '/browse', scope: 'listen:read', handler: (ctx) => { familyOnly(ctx); return browseFrom(ctx.url.searchParams, ctx.req.signal); } },
    { method: 'GET', path: '/tracks', scope: 'listen:read', handler: (ctx) => { familyOnly(ctx); return tracksFrom(ctx.url.searchParams, ctx.req.signal); } },
    { method: 'GET', path: '/cover/:id', scope: 'listen:read', handler: (ctx) => { familyOnly(ctx); return coverFor(ctx.params.id ?? '', ctx.req.signal); } },
    { method: 'POST', path: '/play', scope: 'listen:write', handler: async (ctx) => {
      familyOnly(ctx);
      const { songs, start } = await songsFor((await ctx.body<Record<string, unknown>>()) ?? {}, ctx.req.signal);
      playSongs(ctx.db, songs, start);
      audit(ctx.db, ctx.actor, 'listen.play', null, { songs: songs.length });
      return listenState(ctx.db);
    } },
    { method: 'POST', path: '/control', scope: 'listen:write', handler: async (ctx) => {
      familyOnly(ctx);
      const body = (await ctx.body<Record<string, unknown>>()) ?? {};
      const act = actionOf(body.action);
      controlListen(ctx.db, act, body.position);
      audit(ctx.db, ctx.actor, `listen.${act}`, null, {});
      return listenState(ctx.db);
    } },
  ],
  widget: (ctx) => {
    const state = listenState(ctx.db);
    return { connected: state.connected, status: state.player.status, current: state.player.current };
  },
  panel: (ctx) => listenState(ctx.db),
  panelApi,
  // A play queue is not something to keep if the app stops running.
  exportContent: () => [],
};
