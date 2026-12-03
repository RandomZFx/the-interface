/**
 * Dinner, one line a day (run ISA wall-kit F10, ISC-91 to
 * ISC-94): the server half. Who may set it and for which days, Pat's door, the
 * wall's panel field, and the export and restore. Every dish, name and day here
 * is made up.
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createElement } from 'react';
import { createApp } from '../server/app.ts';
import { COOKIE, createUser, setGrants } from '../server/auth.ts';
import { openDb, type DB } from '../server/db.ts';
import { collectExport, writeExport } from '../server/export.ts';
import { rid, sha256 } from '../server/lib/ids.ts';
import { allMigrations } from '../server/modules/index.ts';
import { grocery } from '../server/modules/grocery/index.ts';
import {
  addDays, DISH_MAX, dishText, houseDayOf, saidBack, setDinnerClock, spokenDay,
} from '../server/modules/grocery/dinner.ts';
import { DinnerSection, rolloverDinnerPage, setDinnerSectionClock } from '../client/src/screens/wall-settings/DinnerSection.tsx';
import type { DinnerPage } from '../client/src/screens/wall-settings/dinner-days.ts';
import { contentDifferences, countOf, restore } from '../server/restore-drill.ts';
import { seedContent, seedUsers, userId } from '../server/seed.ts';
import { installTinyDom } from './fixtures/tiny-dom.ts';

type App = ReturnType<typeof createApp>;
type State = { today: string; days: { day: string; dish: string | null; via: 'phone' | 'voice' | null }[]; recent: string[] };

/** 6 PM in the house on a made-up Sunday. */
const NOW = new Date('2026-11-22T18:00:00-06:00');
const TODAY = '2026-11-22';
const M = '/api/m/grocery';

let tmp: string;
beforeAll(() => { tmp = mkdtempSync(join(tmpdir(), 'burrow-dinner-')); });
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
afterEach(() => { setDinnerClock(); setDinnerSectionClock(); });

function freshApp(): App {
  const app = createApp(join(tmp, `${rid('dinner')}.sqlite`));
  seedUsers(app.db);
  setDinnerClock(() => NOW);
  return app;
}

function sessionFor(app: App, user: string): string {
  const raw = `${rid('sid')}${crypto.randomUUID().replaceAll('-', '')}`;
  app.db.query('INSERT INTO sessions (id, user_id, created_at, expires_at, user_agent) VALUES (?, ?, ?, ?, ?)')
    .run(sha256(raw), user, new Date().toISOString(), '2099-01-01T00:00:00Z', 'dinner-test');
  return `${COOKIE}=${raw}`;
}

/** The settings of the one gate for Pat's voice doors (server/lib/pat.ts), put back after each test. */
const PAT_SETTINGS = ['BURROW_PAT_TOKEN_ID', 'BURROW_PAT_USERNAME', 'BURROW_WALL_NETS'] as const;
const savedPat = Object.fromEntries(PAT_SETTINGS.map((key) => [key, process.env[key]]));
afterEach(() => {
  for (const key of PAT_SETTINGS) {
    if (savedPat[key] === undefined) delete process.env[key]; else process.env[key] = savedPat[key];
  }
});
/** Home Assistant calls from the house network, made up here as 192.0.2.0/24. */
const HOUSE_IP = '192.0.2.20';

async function send(app: App, path: string, init: { method?: string; body?: unknown; cookie?: string; bearer?: string; headers?: Record<string, string>; ip?: string } = {}) {
  const headers: Record<string, string> = { host: 'burrow.local', ...init.headers };
  if (init.cookie) { headers.cookie = init.cookie; headers.origin = 'http://burrow.local'; }
  if (init.bearer) headers.authorization = `Bearer ${init.bearer}`;
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  const response = await app.fetch(new Request(`http://burrow.local${path}`, {
    method: init.method ?? 'GET', headers, body: init.body === undefined ? undefined : JSON.stringify(init.body),
  }), init.ip ?? HOUSE_IP);
  const text = await response.text();
  return { status: response.status, body: (text ? JSON.parse(text) : null) as any };
}

const rows = (db: DB) => db.query<Record<string, unknown>, []>('SELECT day, dish, via, set_by, set_at FROM grocery_dinners ORDER BY day').all();
const audits = (db: DB) => db.query<{ action: string; target: string | null; meta: string }, []>(
  "SELECT action, target, meta FROM audit_log WHERE action LIKE 'grocery.dinner.%' ORDER BY rowid",
).all();

