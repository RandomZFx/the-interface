import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Actor } from '../../auth.ts';
import { audit } from '../../audit.ts';
import type { DB } from '../../db.ts';
import { nameFor } from '../../lib/guests.ts';
import { badRequest, forbidden, json } from '../../lib/http.ts';
import { now, rid } from '../../lib/ids.ts';
import { inNets } from '../../lib/nets.ts';
import type { BurrowModule, Ctx, PanelApiCtx } from '../../module.ts';
import { videoInfo, youtubeId } from './youtube.ts';

/**
 * WATCH: send a YouTube video to the kitchen wall from a phone.
 *
 * A parent or kid pastes or shares a link in the portal: it joins the queue,
 * or plays on the wall right away. The wall reads the player (one row) and
 * follows it: playing, paused, the next video, or closed. Every change bumps
 * the player's `seq`, so the wall can tell a new command from the one it has
 * already obeyed. Controls on the wall itself are LAN-only, as every wall
 * write is (BURROW_WALL_NETS).
 */

export type WatchItem = { id: string; video_id: string; title: string; channel: string | null; added_by: string | null; added_at: string; problem: string | null };
export type WatchState = {
  player: { status: 'idle' | 'playing' | 'paused'; seq: number; current: WatchItem | null };
  queue: WatchItem[];
  recent: WatchItem[];
};
export type WatchAction = 'play' | 'pause' | 'resume' | 'next' | 'stop' | 'ended' | 'failed';

/**
 * Why YouTube's player would not play a video, in words (its onError codes).
 * 101 and 150 are the uploader's choice; music labels often block embedding.
 */
export function problemWords(code: unknown): string {
  switch (code) {
    case 101:
    case 150:
      return "YouTube won't let this video play outside youtube.com (the uploader blocked it). Try a lyric or audio version.";
    case 100:
      return 'YouTube says this video was removed or made private.';
    case 2:
      return "YouTube didn't recognise this video's link.";
    case 5:
      return "This video can't play in the wall's player.";
    default:
      return "YouTube couldn't play this video.";
  }
}

const PANEL_ACTOR = { kind: 'agent', id: 'panel', name: 'Kitchen panel', scopes: [] } as const satisfies Actor;
const QUEUE_LIMIT = 50;

type ItemRow = Omit<WatchItem, 'added_by'> & { added_by_id: string | null; added_by_name: string | null };

// guests: filtered by helper: every sender's name leaves through nameFor in shown()
const ITEM_SELECT = `SELECT i.id, i.video_id, i.title, i.channel, i.added_by AS added_by_id, u.name AS added_by_name, i.added_at, i.problem
  FROM watch_items i LEFT JOIN users u ON u.id = i.added_by`;

/** Who sent it, in the viewer's words (the one name seam): a guest is "Someone", a kid reads "Dad". */
function shown(db: DB, row: ItemRow, viewerId: string | null): WatchItem {
  const { added_by_id, added_by_name, ...rest } = row;
  return { ...rest, added_by: added_by_name === null ? null : nameFor(db, added_by_id, added_by_name, viewerId) };
}

function items(db: DB, where: string, viewerId: string | null): WatchItem[] {
  // guests: filtered by helper: every sender's name passes through nameFor in shown()
  return db.query<ItemRow, []>(`${ITEM_SELECT} ${where}`).all().map((row) => shown(db, row, viewerId));
}

/** The player, the queue and the last few played, for one viewer (null: the wall, which keeps real names). */
export function watchState(db: DB, viewerId: string | null = null): WatchState {
  const player = db.query<{ item_id: string | null; status: 'idle' | 'playing' | 'paused'; seq: number }, []>(
    'SELECT item_id, status, seq FROM watch_player WHERE id = 1',
  ).get() ?? { item_id: null, status: 'idle' as const, seq: 0 };
  const current = player.item_id && player.status !== 'idle'
    // guests: filtered by helper: the sender's name passes through nameFor in shown()
    ? db.query<ItemRow, [string]>(`${ITEM_SELECT} WHERE i.id = ?`).get(player.item_id)
    : null;
  return {
    player: { status: current ? player.status : 'idle', seq: player.seq, current: current ? shown(db, current, viewerId) : null },
    queue: items(db, `WHERE i.state = 'queued' ORDER BY i.added_at, i.id LIMIT ${QUEUE_LIMIT}`, viewerId),
    recent: items(db, `WHERE i.state = 'played' ORDER BY i.played_at DESC LIMIT 5`, viewerId),
  };
}

function setPlayer(db: DB, itemId: string | null, status: 'idle' | 'playing' | 'paused'): void {
  db.query('UPDATE watch_player SET item_id = ?, status = ?, seq = seq + 1, updated_at = ? WHERE id = 1').run(itemId, status, now());
}

function finishCurrent(db: DB): void {
  db.query(`UPDATE watch_items SET state = 'played', played_at = ? WHERE state = 'playing'`).run(now());
}

function startItem(db: DB, id: string): void {
  finishCurrent(db);
  db.query(`UPDATE watch_items SET state = 'playing' WHERE id = ?`).run(id);
  setPlayer(db, id, 'playing');
}

function playNext(db: DB): void {
  const next = db.query<{ id: string }, []>(`SELECT id FROM watch_items WHERE state = 'queued' ORDER BY added_at, id LIMIT 1`).get();
  if (next) startItem(db, next.id);
  else { finishCurrent(db); setPlayer(db, null, 'idle'); }
}

