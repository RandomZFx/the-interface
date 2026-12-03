import { useState } from 'react';
import type { TodoFields, TodoRow, TodoState } from '../api.ts';
import { dayWords, parseTodo } from '../../../shared/todo-parse.ts';
import { Keyboard } from '../wall/kit/Keyboard.tsx';
import { WallViewBar } from '../wall/views/WallViewBar.tsx';
import { fieldsOf, TodoLine, WhenPicker, whenWords, WhoPicker, whoWords } from './parts.tsx';
import { useTodo, type Todo } from './useTodo.ts';

/** Tasks on the kitchen wall: the home board's card, the full screen behind the Tasks door, and the sheet both add and change with. */
const CARD_ROWS = 8, DOOR_ROWS = 9;
type Editing = { row: TodoRow | null };

export function TodoCard({ initial, onMore }: { initial?: TodoState | null; onMore: () => void }) {
  const todo = useTodo('wall', initial);
  const [editing, setEditing] = useState<Editing | null>(null);
  const s = todo.state, left = s?.today.filter((row) => !row.done).length ?? 0;
  const over = (s?.today.length ?? 0) > CARD_ROWS, shown = s?.today.slice(0, over ? CARD_ROWS - 1 : CARD_ROWS) ?? [];
  // Done ones sort last: count what is still to do, and only then say what is done.
  const under = left - shown.filter((row) => !row.done).length;
  const next = s?.upcoming[0];
  return (
    <>
      <section className="wall-card wall-tasks wall-todo" data-wall-card="tasks" aria-label="Tasks">
        <h2 className="wall-label">Tasks <em>{todo.problem || (left ? `${left} left` : '')}</em></h2>
        {!s ? <p className="todo-none">The list is not here just now.</p> : s.today.length === 0 || left === 0 && s.today.length === 0 ? (
          <div className="todo-none"><b>{s.upcoming.length ? 'Nothing to do today' : 'No tasks yet'}</b><span>{next ? `Next: ${next.name}, ${dayWords(next.due, s.day)}` : 'Tap Add a task to start the list.'}</span></div>
        ) : (
          <ul className="todo-list">
            {shown.map((row) => <TodoLine key={row.id} row={row} people={s.people} today={s.day} onTick={() => todo.tick(row)} onOpen={() => setEditing({ row })} />)}
            {over ? <li className="todo-line"><button type="button" className="todo-open todo-more" onClick={onMore}><b>{under > 0 ? `${under} more` : `${s.today.length - shown.length} done`}</b></button></li> : null}
          </ul>
        )}
        <button type="button" className="todo-add" disabled={!s} onClick={() => setEditing({ row: null })}>+ Add a task</button>
      </section>
      {editing && s ? <TodoSheet todo={todo} state={s} row={editing.row} onClose={() => setEditing(null)} /> : null}
    </>
  );
}

function Column({ title, rows, empty, state, onTick, onOpen }: { title: string; rows: TodoRow[]; empty: string; state: TodoState; onTick?: (row: TodoRow) => void; onOpen: (row: TodoRow) => void }) {
  const [at, setAt] = useState(0);
  const pages = Math.max(1, Math.ceil(rows.length / DOOR_ROWS)), page = Math.min(at, pages - 1);
  return (
    <section className="todo-column" aria-label={title}>
      <h2>{title}</h2>
      {rows.length ? <ul className="todo-list">{rows.slice(page * DOOR_ROWS, (page + 1) * DOOR_ROWS).map((row) => <TodoLine key={row.id} row={row} people={state.people} today={state.day} onTick={onTick && (() => onTick(row))} onOpen={() => onOpen(row)} />)}</ul> : <p className="todo-none">{empty}</p>}
      {pages > 1 ? <div className="todo-pager"><button type="button" className="wall-btn" disabled={page === 0} onClick={() => setAt(page - 1)}>Back</button><span>{page + 1} of {pages}</span><button type="button" className="wall-btn" disabled={page === pages - 1} onClick={() => setAt(page + 1)}>More</button></div> : null}
    </section>
  );
}

export function WallTodo({ initial, onHome }: { initial?: TodoState | null; onHome: () => void }) {
  const todo = useTodo('wall', initial), s = todo.state;
  const [editing, setEditing] = useState<Editing | null>(null);
  return (
    <div className="todo-door">
      <WallViewBar door="family" onHome={onHome} extra={<button type="button" className="wall-btn wall-btn-primary todo-door-add" disabled={!s} onClick={() => setEditing({ row: null })}>+ Add a task</button>} />
      {todo.problem ? <p className="todo-problem" role="alert">{todo.problem}</p> : null}
      {s ? (
        <div className="todo-columns">
          <Column title="Today" rows={s.today} empty="Nothing to do today." state={s} onTick={todo.tick} onOpen={(row) => setEditing({ row })} />
          <Column title="Coming up" rows={s.upcoming} empty="Nothing coming up." state={s} onOpen={(row) => setEditing({ row })} />
        </div>
      ) : <p className="todo-none">The list is not here just now.</p>}
      {editing && s ? <TodoSheet todo={todo} state={s} row={editing.row} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

/** Add: one line is read for who and when, and a tap on a choice outranks it. Change: the line is the name alone. */
function TodoSheet({ todo, state, row, onClose }: { todo: Todo; state: TodoState; row: TodoRow | null; onClose: () => void }) {
  const was = row && fieldsOf(row);
  const [text, setText] = useState(was?.name ?? '');
  const [rule, setRule] = useState<TodoFields['rule'] | null>(was?.rule ?? null);
  const [who, setWho] = useState<string[] | null>(was?.who ?? null);
  const [busy, setBusy] = useState(false), [sure, setSure] = useState(false);
  const heard = parseTodo(text, state.people, state.day);
  const fields: TodoFields = { name: was ? text.trim() : heard.name, note: was?.note ?? '', who: who ?? heard.who, rule: rule ?? heard.rule };
  const finish = async (work: Promise<boolean>) => { setBusy(true); if (await work) onClose(); else setBusy(false); };
  return (
    <div className="todo-sheet" role="dialog" aria-modal="true" aria-label={row ? `Change ${row.name}` : 'Add a task'}>
      <button type="button" className="todo-sheet-back" aria-label="Close" onClick={onClose} />
      <div className="todo-sheet-card">
        <div className="todo-sheet-top">
          <p className="todo-field" data-empty={!text}>{text || 'Try “take out trash every tuesday”'}</p>
          {row ? <button type="button" className="wall-btn" disabled={busy} onClick={() => (sure ? void finish(todo.remove(row.id)) : setSure(true))}>{sure ? 'Tap again to delete' : 'Delete'}</button> : null}
          <button type="button" className="wall-btn" onClick={onClose}>Cancel</button>
          <button type="button" className="wall-btn wall-btn-primary" disabled={busy || !fields.name} onClick={() => void finish(todo.save(fields, row?.id))}>{row ? 'Save' : 'Add'}</button>
        </div>
        <p className="todo-heard" role="status">{todo.problem || (fields.name ? `${fields.name} · ${whenWords(fields.rule, state.day)} · ${whoWords(fields.who, state.people)}` : ' ')}</p>
        <div className="todo-sheet-choices"><WhoPicker who={fields.who} people={state.people} onChange={setWho} /><WhenPicker rule={fields.rule} today={state.day} onChange={setRule} /></div>
        <Keyboard value={text} onChange={setText} max={100} label="Keyboard for the task" />
      </div>
    </div>
  );
}
