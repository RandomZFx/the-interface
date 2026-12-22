import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import { rid, sha256 } from '../server/lib/ids.ts';
import { dayOf, tz } from '../server/modules/calendar/time.ts';
import { seed, userId } from '../server/seed.ts';

const KEYS = ['BURROW_CAL_CLIENT_ID', 'BURROW_CAL_CLIENT_SECRET', 'BURROW_CAL_FAMILY_REFRESH_TOKEN', 'BURROW_CAL_FAMILY_CALENDAR_ID', 'BURROW_CAL_WALL_REFRESH_TOKEN', 'BURROW_DEMO_MODE'];
const keep = KEYS.map((k) => [k, process.env[k]] as const);
let tmp: string;
beforeAll(() => { tmp = mkdtempSync(join(tmpdir(), 'burrow-agent-add-')); for (const k of KEYS) delete process.env[k]; process.env.BURROW_DEMO_MODE = 'off'; });
afterAll(() => { for (const [k, v] of keep) if (v !== undefined) process.env[k] = v; rmSync(tmp, { recursive: true, force: true }); });

describe("an agent adds to the house's own calendar", () => {
  test('a token bound to one of the house with calendar:write adds; unbound or read-only tokens do not', async () => {
    const app = createApp(join(tmp, 'a.sqlite'));
    seed(app.db);
    const mint = (scopes: string, user: string | null) => {
      const raw = `bt_${crypto.randomUUID().replaceAll('-', '')}`;
      app.db.query('INSERT INTO agent_tokens (id, name, token_hash, scopes, user_id, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(rid('tok'), rid('n'), sha256(raw), scopes, user, new Date().toISOString());
      return raw;
    };
    const add = async (token: string) => { const res = await app.fetch(new Request('http://burrow.local/api/m/calendar/events', {
      method: 'POST', headers: { host: 'burrow.local', authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ key: crypto.randomUUID(), title: 'Vet', day: dayOf(Date.now(), tz()), all_day: true, days: 1 }),
    })); return res.status; };
    expect(await add(mint('calendar:write', userId('Alex')))).toBe(200);
    expect(await add(mint('calendar:write', null))).toBe(403);
    expect(await add(mint('calendar:read', userId('Alex')))).toBe(403);
    expect(app.db.query("SELECT COUNT(*) AS n FROM calendar_events WHERE title = 'Vet'").get()).toEqual({ n: 1 });
    app.db.close();
  });
});
