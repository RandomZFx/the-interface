import type { DB } from '../../db.ts';
import { badRequest } from '../../lib/http.ts';
import type { TaskRule } from '../../../shared/tasks-words.ts';
import { dayOf } from '../calendar/time.ts';
export type Step = {
  id: string;
  name: string;
};
export type Task = {
  id: string;
  name: string;
  picture: string;
  parts: number;
  rule: TaskRule;
  anchor: string;
  mode: 'each' | 'turns';
  who: string[];
  steps: Step[];
  habit: boolean;
  worth: number | null;
  turn_anchor: string;
  turn_offset: number;
  archived_at: string | null;
  created_at: string;
};
type Row = Omit<Task, 'rule' | 'who' | 'steps' | 'habit'> & {
  rule: string;
  who: string;
  steps: string;
  habit: number;
};
export const todayKey = () => dayOf(Date.now());
export function family(db: DB) {
  // guests: filtered by helper: household-only; every payload names these people through namePeople
  return db.query<{
    id: string;
    name: string;
    glyph: string;
    role: string;
    username: string;
  }, [
  ]>("SELECT id,name,glyph,role,username FROM users WHERE role <> 'guest' AND disabled_at IS NULL ORDER BY sort,name").all();
}
export function person(db: DB, id: unknown): string {
  if (typeof id !== 'string' || !family(db).some(p => p.id === id))
    throw badRequest('choose someone in the family');
  return id;
}
export function unpack(row: Row): Task { return { ...row, rule: JSON.parse(row.rule), who: JSON.parse(row.who), steps: JSON.parse(row.steps), habit: !!row.habit }; }
export function tasksIn(db: DB): Task[] { return db.query<Row, [
]>('SELECT * FROM tasks_tasks ORDER BY created_at,id').all().map(unpack); }
export function saveTask(db: DB, task: Task, day = todayKey()): void {
  db.query(`INSERT INTO tasks_tasks (id,name,picture,parts,rule,anchor,mode,who,steps,habit,worth,turn_anchor,turn_offset,archived_at,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,picture=excluded.picture,parts=excluded.parts,rule=excluded.rule,anchor=excluded.anchor,mode=excluded.mode,who=excluded.who,steps=excluded.steps,habit=excluded.habit,worth=excluded.worth,turn_anchor=excluded.turn_anchor,turn_offset=excluded.turn_offset,archived_at=excluded.archived_at`).run(task.id, task.name, task.picture, task.parts, JSON.stringify(task.rule), task.anchor, task.mode, JSON.stringify(task.who), JSON.stringify(task.steps), Number(task.habit), task.worth, task.turn_anchor, task.turn_offset, task.archived_at, task.created_at);
  db.query('INSERT INTO tasks_versions(task_id,day,definition) VALUES (?,?,?)').run(task.id, day, JSON.stringify(task));
}
export function objectBody(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw badRequest('a task decision is required');
  return value as Record<string, unknown>;
}
