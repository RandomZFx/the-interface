import { describe, expect, test } from 'bun:test';
import { openDb } from '../server/db.ts';
import { changeRevision, watchChanges } from '../server/live.ts';
import { allMigrations } from '../server/modules/index.ts';
import { addItem, markItem, removeItem } from '../server/modules/todo/list.ts';
import { seedUsers } from '../server/seed.ts';

describe('the change revision the screens watch', () => {
  test('moves on every write to the list, and holds still otherwise', () => {
    const db = openDb(':memory:', allMigrations());
    seedUsers(db);
    watchChanges(db);
    const seen = [changeRevision(db)];
    expect(changeRevision(db)).toBe(seen[0]!);
    const at = Date.parse('2026-12-02T18:00:00Z');
    const id = addItem(db, { name: 'Buy milk', note: '', who: [], rule: { freq: 'once', date: '2026-12-02' } }, at);
    seen.push(changeRevision(db));
    markItem(db, id, '2026-12-02', true, at);
    seen.push(changeRevision(db));
    removeItem(db, id);
    seen.push(changeRevision(db));
    expect(new Set(seen).size).toBe(4);
  });
});
