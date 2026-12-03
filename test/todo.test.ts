import { describe, expect, test } from 'bun:test';
import { openDb } from '../server/db.ts';
import { allMigrations } from '../server/modules/index.ts';
import { todo } from '../server/modules/todo/index.ts';
import { addItem, lastDue, markItem, removeItem, todoPeople, todoState } from '../server/modules/todo/list.ts';
import { seedUsers } from '../server/seed.ts';
import { dayWords, parseTodo } from '../shared/todo-parse.ts';

const PEOPLE = [{ id: 'e', name: 'Alex' }, { id: 'j', name: 'Sam' }];
const WED = '2026-12-02';
const at = (day: string) => Date.parse(`${day}T18:00:00Z`);

describe('a task said in one line', () => {
  const said: [string, string, object, string[]][] = [
    ['take out trash every tuesday', 'Take out trash', { freq: 'weekly', interval: 1, weekdays: [2] }, []],
    ['trash every tuesday and friday for Alex', 'Trash', { freq: 'weekly', interval: 1, weekdays: [2, 5] }, ['e']],
    ['water plants every 3 days', 'Water plants', { freq: 'daily', interval: 3 }, []],
    ['feed the dog every day @sam', 'Feed the dog', { freq: 'daily', interval: 1 }, ['j']],
    ['clean kitchen daily for both', 'Clean kitchen', { freq: 'daily', interval: 1 }, ['e', 'j']],
    ['dinner with mom for Alex and Sam tomorrow', 'Dinner with mom', { freq: 'once', date: '2026-12-03' }, ['e', 'j']],
    ['pay rent monthly on the 1st', 'Pay rent', { freq: 'monthly', interval: 1, monthday: 1 }, []],
    ['call the dentist on friday', 'Call the dentist', { freq: 'once', date: '2026-12-04' }, []],
    ['laundry friday', 'Laundry', { freq: 'once', date: '2026-12-04' }, []],
    ['renew passport jan 5', 'Renew passport', { freq: 'once', date: '2027-01-05' }, []],
    ['gym weekdays', 'Gym', { freq: 'weekly', interval: 1, weekdays: [1, 2, 3, 4, 5] }, []],
    ['buy milk', 'Buy milk', { freq: 'once', date: WED }, []],
    ['plan sunday dinner', 'Plan sunday dinner', { freq: 'once', date: WED }, []],
    ['pay may the cleaner', 'Pay may the cleaner', { freq: 'once', date: WED }, []],
    ['watch the sun', 'Watch the sun', { freq: 'once', date: WED }, []],
    ['friday', 'Friday', { freq: 'once', date: WED }, []],
  ];
  for (const [line, name, rule, who] of said) test(line, () => expect(parseTodo(line, PEOPLE, WED)).toEqual({ name, rule, who } as never));
  test('days are said from today', () => {
    expect(['2026-12-02', '2026-12-03', '2026-11-30', '2026-12-20'].map((d) => dayWords(d, WED))).toEqual(['Today', 'Tomorrow', 'Monday', 'December 20']);
  });
});

function house() {
  const db = openDb(':memory:', allMigrations());
  seedUsers(db);
  return db;
}
const fields = (name: string, rule: object, who: string[] = []) => ({ name, note: '', who, rule: rule as never });

describe('the shared list', () => {
  test('a missed task waits, once, until it is done or comes round again', () => {
    expect(lastDue({ freq: 'weekly', interval: 1, weekdays: [2] }, '2026-11-01', WED)).toBe('2026-12-01');
    const db = house();
    const id = addItem(db, fields('Trash', { freq: 'weekly', interval: 1, weekdays: [2] }), at('2026-11-30'));
    expect(todoState(db, null, at('2026-11-30'))).toMatchObject({ today: [], upcoming: [{ id, due: '2026-12-01' }] });
    expect(todoState(db, null, at('2026-12-01')).today).toMatchObject([{ id, due: '2026-12-01', late: false, done: false }]);
    expect(todoState(db, null, at(WED)).today).toMatchObject([{ id, due: '2026-12-01', late: true }]);
    expect(todoState(db, null, at('2026-12-08')).today).toMatchObject([{ id, due: '2026-12-08', late: false }]);
    markItem(db, id, '2026-12-01', true, at(WED));
    markItem(db, id, '2026-12-01', true, at(WED));
    expect(todoState(db, null, at(WED))).toMatchObject({ today: [{ id, done: true, late: false }], upcoming: [{ id, due: '2026-12-08' }] });
    expect(todoState(db, null, at('2026-12-03')).today).toEqual([]);
    expect(() => markItem(db, id, '2026-12-01', false, at('2026-12-09'))).toThrow(/out of date/);
  });

  test('a one-time task is done once and gone; unticking brings it back; a deleted one leaves the list', () => {
    const db = house();
    const id = addItem(db, fields('Call', { freq: 'once', date: WED }), at(WED));
    markItem(db, id, WED, true, at(WED));
    markItem(db, id, WED, false, at(WED));
    expect(todoState(db, null, at('2026-12-05')).today).toMatchObject([{ id, late: true }]);
    markItem(db, id, WED, true, at('2026-12-05'));
    expect(todoState(db, null, at('2026-12-06'))).toMatchObject({ today: [], upcoming: [] });
    removeItem(db, id);
    expect(() => removeItem(db, id)).toThrow(/gone/);
  });

  test('the wall changes tasks with no PIN, on the home network only, and the export puts them back', async () => {
    const db = house();
    const [one] = todoPeople(db, null);
    const was = process.env.BURROW_WALL_NETS;
    process.env.BURROW_WALL_NETS = '127.0.0.1';
    try {
      const wall = (ip: string, method: string, subPath: string, body: unknown = null) => todo.panelApi!({ db, ip, method, subPath, req: new Request('http://wall.local/'), body: async () => body as never });
      const made = await (await wall('127.0.0.1', 'POST', '/items', fields('Dishes', { freq: 'daily', interval: 1 }, [one!.id])))!.json() as any;
      expect(made.today).toMatchObject([{ name: 'Dishes', who: [one!.id], repeat: 'every day', done: false }]);
      const { id, due } = made.today[0];
      expect((await (await wall('127.0.0.1', 'POST', `/items/${id}/done`, { due, done: true }))!.json() as any).today[0].done).toBe(true);
      await expect(wall('203.0.113.5', 'DELETE', `/items/${id}`)).rejects.toThrow(/at the wall/);
      await expect(wall('127.0.0.1', 'POST', '/items', fields('X', { freq: 'daily', interval: 1 }, ['nobody']))).rejects.toThrow(/household/);
      const files = todo.exportContent(db);
      const back = house();
      const ids = new Map(back.query<{ id: string; username: string }, []>('SELECT id, username FROM users').all().map((u) => [u.username, u.id]));
      todo.restore!(back, files, { list: [], byUsername: (n: unknown) => ids.get(n as string), byName: () => null, hasId: () => true } as never, {} as never);
      expect(todo.exportContent(back)).toEqual(files);
    } finally { if (was === undefined) delete process.env.BURROW_WALL_NETS; else process.env.BURROW_WALL_NETS = was; }
  });
});