/** One control, in one transaction. `itemId` is needed only for `play`; `code` is YouTube's error, for `failed`. */
export function controlWatch(db: DB, action: WatchAction, itemId?: string | null, code?: unknown): void {
  db.transaction(() => {
    const player = db.query<{ item_id: string | null; status: string }, []>('SELECT item_id, status FROM watch_player WHERE id = 1').get();
    switch (action) {
      case 'play': {
        if (!itemId) throw badRequest('Choose a video to play.');
        const item = db.query<{ id: string }, [string]>(`SELECT id FROM watch_items WHERE id = ? AND state IN ('queued','played','playing')`).get(itemId);
        if (!item) throw badRequest('That video is no longer in the list.');
        startItem(db, item.id);
        break;
      }
      case 'pause':
        if (player?.item_id && player.status === 'playing') setPlayer(db, player.item_id, 'paused');
        break;
      case 'resume':
        if (player?.item_id && player.status === 'paused') setPlayer(db, player.item_id, 'playing');
        break;
      case 'failed':
        // The wall's player refused the video: say why on it, then go on as if it had ended.
        if (player?.item_id) db.query('UPDATE watch_items SET problem = ? WHERE id = ?').run(problemWords(code), player.item_id);
        playNext(db);
        break;
      case 'next':
      case 'ended':
        playNext(db);
        break;
      case 'stop':
        finishCurrent(db);
        setPlayer(db, null, 'idle');
        break;
    }
  }).immediate();
}

const ACTIONS: readonly WatchAction[] = ['play', 'pause', 'resume', 'next', 'stop', 'ended', 'failed'];
function action(raw: unknown): WatchAction {
  if (typeof raw === 'string' && (ACTIONS as readonly string[]).includes(raw)) return raw as WatchAction;
  throw badRequest('Choose play, pause, resume, next or stop.');
}

function familyPerson(ctx: Ctx): string | null {
  if (ctx.actor.kind !== 'user') return null;
  if (ctx.actor.user.role === 'guest') throw forbidden('Watch is for the family.');
  return ctx.actor.user.id;
}

async function addVideo(ctx: Ctx) {
  const by = familyPerson(ctx);
  const body = await ctx.body<{ url?: unknown; play?: unknown }>();
  const videoId = youtubeId(body?.url);
  if (!videoId) throw badRequest('Paste a YouTube link, like youtube.com/watch?v=… or youtu.be/…');
  const info = await videoInfo(videoId);
  const id = rid('wat');
  ctx.db.transaction(() => {
    ctx.db.query(`INSERT INTO watch_items (id, video_id, title, channel, added_by, added_at, state) VALUES (?, ?, ?, ?, ?, ?, 'queued')`)
      .run(id, videoId, info.title, info.channel, by, now());
    if (body?.play === true) startItem(ctx.db, id);
    audit(ctx.db, ctx.actor, 'watch.add', id, { play: body?.play === true });
  }).immediate();
  return watchState(ctx.db, by);
}

async function panelApi(ctx: PanelApiCtx): Promise<Response | null> {
  if (ctx.method === 'GET' && ctx.subPath === '/state') return json(watchState(ctx.db));
  if (ctx.method === 'POST' && ctx.subPath === '/control') {
    if (!inNets(ctx.ip, process.env.BURROW_WALL_NETS)) throw forbidden('Watch is controlled from the kitchen wall or a family phone.');
    const body = await ctx.body<{ action?: unknown; id?: unknown; code?: unknown }>();
    const act = action(body?.action);
    controlWatch(ctx.db, act, typeof body?.id === 'string' ? body.id : null, body?.code);
    audit(ctx.db, PANEL_ACTOR, `watch.panel.${act}`, null, act === 'failed' ? { code: typeof body?.code === 'number' ? body.code : null } : {});
    return json(watchState(ctx.db));
  }
  return null;
}

export const watch: BurrowModule = {
  id: 'watch',
  title: 'Watch',
  nav: { label: 'Watch', glyph: '▶', href: '/watch', order: 62 },
  migrations: [
    { name: 'watch/001_schema.sql', sql: readFileSync(join(import.meta.dir, 'schema.sql'), 'utf8') },
    { name: 'watch/002_problem.sql', sql: readFileSync(join(import.meta.dir, '002_problem.sql'), 'utf8') },
  ],
  routes: [
    { method: 'GET', path: '/state', scope: 'watch:read', handler: ctx => watchState(ctx.db, familyPerson(ctx)) },
    { method: 'POST', path: '/add', scope: 'watch:write', handler: addVideo },
    { method: 'POST', path: '/control', scope: 'watch:write', handler: async ctx => {
      const viewer = familyPerson(ctx);
      const body = await ctx.body<{ action?: unknown; id?: unknown }>();
      const act = action(body?.action);
      controlWatch(ctx.db, act, typeof body?.id === 'string' ? body.id : null);
      audit(ctx.db, ctx.actor, `watch.${act}`, typeof body?.id === 'string' ? body.id : null, {});
      return watchState(ctx.db, viewer);
    } },
    { method: 'POST', path: '/remove', scope: 'watch:write', handler: async ctx => {
      const viewer = familyPerson(ctx);
      const body = await ctx.body<{ id?: unknown }>();
      if (typeof body?.id !== 'string') throw badRequest('Choose a video to remove.');
      ctx.db.query(`UPDATE watch_items SET state = 'removed' WHERE id = ? AND state = 'queued'`).run(body.id);
      audit(ctx.db, ctx.actor, 'watch.remove', body.id, {});
      return watchState(ctx.db, viewer);
    } },
  ],
  widget: ctx => {
    const state = watchState(ctx.db, ctx.userId);
    return { status: state.player.status, current: state.player.current, queued: state.queue.length };
  },
  panel: ctx => watchState(ctx.db),
  panelApi,
  // A queue of links to watch is not something to keep if the app stops running.
  exportContent: () => [],
};
