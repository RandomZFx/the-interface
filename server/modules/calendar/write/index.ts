/**
 * ADDING AN EVENT AT THE WALL: lane H's folder (F7, ISC-61 to ISC-69, ISC-117, ISC-141 to
 * ISC-146; plan `calendar-write-plan-v3.md`, release H1).
 *
 * H1 is the server with no screen, shipped dormant: with no wall key set and
 * the parents' switch off, nothing here calls Google and the calendar answers
 * as it did. `writer.ts` is the only file that writes; `index.ts` mounts:
 *
 *   - `POST /api/panel/m/calendar/wall/events`, the wall's add: only inside
 *     `BURROW_WALL_NETS` (404 outside it or when it is unset), then a family
 *     PIN's open wall session (Tasks' `wallActor`; a guest is refused there);
 *   - `GET /wall`, `POST /wall/switch`, `POST /wall/check` under
 *     `/api/m/calendar`, for a parent. `admin: true` also admits a parent's
 *     bound agent holding `calendar:keeper` (`keeperByProxy`, rule of
 *     2026-09-06); one bound to anyone else is refused.
 *
 */

import { audit } from '../../../audit.ts';
import { getUser } from '../../../auth.ts';
import type { DB } from '../../../db.ts';
import { HttpError, badRequest, forbidden, json, matchPath, notFound } from '../../../lib/http.ts';
import type { Ctx, PanelApiCtx, Route, ViewCtx } from '../../../module.ts';
import { wallActor } from '../../tasks/pin.ts';
import { syncWindow } from '../sync.ts';
import { dayOf, tz } from '../time.ts';
import type { CalendarWallAdds, CalendarWallState, WallMonthEvent } from '../types.ts';
import { eventsBetween } from '../view.ts';
import { PHONE_DAYS_AHEAD, addEvent, isStandaloneCalendar, readAddBody, readEventFields, whyNot } from './add.ts';
import { changeEvent } from './change.ts';
import { removeEvent } from './remove.ts';
import { wallNetsOnly } from './fence.ts';
import { ADDS_PER_HOUR, addsAllowed, capUse, notSureCount, setAddsAllowed } from './store.ts';
import { namePeople } from '../../../lib/guests.ts';
import { WallRefusal, wallToken, writerStatus } from './writer.ts';

export const READY: boolean = true;

/** Every wall route that writes; `test/wall-write-nets.test.ts` asks each one from inside and outside the fence. */
export const WALL_WRITE_ROUTES: readonly { method: string; path: string }[] = [
  { method: 'POST', path: '/wall/events' },
  { method: 'PATCH', path: '/wall/events/:id' },
  { method: 'DELETE', path: '/wall/events/:id' },
];
/** One family member the Add page offers for a PIN. */
export type WallPerson = { id: string; name: string; initial: string; parent: boolean };

function wallAdds(db: DB, at: number): CalendarWallAdds {
  const why = whyNot(db, at);
  return {
    allowed: why === null,
    left_this_hour: isStandaloneCalendar(db) ? ADDS_PER_HOUR : Math.max(0, ADDS_PER_HOUR - capUse(db, at).used),
    not_sure: notSureCount(db),
    why_not: why?.words ?? null,
  };
}

/** The parents' view: the wall's adding and its Google account. Never an address or a key. */
function wallState(db: DB): CalendarWallState {
  return { ...wallAdds(db, Date.now()), switch_on: addsAllowed(db), writer: writerStatus(db) };
}

async function switchAdds(ctx: Ctx): Promise<CalendarWallState> {
  const body = await ctx.body<unknown>();
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).join() !== 'on' || typeof (body as { on: unknown }).on !== 'boolean') {
    throw badRequest('the switch takes { "on": true } or { "on": false }');
  }
  const on = (body as { on: boolean }).on;
  ctx.db.transaction(() => {
    setAddsAllowed(ctx.db, on);
    audit(ctx.db, ctx.actor, 'calendar.wall.switch', 'wall', { via: 'phone', outcome: on ? 'on' : 'off' });
  }).immediate();
  return wallState(ctx.db);
}

/** Runs the grant check and the access proof again now. */
async function checkWriter(ctx: Ctx): Promise<CalendarWallState> {
  try {
    await wallToken(ctx.db, true);
  } catch (error) {
    if (!(error instanceof WallRefusal)) throw error;
  }
  audit(ctx.db, ctx.actor, 'calendar.wall.check', 'wall', { via: 'phone', outcome: writerStatus(ctx.db).state });
  return wallState(ctx.db);
}

/** The parents' switch and the writer's state. */
/** Someone of the house at their own phone, who needs no PIN. They share one calendar, so either may change any event on it. */
function phoneEditor(ctx: Ctx): { actor: Ctx['actor']; userId: string; parent: boolean } {
  if (ctx.actor.kind !== 'user' || ctx.actor.user.role === 'guest') throw forbidden('The calendar is changed by the household.');
  return { actor: ctx.actor, userId: ctx.actor.user.id, parent: isStandaloneCalendar(ctx.db) || ctx.actor.user.role === 'admin' };
}
/**
 * Who an add belongs to. A person at their phone, or (on the house's own calendar only) a token bound
 * to one of the household holding calendar:write, which is how Gonzi adds what it was asked to (2026-12).
 * Changing and removing stay with people.
 */
function adderOf(ctx: Ctx): string {
  if (ctx.actor.kind === 'agent' && ctx.actor.user_id && isStandaloneCalendar(ctx.db)) {
    const user = getUser(ctx.db, ctx.actor.user_id);
    if (user && user.role !== 'guest') return user.id;
  }
  return phoneEditor(ctx).userId;
}
const phoneDays = (db: DB) => (isStandaloneCalendar(db) ? { daysAhead: PHONE_DAYS_AHEAD } : {});