describe('ISC-91 set: a parent on a phone, or Pat, sets dinner for today or any of the next 7 days', () => {
  test('set: a parent sets today and day 7; day 8 and yesterday are refused; a girl and a guest are refused', async () => {
    const app = freshApp();
    const sam = sessionFor(app, userId('Sam'));
    const today = await send(app, `${M}/dinner/${TODAY}`, { method: 'PUT', cookie: sam, body: { dish: '  Chicken   tacos ' } });
    expect(today.status).toBe(200);
    expect((today.body as State).days[0]).toEqual({ day: TODAY, dish: 'Chicken tacos', via: 'phone' });
    expect((today.body as State).days).toHaveLength(8);

    const seventh = await send(app, `${M}/dinner/${addDays(TODAY, 7)}`, { method: 'PUT', cookie: sam, body: { dish: 'Leftovers' } });
    expect(seventh.status).toBe(200);
    expect((seventh.body as State).days[7]).toEqual({ day: addDays(TODAY, 7), dish: 'Leftovers', via: 'phone' });

    const eighth = await send(app, `${M}/dinner/${addDays(TODAY, 8)}`, { method: 'PUT', cookie: sam, body: { dish: 'Too far' } });
    expect(eighth).toEqual({ status: 400, body: expect.objectContaining({ message: 'dinner can be set 7 days ahead at most' }) });
    const gone = await send(app, `${M}/dinner/${addDays(TODAY, -1)}`, { method: 'PUT', cookie: sam, body: { dish: 'Gone by' } });
    expect(gone).toEqual({ status: 400, body: expect.objectContaining({ message: 'that day has gone by' }) });
    expect((await send(app, `${M}/dinner/2026-13-01`, { method: 'PUT', cookie: sam, body: { dish: 'No day' } })).status).toBe(400);

    // A girl signed in on her own phone cannot set dinner, nor can a guest; the parents' page is a parent's.
    const nora = sessionFor(app, userId('Nora'));
    expect((await send(app, `${M}/dinner/${TODAY}`, { method: 'PUT', cookie: nora, body: { dish: 'Cake' } })).status).toBe(403);
    expect((await send(app, `${M}/dinner/${TODAY}`, { method: 'DELETE', cookie: nora })).status).toBe(403);
    const guest = createUser(app.db, { name: 'Guest __fixture__', username: 'guest.fixture', role: 'guest', auth_kind: 'password', glyph: 'G' });
    setGrants(app.db, guest.id, ['grocery']);
    expect((await send(app, `${M}/dinner/${TODAY}`, { method: 'PUT', cookie: sessionFor(app, guest.id), body: { dish: 'Cake' } })).status).toBe(403);

    expect(rows(app.db).map(({ day, dish }) => [day, dish])).toEqual([[TODAY, 'Chicken tacos'], [addDays(TODAY, 7), 'Leftovers']]);
    // Every write is audited in its handler, with the day and the way, never the dish.
    expect(audits(app.db)).toEqual([
      { action: 'grocery.dinner.set', target: TODAY, meta: JSON.stringify({ via: 'phone' }) },
      { action: 'grocery.dinner.set', target: addDays(TODAY, 7), meta: JSON.stringify({ via: 'phone' }) },
    ]);
    expect(JSON.stringify(audits(app.db))).not.toMatch(/tacos|Leftovers/i);
  });

  test('set: a second line for a day replaces the first, and a parent clears a day', async () => {
    const app = freshApp();
    const alex = sessionFor(app, userId('Alex'));
    await send(app, `${M}/dinner/${TODAY}`, { method: 'PUT', cookie: alex, body: { dish: 'Soup' } });
    await send(app, `${M}/dinner/${TODAY}`, { method: 'PUT', cookie: alex, body: { dish: 'Pancakes' } });
    expect(rows(app.db).map(({ dish }) => dish)).toEqual(['Pancakes']);
    const cleared = await send(app, `${M}/dinner/${TODAY}`, { method: 'DELETE', cookie: alex });
    expect(cleared.status).toBe(200);
    expect((cleared.body as State).days[0]).toEqual({ day: TODAY, dish: null, via: null });
    expect(rows(app.db)).toEqual([]);
    expect(audits(app.db).map(({ action }) => action)).toEqual(['grocery.dinner.set', 'grocery.dinner.set', 'grocery.dinner.clear']);
  });

  test('set: one line of words, at most 60 letters, no emoji the wall cannot draw', () => {
    expect(dishText('  Roast \n chicken  ')).toBe('Roast chicken');
    expect(dishText('x'.repeat(DISH_MAX))).toHaveLength(DISH_MAX);
    for (const bad of ['', '   ', 'x'.repeat(DISH_MAX + 1), 'Tacos \u{1F32E}', 'Pie​', 7, null]) {
      expect(() => dishText(bad), String(bad)).toThrow();
    }
  });

  test('set: the words Pat hears for a day', () => {
    expect(spokenDay(undefined, TODAY)).toBe(TODAY);
    expect(spokenDay('Tonight', TODAY)).toBe(TODAY);
    expect(spokenDay('sunday', TODAY)).toBe(TODAY); // the made-up today is a Sunday
    expect(spokenDay('saturday', TODAY)).toBe('2026-11-28');
    expect(() => spokenDay('someday', TODAY)).toThrow();
    expect(saidBack(addDays(TODAY, 7), TODAY, 'Stew')).toBe('Dinner next Sunday is Stew.');
    expect(houseDayOf(new Date('2026-11-23T05:59:00Z'))).toBe('2026-11-22');
    expect(houseDayOf(new Date('2026-11-23T06:00:00Z'))).toBe('2026-11-23');
  });
});

