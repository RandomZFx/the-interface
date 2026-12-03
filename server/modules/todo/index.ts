import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Actor } from '../../auth.ts';
import { audit } from '../../audit.ts';
import type { DB } from '../../db.ts';
import { badRequest, forbidden, json } from '../../lib/http.ts';
import { inNets } from '../../lib/nets.ts';
import type { BurrowModule, Ctx, ExportFile, PanelApiCtx } from '../../module.ts';
import { addItem, changeItem, markItem, readFields, removeItem, todoState } from './list.ts';

/**
 * TASKS (2026-12): one shared list for the household. Anyone at the wall, on
 * the home network, may tick, add, change or delete without a PIN; from a phone
 * it takes a family sign-in.
 */
const WALL = { kind: 'agent', id: 'panel', name: 'Kitchen panel', scopes: [] } as const satisfies Actor;

function family(ctx: Ctx): string | null {
  if (ctx.actor.kind !== 'user') return null;
  if (ctx.actor.user.role === 'guest') throw forbidden('Tasks are for the household.');
  return ctx.actor.user.id;
}
const markBody = (raw: unknown) => {
  if (!raw || typeof raw !== 'object') throw badRequest('say which day, and done or not');
  return raw as { due?: unknown; done?: unknown };
};

async function panelApi(ctx: PanelApiCtx): Promise<Response | null> {
  if (ctx.method === 'GET' && ctx.subPath === '/state') return json(todoState(ctx.db));
  const m = /^\/items(?:\/([A-Za-z0-9_]{1,64})(\/done)?)?$/.exec(ctx.subPath);
  if (!m || ctx.method === 'GET') return null;
  if (!inNets(ctx.ip, process.env.BURROW_WALL_NETS)) throw forbidden('Tasks are changed at the wall or from a family phone.');
  const id = m[1];
  if (ctx.method === 'POST' && !id) { const made = addItem(ctx.db, readFields(ctx.db, await ctx.body())); audit(ctx.db, WALL, 'todo.panel.add', made, {}); }
  else if (ctx.method === 'POST' && m[2]) { const b = markBody(await ctx.body()); markItem(ctx.db, id, b.due, b.done); audit(ctx.db, WALL, 'todo.panel.mark', id!, { done: b.done }); }
  else if (ctx.method === 'PATCH' && id && !m[2]) { changeItem(ctx.db, id, readFields(ctx.db, await ctx.body())); audit(ctx.db, WALL, 'todo.panel.change', id, {}); }
  else if (ctx.method === 'DELETE' && id && !m[2]) { removeItem(ctx.db, id); audit(ctx.db, WALL, 'todo.panel.delete', id, {}); }
  else return null;
  return json(todoState(ctx.db));
}

type Saved = { version: 1; items: Record<string, unknown>[]; done: Record<string, unknown>[] };
const FILE = 'todo/tasks.json';
const ITEM = ['id', 'name', 'note', 'who', 'rule', 'starts', 'created_at', 'archived_at'] as const;
const DONE = ['item_id', 'due', 'done_day', 'done_at'] as const;

function exportTodo(db: DB): ExportFile[] {
  // People are kept by username: an id belongs to one database.
  // guests: export/restore/migration: usernames only, to put the same people back
  const names = new Map(db.query<{ id: string; username: string | null }, []>('SELECT id, username FROM users').all().map((u) => [u.id, u.username]));
  const items = db.query<Record<string, string | null>, []>(`SELECT ${ITEM.join(', ')} FROM todo_items ORDER BY created_at, id`).all()
    .map((i) => ({ ...i, who: (JSON.parse(i.who!) as string[]).map((id) => names.get(id)).filter(Boolean), rule: JSON.parse(i.rule!) }));
  const done = db.query<Record<string, string>, []>(`SELECT ${DONE.join(', ')} FROM todo_done ORDER BY done_at, item_id, due`).all();
  return items.length || done.length ? [{ path: FILE, content: `${JSON.stringify({ version: 1, items, done } satisfies Saved, null, 2)}\n` }] : [];
}

export const todo: BurrowModule = {
  id: 'todo',
  title: 'Tasks',
  nav: { label: 'Tasks', glyph: '✅', href: '/tasks', order: 72 },
  migrations: [{ name: 'todo/001_schema.sql', sql: readFileSync(join(import.meta.dir, 'schema.sql'), 'utf8') }],
  routes: [
    { method: 'GET', path: '/state', scope: 'todo:read', handler: (ctx) => todoState(ctx.db, family(ctx)) },
    { method: 'POST', path: '/items', scope: 'todo:write', handler: async (ctx) => { const me = family(ctx); const id = addItem(ctx.db, readFields(ctx.db, await ctx.body())); audit(ctx.db, ctx.actor, 'todo.add', id, {}); return todoState(ctx.db, me); } },
    { method: 'PATCH', path: '/items/:id', scope: 'todo:write', handler: async (ctx) => { const me = family(ctx); changeItem(ctx.db, ctx.params.id, readFields(ctx.db, await ctx.body())); audit(ctx.db, ctx.actor, 'todo.change', ctx.params.id!, {}); return todoState(ctx.db, me); } },
    { method: 'DELETE', path: '/items/:id', scope: 'todo:write', handler: (ctx) => { const me = family(ctx); removeItem(ctx.db, ctx.params.id); audit(ctx.db, ctx.actor, 'todo.delete', ctx.params.id!, {}); return todoState(ctx.db, me); } },
    { method: 'POST', path: '/items/:id/done', scope: 'todo:write', handler: async (ctx) => { const me = family(ctx); const b = markBody(await ctx.body()); markItem(ctx.db, ctx.params.id, b.due, b.done); audit(ctx.db, ctx.actor, 'todo.mark', ctx.params.id!, { done: b.done }); return todoState(ctx.db, me); } },
  ],
  widget: (ctx) => todoState(ctx.db, ctx.userId, ctx.today.getTime()),
  panel: (ctx) => todoState(ctx.db, null, ctx.today.getTime()),
  panelApi,
  exportContent: exportTodo,
  restore: (db, files, people) => {
    const file = files.find((f) => f.path === FILE);
    if (!file?.content) return;
    const saved = JSON.parse(file.content) as Saved;
    if (saved.version !== 1 || !Array.isArray(saved.items) || !Array.isArray(saved.done)) throw new Error(`${FILE}: not a task list`);
    db.transaction(() => {
      db.query('DELETE FROM todo_done').run();
      db.query('DELETE FROM todo_items').run();
      for (const i of saved.items) {
        const who = (i.who as unknown[]).map((name) => { const id = people.byUsername(name); if (!id) throw new Error(`${FILE}: nobody is called ${String(name)}`); return id; });
        const row = { ...i, who: JSON.stringify(who), rule: JSON.stringify(i.rule) } as Record<string, string | null>;
        db.query(`INSERT INTO todo_items (${ITEM.join(', ')}) VALUES (${ITEM.map(() => '?').join(', ')})`).run(...ITEM.map((k) => row[k] ?? null));
      }
      for (const d of saved.done as Record<string, string>[]) db.query(`INSERT INTO todo_done (${DONE.join(', ')}) VALUES (${DONE.map(() => '?').join(', ')})`).run(...DONE.map((k) => d[k]!));
    }).immediate();
  },
};