export const ROUTES: Route[] = [
  // The phone's add, change and removal (2026-12), through the wall's own writer.
  {
    method: 'POST', path: '/events', scope: 'calendar:write',
    handler: async (ctx) => {
      const adder = adderOf(ctx);
      const fields = readAddBody(await ctx.body(), Date.now(), { db: ctx.db, ...phoneDays(ctx.db) });
      const answer = await addEvent(ctx.db, {
        ...fields, adder, via: 'wall', actor: ctx.actor,
        record: (db, id, outcome) => audit(db, ctx.actor, 'calendar.wall.add', id, { via: 'phone', outcome }),
      });
      return json(answer.body, { status: answer.status });
    },
  },
  {
    // Audited by changeEvent (`audit(`), inside the transaction that records the outcome.
    method: 'PATCH', path: '/events/:id', scope: 'calendar:write',
    handler: async (ctx) => {
      const me = phoneEditor(ctx);
      const answer = await changeEvent(ctx.db, ctx.params.id!, readEventFields(await ctx.body(), Date.now(), { allowPastDay: true, ...phoneDays(ctx.db) }), me);
      return json(answer.body, { status: answer.status });
    },
  },
  {
    // Audited by removeEvent (`audit(`), the same way.
    method: 'DELETE', path: '/events/:id', scope: 'calendar:write',
    handler: async (ctx) => {
      const answer = await removeEvent(ctx.db, ctx.params.id!, phoneEditor(ctx));
      return json(answer.body, { status: answer.status });
    },
  },
  { method: 'GET', path: '/wall', scope: 'calendar:read', admin: true, handler: (ctx) => wallState(ctx.db) },
  { method: 'POST', path: '/wall/switch', scope: 'calendar:write', admin: true, handler: switchAdds },
  { method: 'POST', path: '/wall/check', scope: 'calendar:write', admin: true, handler: checkWriter },
];

const hasTasks = (db: DB) => db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'tasks_wall_sessions'").get() !== null;

/** The wall's two reads for the Add page, fenced like its writes: who may add, and what the wall added. */
export const WALL_READ_ROUTES: readonly { method: string; path: string }[] = [
  { method: 'GET', path: '/wall/people' },
  { method: 'GET', path: '/wall/events' },
];

/** The family who may hold a PIN at the wall, in the house's order: never a guest. */
function wallPeople(db: DB): WallPerson[] {
  // guests: filtered by helper: SQL role clause, and every name handed out goes through namePeople for the bare wall
  const family = db
    .query<{ id: string; name: string; role: string }, []>(
      "SELECT id, name, role FROM users WHERE role <> 'guest' AND disabled_at IS NULL ORDER BY sort, name",
    )
    .all();
  return namePeople(db, family, '')
    .map(({ id, name, role }) => ({ id, name, initial: Array.from(name)[0]?.toUpperCase() ?? '?', parent: role === 'admin' }));
}

/** Events the wall added and proved its own, from today to the mirror's far edge: what the wall may change or remove. */
function wallAdded(db: DB, at: number): WallMonthEvent[] {
  const zone = tz();
  return eventsBetween(db, dayOf(at, zone), syncWindow(at, zone).toDay, zone, '')
    .filter((event) => event.added_by !== undefined)
    .map(({ location: _location, ...event }) => event);
}

/** The wall's add, change and removal, and the Add page's two reads; null passes the request on. */
export async function writePanelApi(ctx: PanelApiCtx): Promise<Response | null> {
  const read = WALL_READ_ROUTES.find((route) => route.method === ctx.method && route.path === ctx.subPath);
  const write = WALL_WRITE_ROUTES.find((route) => route.method === ctx.method && matchPath(route.path, ctx.subPath));
  if (!read && !write) return null;
  if (!wallNetsOnly(ctx.ip)) throw notFound('no such panel route');
  if (read?.path === '/wall/people') return json({ people: wallPeople(ctx.db) });
  if (read) return json({ events: wallAdded(ctx.db, Date.now()) });
  if (!hasTasks(ctx.db)) throw new HttpError(409, 'adding needs the family PINs', 'conflict');
  const wall = wallActor(ctx.db, ctx.req);
  if (wall.actor.kind !== 'user') throw notFound('no such panel route');
  const editor = { actor: wall.actor, userId: wall.actor.user.id, parent: wall.parent };
  const params = matchPath(write!.path, ctx.subPath)!;
  if (ctx.method === 'POST') {
    const fields = readAddBody(await ctx.body(), Date.now(), { db: ctx.db });
    const answer = await addEvent(ctx.db, { ...fields, adder: wall.actor.user.id, via: 'wall', actor: wall.actor });
    return json(answer.body, { status: answer.status });
  }
  const answer = ctx.method === 'PATCH'
    ? await changeEvent(ctx.db, params.id!, readEventFields(await ctx.body(), Date.now()), editor)
    : await removeEvent(ctx.db, params.id!, editor);
  return json(answer.body, { status: answer.status });
}

/** The wall panel's `adds`; no key at all until the wall's Google account is set up (or standalone mode is active), so the panel is as it was. */
export function panelAdds(ctx: ViewCtx): CalendarWallAdds | undefined {
  if (!isStandaloneCalendar(ctx.db) && writerStatus(ctx.db).state === 'not_set_up') return undefined;
  return wallAdds(ctx.db, ctx.today.getTime());
}