describe('ISC-93 no carry over: a day with none says nothing; yesterday is never today', () => {
  const insert = (db: DB, day: string, dish: string) => db.query(
    "INSERT INTO grocery_dinners (day, dish, via, set_by, set_at) VALUES (?, ?, 'phone', ?, '2026-11-20T12:00:00.000Z')",
  ).run(day, dish, userId('Sam'));

  test('no carry over: the wall block has no dinner field while no day in the window has one', () => {
    const db = openDb(':memory:', allMigrations());
    seedUsers(db);
    expect(grocery.panel!({ db, userId: '', today: NOW })).toEqual({ needs: 0 });
    insert(db, addDays(TODAY, -1), 'Yesterday soup');
    expect(grocery.panel!({ db, userId: '', today: NOW })).toEqual({ needs: 0 });
    insert(db, addDays(TODAY, 8), 'Far off');
    expect(grocery.panel!({ db, userId: '', today: NOW })).toEqual({ needs: 0 });
  });

  test("no carry over: the window starts at the panel's own house day; a day with none is absent", async () => {
    const db = openDb(':memory:', allMigrations());
    seedUsers(db);
    insert(db, addDays(TODAY, -1), 'Yesterday soup');
    insert(db, TODAY, 'Tonight tacos');
    insert(db, addDays(TODAY, 2), 'Tuesday chili');
    expect(grocery.panel!({ db, userId: '', today: NOW })).toEqual({
      needs: 0, dinner: [{ day: TODAY, dish: 'Tonight tacos' }, { day: addDays(TODAY, 2), dish: 'Tuesday chili' }],
    });
    // One minute past midnight in the house: last night's line is gone from the wall's block.
    const next = new Date('2026-11-23T00:01:00-06:00');
    expect(grocery.panel!({ db, userId: '', today: next })).toEqual({ needs: 0, dinner: [{ day: addDays(TODAY, 2), dish: 'Tuesday chili' }] });
    // The phone's window turns over with it, and the past line becomes one "had before".
    const app = freshApp();
    setDinnerClock(() => next);
    insert(app.db, TODAY, 'Tonight tacos');
    const { body } = await send(app, `${M}/dinner`, { cookie: sessionFor(app, userId('Sam')) });
    expect((body as State).today).toBe('2026-11-23');
    expect((body as State).days.every(({ dish }) => dish === null)).toBe(true);
    expect((body as State).recent).toEqual(['Tonight tacos']);
  });
});

