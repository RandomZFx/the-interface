import type { DB } from '../../db.ts';
import { namePeople } from '../../lib/guests.ts';
import { badRequest, notFound } from '../../lib/http.ts';
import { now, rid } from '../../lib/ids.ts';
import { ruleWords, validateRule, type TaskRule } from '../../../shared/tasks-words.ts';
import { dayOf, shiftDay } from '../calendar/time.ts';
import { isDue } from '../tasks/rules.ts';

/**
 * The shared list, worked out from the tasks and what was done.
 *
 * A task has one open turn at a time: the latest day it was due, up to today.
 * Missed on Tuesday, it is still there on Wednesday ("since Tuesday") until it
 * is done or comes round again, so misses never pile up. Done, it stays ticked
 * for the rest of that day.
 */
export type TodoRow = {
  id: string; name: string; note: string; who: string[]; rule: TaskRule;
  /** How often, in words; '' for a one-time task. */
  repeat: string;
  due: string; late: boolean; done: boolean;
};
export type TodoPersonRow = { id: string; name: string; initial: string };
export type TodoState = { day: string; people: TodoPersonRow[]; today: TodoRow[]; upcoming: TodoRow[]; done: { id: string; name: string; day: string }[] };

type Item = { id: string; name: string; note: string; who: string; rule: string; starts: string };
const LOOK = 400;

export const todayKey = (at = Date.now()) => dayOf(at);

/** The last day up to `today` this was due, or null when it has not come round yet. */
export function lastDue(rule: TaskRule, starts: string, today: string): string | null {
  if (rule.freq === 'once') { const day = rule.date ?? starts; return day <= today ? day : null; }
  for (let day = today, n = 0; n < LOOK && day >= starts; n++, day = shiftDay(day, -1)) if (isDue(rule, starts, day)) return day;
  return null;
}
export function nextDue(rule: TaskRule, starts: string, after: string): string | null {
  if (rule.freq === 'once') { const day = rule.date ?? starts; return day > after ? day : null; }
  for (let day = shiftDay(after, 1), n = 0; n < LOOK; n++, day = shiftDay(day, 1)) if (isDue(rule, starts, day)) return day;
  return null;
}

/** Everyone a task can be for, in the house's order, named for this viewer (null: the wall). */
export function todoPeople(db: DB, viewer: string | null): TodoPersonRow[] {
  // guests: filtered by helper: SQL leaves guests out, and every name goes through namePeople
  const rows = db.query<{ id: string; name: string }, []>("SELECT id, name FROM users WHERE role <> 'guest' AND disabled_at IS NULL ORDER BY sort, name").all();
  return namePeople(db, rows, viewer).map(({ id, name }) => ({ id, name, initial: Array.from(name)[0]?.toUpperCase() ?? '?' }));
}

export function todoState(db: DB, viewer: string | null = null, at = Date.now()): TodoState {
  const day = todayKey(at);
  const people = todoPeople(db, viewer), known = new Set(people.map((p) => p.id));
  const doneOn = new Map<string, string>();
  for (const row of db.query<{ item_id: string; due: string; done_day: string }, []>('SELECT item_id, due, done_day FROM todo_done').all()) doneOn.set(`${row.item_id}|${row.due}`, row.done_day);
  const today: TodoRow[] = [], upcoming: TodoRow[] = [];
  for (const item of db.query<Item, []>('SELECT id, name, note, who, rule, starts FROM todo_items WHERE archived_at IS NULL ORDER BY created_at, id').all()) {
    const rule = JSON.parse(item.rule) as TaskRule;
    const base = { id: item.id, name: item.name, note: item.note, who: (JSON.parse(item.who) as string[]).filter((id) => known.has(id)), rule, repeat: rule.freq === 'once' ? '' : ruleWords(rule) };
    const due = lastDue(rule, item.starts, day);
    const did = due ? doneOn.get(`${item.id}|${due}`) : undefined;
    if (due && (did === undefined || did === day)) today.push({ ...base, due, late: due < day && did === undefined, done: did !== undefined });
    const next = nextDue(rule, item.starts, day);
    if (next && (!due || did !== undefined)) upcoming.push({ ...base, due: next, late: false, done: false });
  }
  today.sort((a, b) => Number(a.done) - Number(b.done) || Number(b.late) - Number(a.late) || (a.late && b.late ? a.due.localeCompare(b.due) : 0));
  upcoming.sort((a, b) => a.due.localeCompare(b.due));
  const done = db.query<{ id: string; name: string; day: string }, [string]>(
    'SELECT i.id, i.name, d.done_day AS day FROM todo_done d JOIN todo_items i ON i.id = d.item_id WHERE d.done_day >= ? ORDER BY d.done_at DESC LIMIT 60',
  ).all(shiftDay(day, -14));
  return { day, people, today, upcoming, done };
}

