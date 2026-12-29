import { afterAll, beforeAll, expect, test } from 'bun:test';
import { currentHomeAssistant, resetSharedHomeAssistant, sharedHomeAssistant } from '../server/ha.ts';

const keys = ['BURROW_HASS_URL', 'BURROW_HASS_TOKEN'] as const;
const before = keys.map((k) => process.env[k]);
let down = true;
let held: Promise<void> | null = null;
const house = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  async fetch() {
    if (held) await held;
    return down ? new Response('no', { status: 502 }) : Response.json([]);
  },
});

beforeAll(() => {
  process.env.BURROW_HASS_URL = `http://127.0.0.1:${house.port}`;
  process.env.BURROW_HASS_TOKEN = 'test';
  resetSharedHomeAssistant();
});
afterAll(() => {
  resetSharedHomeAssistant();
  keys.forEach((k, i) => (before[i] === undefined ? delete process.env[k] : (process.env[k] = before[i])));
  house.stop(true);
});

test('a house that is off is waited for once; after that callers hear at once, until it returns', async () => {
  await expect(sharedHomeAssistant()).rejects.toThrow('not available');

  // The house now accepts the request and says nothing, as a powered-off box does.
  let release = () => {};
  held = new Promise<void>((resolve) => (release = resolve));
  const asked = Date.now();
  await expect(sharedHomeAssistant()).rejects.toThrow('not available');
  expect(Date.now() - asked).toBeLessThan(500);
  expect(currentHomeAssistant()).toBeUndefined(); // the wall keeps its own timers meanwhile

  down = false;
  held = null;
  release();
  let client;
  for (let i = 0; i < 50 && !client; i++) {
    await Bun.sleep(20);
    client = await sharedHomeAssistant().catch(() => undefined);
  }
  expect(client).toBeDefined();
});