describe('ISC-94: dinner lines are the family\'s and durable', () => {
  function populated(): DB {
    const db = openDb(join(tmp, `${rid('dinner-live')}.sqlite`), allMigrations());
    seedUsers(db);
    const add = db.query('INSERT INTO grocery_dinners (day, dish, via, set_by, set_at) VALUES (?, ?, ?, ?, ?)');
    add.run('2026-10-01', 'Shepherd\'s pie', 'phone', userId('Sam'), '2026-10-01T15:00:00.000Z');
    add.run(TODAY, 'Chicken tacos', 'voice', userId('Alex'), '2026-11-22T22:00:00.000Z');
    add.run(addDays(TODAY, 3), 'Breakfast for dinner', 'phone', userId('Alex'), '2026-11-22T22:05:00.000Z');
    return db;
  }

  test('the export writes grocery/dinner.md beside the list, and nothing more while no dinner is set', () => {
    const empty = openDb(':memory:', allMigrations());
    expect(grocery.exportContent(empty).map(({ path }) => path)).toEqual(['grocery/list.md']);
    const db = populated();
    const files = grocery.exportContent(db);
    expect(files.map(({ path }) => path)).toEqual(['grocery/list.md', 'grocery/dinner.md']);
    const md = files[1]!.content!;
    expect(md).toContain('## 2026-11-22\n\nChicken tacos\n\n- Set by: Alex, said to Pat');
    expect(md).toContain('Breakfast for dinner\n\n- Set by: Alex, typed on a phone');
    expect(collectExport(db).some(({ path }) => path === 'grocery/dinner.md')).toBe(true);
  });

  test('a restore brings every dinner back exactly, and the export after it is byte-identical', () => {
    const live = populated();
    const dir = join(tmp, rid('dinner-export'));
    writeExport(live, dir);
    expect(readdirSync(join(dir, 'grocery')).sort()).toEqual(['dinner.md', 'list.md']);
    const named = (db: DB) => db.query<Record<string, unknown>, []>(
      'SELECT d.day, d.dish, d.via, u.name AS set_by, d.set_at FROM grocery_dinners d JOIN users u ON u.id = d.set_by ORDER BY d.day',
    ).all();
    const target = join(tmp, `${rid('dinner-restored')}.sqlite`);
    const counts = restore(dir, target);
    expect(counts.grocery_dinners).toBe(3);
    const restored = openDb(target, allMigrations());
    expect(named(restored)).toEqual(named(live));
    expect(named(restored)).toHaveLength(3);
    expect(restored.query('PRAGMA foreign_key_check').all()).toEqual([]);
    const again = grocery.exportContent(restored).find(({ path }) => path === 'grocery/dinner.md')!.content;
    expect(again).toBe(readFileSync(join(dir, 'grocery', 'dinner.md'), 'utf8'));
    restored.close();
    live.close();
  });

  test('the restore drill compares the dinner lines column by column: a changed dish or setter is named', () => {
    const live = populated();
    seedContent(live);
    const dir = join(tmp, rid('dinner-drill'));
    writeExport(live, dir);
    const target = join(tmp, `${rid('dinner-drill-restored')}.sqlite`);
    restore(dir, target);
    const restored = openDb(target, allMigrations());
    expect(contentDifferences(live, restored)).toEqual([]);
    restored.query('UPDATE grocery_dinners SET dish = ? WHERE day = ?').run('Made-up other dish', TODAY);
    restored.query('UPDATE grocery_dinners SET set_by = ? WHERE day = ?').run(userId('Sam'), addDays(TODAY, 3));
    const named = contentDifferences(live, restored).filter((line) => line.startsWith('grocery_dinners'));
    expect(named, 'both changed lines are named').toHaveLength(2);
    expect(named.join('\n')).toContain(TODAY);
    expect(named.join('\n')).toContain(addDays(TODAY, 3));
    restored.query('DELETE FROM grocery_dinners WHERE day = ?').run('2026-10-01');
    expect(contentDifferences(live, restored).filter((line) => line.startsWith('grocery_dinners'))).toHaveLength(3);
    restored.close();
    live.close();
  });

  test('an export from before dinner restores as it did; a bad dinner marker refuses the whole grocery restore', () => {
    const live = populated();
    const dir = join(tmp, rid('dinner-bad'));
    writeExport(live, dir);
    const path = join(dir, 'grocery', 'dinner.md');
    const good = readFileSync(path, 'utf8');
    const markers = [...good.matchAll(/^<!-- grocery-dinner:([A-Za-z0-9_-]+) -->$/gm)];
    expect(markers).toHaveLength(3);
    const tamper = (change: (row: Record<string, unknown>) => Record<string, unknown>) => {
      const row = JSON.parse(Buffer.from(markers[1]![1]!, 'base64url').toString('utf8'));
      writeFileSync(path, good.replace(markers[1]![0], `<!-- grocery-dinner:${Buffer.from(JSON.stringify(change(row))).toString('base64url')} -->`));
    };
    for (const change of [
      (row: Record<string, unknown>) => ({ ...row, dish: 'Tacos \u{1F32E}' }),
      (row: Record<string, unknown>) => ({ ...row, day: '2026-02-30' }),
      (row: Record<string, unknown>) => ({ ...row, via: 'wall' }),
      (row: Record<string, unknown>) => ({ ...row, set_by: 'Nobody At All' }),
      (row: Record<string, unknown>) => ({ ...row, extra: 1 }),
      (row: Record<string, unknown>) => ({ ...row, day: '2026-10-01' }),
    ]) {
      tamper(change);
      const target = join(tmp, `${rid('dinner-refused')}.sqlite`);
      expect(() => restore(dir, target)).toThrow(/grocery dinner marker \d is malformed/);
      const refused = openDb(target, allMigrations());
      expect(countOf(refused).grocery_dinners).toBe(0);
      expect(countOf(refused).grocery_items).toBe(0);
      refused.close();
    }
    // Without the file, an export from before dinner existed restores as before, with no dinners.
    rmSync(path);
    const target = join(tmp, `${rid('dinner-before')}.sqlite`);
    expect(restore(dir, target).grocery_dinners).toBe(0);
    live.close();
  });
});