export type TodoFields = { name: string; note: string; who: string[]; rule: TaskRule };

/** A task as a screen sends it, checked whole. */
export function readFields(db: DB, raw: unknown): TodoFields {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw badRequest('a task is an object');
  const b = raw as Record<string, unknown>;
  if (Object.keys(b).some((k) => !['name', 'note', 'who', 'rule'].includes(k))) throw badRequest('unknown task field');
  const name = typeof b.name === 'string' ? b.name.replace(/\s+/g, ' ').trim() : '';
  if (!name || name.length > 120) throw badRequest('a task needs a name of up to 120 letters');
  const note = typeof b.note === 'string' ? b.note.trim().slice(0, 500) : '';
  const people = new Set(todoPeople(db, null).map((p) => p.id));
  if (!Array.isArray(b.who) || new Set(b.who).size !== b.who.length || b.who.some((id) => typeof id !== 'string' || !people.has(id))) throw badRequest('choose who from the household');
  let rule: TaskRule;
  try { rule = validateRule(b.rule); } catch (e) { throw badRequest((e as Error).message); }
  return { name, note, who: b.who as string[], rule };
}

function itemOf(db: DB, id: unknown): Item {
  const item = typeof id === 'string' ? db.query<Item, [string]>('SELECT id, name, note, who, rule, starts FROM todo_items WHERE id = ? AND archived_at IS NULL').get(id) : null;
  if (!item) throw notFound('that task is gone');
  return item;
}

export function addItem(db: DB, f: TodoFields, at = Date.now()): string {
  const id = rid('todo');
  db.query('INSERT INTO todo_items (id, name, note, who, rule, starts, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(id, f.name, f.note, JSON.stringify(f.who), JSON.stringify(f.rule), todayKey(at), now());
  return id;
}
export function changeItem(db: DB, id: unknown, f: TodoFields, at = Date.now()): void {
  const item = itemOf(db, id), rule = JSON.stringify(f.rule);
  // A new "when" is counted from today; a new name or person leaves the count alone.
  db.query('UPDATE todo_items SET name = ?, note = ?, who = ?, rule = ?, starts = ? WHERE id = ?')
    .run(f.name, f.note, JSON.stringify(f.who), rule, rule === item.rule ? item.starts : todayKey(at), item.id);
}
export function removeItem(db: DB, id: unknown): void {
  db.query('UPDATE todo_items SET archived_at = ? WHERE id = ?').run(now(), itemOf(db, id).id);
}
/** Tick or untick the turn that was due on `due`, as the screen showed it; sent twice, it is the same tick. */
export function markItem(db: DB, id: unknown, due: unknown, done: unknown, at = Date.now()): void {
  const item = itemOf(db, id);
  const open = lastDue(JSON.parse(item.rule) as TaskRule, item.starts, todayKey(at));
  if (typeof done !== 'boolean' || typeof due !== 'string') throw badRequest('say which day, and done or not');
  if (due !== open) throw badRequest('that list is out of date; look again');
  if (done) db.query('INSERT OR IGNORE INTO todo_done (item_id, due, done_day, done_at) VALUES (?, ?, ?, ?)').run(item.id, due, todayKey(at), now());
  else db.query('DELETE FROM todo_done WHERE item_id = ? AND due = ?').run(item.id, due);
}
