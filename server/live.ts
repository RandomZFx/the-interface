/**
 * "Something on the calendar or a list changed." Every screen asks for this one
 * short string every couple of seconds and reads again when it moves, so an
 * item added anywhere (a phone, the wall, Gonzi, the calendar sync) shows
 * without waiting for each screen's own slower timer.
 *
 * TEMP triggers count the writes on this connection, whatever code made them;
 * PRAGMA data_version counts other processes' writes. Nothing durable is
 * added: temp objects live and die with the connection.
 */
import type { DB } from './db.ts';

const WATCHED = /^(calendar|todo|grocery)_[a-z_]+$/;
const boots = new WeakMap<DB, string>();

export function watchChanges(db: DB): void {
  if (boots.has(db)) return;
  db.run('CREATE TEMP TABLE live_changes (n INTEGER NOT NULL)');
  db.run('INSERT INTO temp.live_changes (n) VALUES (0)');
  const tables = db.query<{ name: string }, []>("SELECT name FROM main.sqlite_master WHERE type = 'table'").all();
  for (const { name } of tables) {
    if (!WATCHED.test(name)) continue;
    for (const op of ['INSERT', 'UPDATE', 'DELETE']) {
      db.run(`CREATE TEMP TRIGGER live_${name}_${op} AFTER ${op} ON main.${name} BEGIN UPDATE live_changes SET n = n + 1; END`);
    }
  }
  boots.set(db, Date.now().toString(36));
}

/** Differs after any watched write, and after a restart. It says nothing about what changed. */
export function changeRevision(db: DB): string {
  watchChanges(db);
  const { n } = db.query<{ n: number }, []>('SELECT n FROM temp.live_changes').get()!;
  const { data_version } = db.query<{ data_version: number }, []>('PRAGMA data_version').get()!;
  return `${boots.get(db)}.${n}.${data_version}`;
}
