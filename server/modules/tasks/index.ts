import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BurrowModule, Ctx, PanelApiCtx } from '../../module.ts';
import { getUser, keeperPerson } from '../../actor.ts';
import { audit } from '../../audit.ts';
import { forbidden, json } from '../../lib/http.ts';
import { sha256 } from '../../lib/ids.ts';
import { objectBody, person } from './model.ts';
import { openWall, setPin, wallActor } from './pin.ts';
import { exportTasks, restoreTasks } from './restore.ts';
import { seedTasks } from './seed.ts';

/**
 * The wall PINs, and the old chore lists' history (2026-12). The task list the
 * house uses is the `todo` module; chores, points and the chore timer are gone.
 * Their tables stay, and are exported and restored, so nothing saved is lost.
 */
function admin(ctx: Ctx): void {
  const live = getUser(ctx.db, keeperPerson(ctx.db, ctx.actor));
  if (!live || live.disabled_at || live.role !== 'admin')
    throw forbidden('only the person who runs the house system can do that');
}

const routes: BurrowModule['routes'] = [
  { method: 'GET', path: '/people/:id/pin', scope: 'tasks:read', admin: true, handler: (ctx) => {
    admin(ctx);
    return { pin_set: !!ctx.db.query('SELECT 1 FROM tasks_pins WHERE user_id=?').get(person(ctx.db, ctx.params.id)) };
  } },
  { method: 'POST', path: '/people/:id/pin', scope: 'tasks:write', admin: true, handler: async (ctx) => {
    admin(ctx);
    // A PIN opens the wall as that person: no agent token sets one (ISC-147).
    if (ctx.actor.kind === 'agent') throw forbidden('a PIN is set by a person, not an agent');
    const b = objectBody(await ctx.body());
    await setPin(ctx.db, ctx.params.id!, b.pin, () => admin(ctx));
    audit(ctx.db, ctx.actor, 'tasks.pin.set', ctx.params.id!, {});
    return { ok: true };
  } },
];

/** The wall's PIN session: the calendar's add sheet opens, keeps and closes one. */
async function panelApi(ctx: PanelApiCtx): Promise<Response | null> {
  if (ctx.method === 'POST' && ctx.subPath === '/open') {
    const b = objectBody(await ctx.body());
    const opened = await openWall(ctx.db, person(ctx.db, b.user_id), b.pin);
    audit(ctx.db, { kind: 'anon', scopes: [] }, 'tasks.wall.open', String(b.user_id), { state: opened.state });
    return json(opened);
  }
  if (ctx.method === 'POST' && ctx.subPath === '/touch') {
    wallActor(ctx.db, ctx.req);
    // A transient keepalive carries no decision to audit.
    return json({ expires_in: 60 });
  }
  if (ctx.method === 'DELETE' && ctx.subPath === '/close') {
    const wall = wallActor(ctx.db, ctx.req);
    ctx.db.query('DELETE FROM tasks_wall_sessions WHERE token_hash=?').run(sha256(ctx.req.headers.get('x-burrow-wall-session')!));
    audit(ctx.db, wall.actor, 'tasks.wall.close', wall.user, {});
    return json({ ok: true });
  }
  return null;
}

export const tasks: BurrowModule = {
  id: 'tasks',
  title: 'Wall PINs',
  nav: { label: 'Wall PINs', glyph: '🔢', href: '/admin', order: 72 },
  migrations: [{ name: 'tasks/001_schema.sql', sql: readFileSync(join(import.meta.dir, 'schema.sql'), 'utf8'), afterSchema: db=>{
  // Core 006 owns grants. Legacy rehearsals apply module table SQL before
  // that core migration, so retire its obsolete grants only after the schema.
  db.query("DELETE FROM module_grants WHERE module_id='chores'").run();
  seedTasks(db);
} }, { name: 'tasks/002_zone_mode.sql', sql: readFileSync(join(import.meta.dir, 'zone-schema.sql'), 'utf8') }, { name: 'tasks/003_zone_lock.sql', sql: readFileSync(join(import.meta.dir, 'zone-lock-schema.sql'), 'utf8') },
  // Burrow Koin (wall beats F9): the name held for it in server/modules/reserved-migrations.ts.
  { name: 'tasks/005_koin.sql', sql: readFileSync(join(import.meta.dir, 'koin-schema.sql'), 'utf8') }],
  routes,
  widget: () => null,
  panel: () => null,
  panelApi,
  exportContent: exportTasks,
  restore: restoreTasks,
};
