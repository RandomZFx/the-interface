import { useState, type FormEvent } from 'react';
import type { TodoFields, TodoRow, TodoState } from '../api.ts';
import { dayWords, parseTodo } from '../../../shared/todo-parse.ts';
import { fieldsOf, TodoLine, WhenPicker, whenWords, WhoPicker, whoWords } from '../todo/parts.tsx';
import { useTodo } from '../todo/useTodo.ts';
import { Masthead } from '../ui.tsx';

/** TASKS in the portal (2026-12): say a task in one line, tick, tap the person to change it. */
export function TodoScreen() {
  const todo = useTodo('portal'), s = todo.state;
  const [text, setText] = useState(''), [tab, setTab] = useState<'today' | 'upcoming' | 'done'>('today');
  const [editing, setEditing] = useState<TodoRow | null>(null);
  if (!s) return <main className="todo-page"><Masthead title="Tasks" /><p className="meta" role="status">{todo.problem || 'Opening…'}</p></main>;
  if (editing) return <TodoEdit key={editing.id} row={editing} state={s} problem={todo.problem} onBack={() => setEditing(null)}
    onSave={async (fields) => { if (await todo.save(fields, editing.id)) setEditing(null); }} onRemove={async () => { if (await todo.remove(editing.id)) setEditing(null); }} />;
  const heard = parseTodo(text, s.people, s.day);
  const add = async (event: FormEvent) => { event.preventDefault(); if (heard.name && await todo.save({ ...heard, note: '' })) setText(''); };
  return (
    <main className="todo-page">
      <Masthead title="Tasks" />
      <form className="todo-quick" onSubmit={(event) => void add(event)}>
        <input value={text} maxLength={160} placeholder="Take out trash every tuesday" aria-label="Add a task" enterKeyHint="done" onChange={(event) => setText(event.currentTarget.value)} />
        <button type="submit" disabled={!heard.name}>Add</button>
        <p role="status">{todo.problem || (heard.name ? `${heard.name} · ${whenWords(heard.rule, s.day)} · ${whoWords(heard.who, s.people)}` : 'Say when and who, like “every friday for ' + (s.people[0]?.name ?? 'me') + '”.')}</p>
      </form>
      <div className="todo-choices" role="tablist">{([['today', 'Today'], ['upcoming', 'Coming up'], ['done', 'Done']] as const).map(([id, label]) => <button type="button" key={id} role="tab" aria-selected={tab === id} aria-pressed={tab === id} onClick={() => setTab(id)}>{label}</button>)}</div>
      {tab === 'done' ? (
        s.done.length ? <ul className="todo-list todo-sheetless">{s.done.map((one, i) => <li key={`${one.id}-${i}`} className="todo-line"><span className="todo-open"><b>{one.name}</b><small>{dayWords(one.day, s.day)}</small></span></li>)}</ul> : <p className="todo-none">Nothing done in the last two weeks.</p>
      ) : s[tab].length ? (
        <ul className="todo-list todo-sheetless">{s[tab].map((row) => <TodoLine key={row.id} row={row} people={s.people} today={s.day} onTick={tab === 'today' ? () => todo.tick(row) : undefined} onOpen={() => setEditing(row)} />)}</ul>
      ) : <p className="todo-none">{tab === 'today' ? 'Nothing to do today.' : 'Nothing coming up.'}</p>}
    </main>
  );
}

function TodoEdit({ row, state, problem, onBack, onSave, onRemove }: { row: TodoRow; state: TodoState; problem: string; onBack: () => void; onSave: (fields: TodoFields) => Promise<void>; onRemove: () => Promise<void> }) {
  const [fields, setFields] = useState(() => fieldsOf(row));
  const [sure, setSure] = useState(false);
  return (
    <main className="todo-page">
      <Masthead title="Change task" />
      <form className="todo-form" onSubmit={(event) => { event.preventDefault(); void onSave(fields); }}>
        <label>Task<input value={fields.name} required maxLength={120} onChange={(event) => { const name = event.currentTarget.value; setFields((f) => ({ ...f, name })); }} /></label>
        <p>Who</p><WhoPicker who={fields.who} people={state.people} onChange={(who) => setFields((f) => ({ ...f, who }))} />
        <p>When</p><WhenPicker rule={fields.rule} today={state.day} onChange={(rule) => setFields((f) => ({ ...f, rule }))} />
        <label>Note<textarea rows={3} maxLength={500} placeholder="Optional" value={fields.note} onChange={(event) => { const note = event.currentTarget.value; setFields((f) => ({ ...f, note })); }} /></label>
        {problem ? <p role="alert">{problem}</p> : null}
        <button type="submit" className="todo-save" disabled={!fields.name.trim()}>Save</button>
        <button type="button" onClick={onBack}>Cancel</button>
        <button type="button" className="todo-delete" onClick={() => (sure ? void onRemove() : setSure(true))}>{sure ? 'Tap again to delete' : 'Delete task'}</button>
      </form>
    </main>
  );
}

/** Today's list on the portal's home screen. */
export function TodoHome({ initial, go }: { initial: TodoState; go: (href: string) => void }) {
  const todo = useTodo('portal', initial), s = todo.state ?? initial;
  const open = s.today.filter((row) => !row.done).length;
  return (
    <section className="todo-home" aria-label="Tasks">
      <button type="button" className="todo-home-head" onClick={() => go('/tasks')}><b>Tasks</b><span>{todo.problem || (open ? `${open} left today` : s.today.length ? 'All done today' : 'Nothing today')} ›</span></button>
      {s.today.length ? <ul className="todo-list todo-sheetless">{s.today.slice(0, 6).map((row) => <TodoLine key={row.id} row={row} people={s.people} today={s.day} onTick={() => todo.tick(row)} onOpen={() => go('/tasks')} />)}</ul> : null}
    </section>
  );
}
