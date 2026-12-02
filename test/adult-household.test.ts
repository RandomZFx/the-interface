import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import { COOKIE } from '../server/auth.ts';
import { rid, sha256 } from '../server/lib/ids.ts';
import { openWall } from '../server/modules/tasks/pin.ts';
import { seed } from '../server/seed.ts';

const tmp = mkdtempSync(join(tmpdir(), 'burrow-adults-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

/** The demo house with its kids gone: two admins, as a couple runs it. */
function couple() {
  const app = createApp(join(tmp, `${rid('adults')}.sqlite`));
  seed(app.db);
  app.db.query("UPDATE users SET disabled_at = ? WHERE role = 'member'").run(new Date().toISOString());
  app.db.query('DELETE FROM tasks_pins').run();
  const [one, two] = app.db.query<{ id: string }, []>("SELECT id FROM users WHERE role = 'admin' AND disabled_at IS NULL ORDER BY sort").all().map((u) => u.id);
  const raw = crypto.randomUUID() + crypto.randomUUID();
  app.db.query('INSERT INTO sessions (id, user_id, created_at, expires_at, user_agent) VALUES (?, ?, ?, ?, ?)')
    .run(sha256(raw), one!, new Date().toISOString(), new Date(Date.now() + 60_000).toISOString(), 'adults-test');
  const call = async (path: string, method = 'GET', body?: unknown) => {
    const res = await app.fetch(new Request(`http://burrow.local/api/m/tasks${path}`, {
      method,
      headers: { host: 'burrow.local', origin: 'http://burrow.local', cookie: `${COOKIE}=${raw}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    }));
    return { status: res.status, body: await res.json() as any };
  };
  const wall = async () => (await (await app.fetch(new Request('http://burrow.local/api/panel'))).json() as any).blocks.tasks;
  return { app, one: one!, two: two!, call, wall };
}

describe('a house of adults (2026-12)', () => {
  test('the task screen opens, each of them can have a PIN and tasks, and both are on the wall', async () => {
    const { app, one, two, call, wall } = couple();
    const keeper = await call('/keeper');
    expect(keeper.status).toBe(200);
    expect(keeper.body).toMatchObject({ user_id: one, pin_set: false });
    expect((await call('/family')).body.lists.map((l: { id: string }) => l.id).sort()).toEqual([one, two].sort());
    expect((await wall()).lists.map((l: { id: string }) => l.id).sort()).toEqual([one, two].sort());

    // Nobody has a PIN: the wall says where to set one, not "wrong PIN".
    await expect(openWall(app.db, two, '2468')).rejects.toThrow(/No wall PIN is set yet/);
    expect((await call(`/people/${two}/pin`, 'POST', { pin: '2468' })).status).toBe(200);
    expect((await call(`/people/${one}/pin`, 'POST', { pin: '2468' })).status).toBe(400);
    expect((await call(`/keeper?user=${two}`)).body.pin_set).toBe(true);
    expect(await openWall(app.db, two, '2468')).toMatchObject({ state: 'open', user_id: two });

    const added = await call('/tasks', 'POST', { name: 'Water the plants', who: [two] });
    expect(added.status).toBe(200);
    const list = (await wall()).lists.find((l: { id: string }) => l.id === two);
    expect(list.items.map((i: { name: string }) => i.name)).toContain('Water the plants');

    // Points are theirs to switch on, too.
    expect((await call(`/koin/people/${two}`, 'PUT', { earns: true })).body).toEqual({ id: two, earns: true });
    expect((await call('/koin/family')).body.people.find((p: { id: string }) => p.id === two).earns).toBe(true);
    app.db.close();
  });

  test('a house with kids is as it was: only the kids are on the wall and only they earn', async () => {
    const { app, one, call, wall } = couple();
    app.db.query("UPDATE users SET disabled_at = NULL WHERE role = 'member'").run();
    const ids = (await wall()).lists.map((l: { id: string }) => l.id);
    expect(ids.length).toBeGreaterThan(0);
    expect(ids).not.toContain(one);
    expect((await call(`/koin/people/${one}`, 'PUT', { earns: true })).status).toBe(400);
    app.db.close();
  });
});