describe('midnight rollover checks a single instant after reading the request body and updates DinnerSection', () => {

  test('DinnerSection recomputes and refreshes its 7-day window when the house day rolls past midnight', async () => {
    const initial: DinnerPage = {
      today: '2026-11-22',
      days: Array.from({ length: 8 }, (_, i) => ({
        day: addDays('2026-11-22', i),
        dish: i === 0 ? 'Sunday tacos' : i === 1 ? 'Monday pasta' : null,
        via: i <= 1 ? 'phone' : null,
      })),
      recent: ['Pizza'],
    };
    const rolled = rolloverDinnerPage(initial, '2026-11-23');
    expect(rolled.today).toBe('2026-11-23');
    expect(rolled.days[0]).toEqual({ day: '2026-11-23', dish: 'Monday pasta', via: 'phone' });
    expect(rolled.days[7]).toEqual({ day: '2026-11-30', dish: null, via: null });
    expect(rolled.recent).toEqual(['Sunday tacos', 'Pizza']);

    const dom = installTinyDom();
    const realFetch = globalThis.fetch;
    try {
      const { createRoot } = await import('react-dom/client');
      const { act } = await import('react');
      setDinnerSectionClock(() => new Date('2026-11-22T23:55:00-06:00'));
      let reads = 0;
      globalThis.fetch = (async () => {
        reads += 1;
        return new Response(JSON.stringify(reads === 1 ? initial : rolled), { status: 200, headers: { 'content-type': 'application/json' } });
      }) as unknown as typeof fetch;

      const root = createRoot(dom.container as unknown as HTMLElement);
      await act(async () => {
        root.render(createElement(DinnerSection, { me: { id: 'u-sam', name: 'Sam', role: 'admin' } as never, go: () => {} }));
      });
      await act(async () => { await Promise.resolve(); await Promise.resolve(); });
      expect(dom.container.querySelector('[data-dinner-day="2026-11-22"]')?.textContent).toContain('Tonight');

      // House clock crosses midnight; user taps Cancel or opens a day -> window shifts to 2026-11-23..2026-11-30 and refreshes.
      setDinnerSectionClock(() => new Date('2026-11-23T00:05:00-06:00'));
      const openBtn = dom.container.querySelector('[data-dinner-day="2026-11-24"]')!.querySelector('button')!;
      const btnProps = Object.entries(openBtn).find(([key]) => key.startsWith('__reactProps$'))![1] as { onClick: () => void };
      await act(async () => { btnProps.onClick(); });
      await act(async () => { await Promise.resolve(); });
      expect(dom.container.querySelector('[data-dinner-day="2026-11-22"]')).toBeNull();
      expect(dom.container.querySelector('[data-dinner-day="2026-11-23"]')?.textContent).toContain('Tonight');
      expect(dom.container.querySelector('[data-dinner-day="2026-11-30"]')).not.toBeNull();
      expect(reads).toBeGreaterThanOrEqual(2);
      await act(async () => { root.unmount(); });
    } finally {
      setDinnerSectionClock();
      globalThis.fetch = realFetch;
      dom.restore();
    }
  });
});
