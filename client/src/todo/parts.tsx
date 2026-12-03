import type { TodoFields, TodoPerson, TodoRow } from '../api.ts';
import type { TaskRule } from '../../../shared/tasks-words.ts';
import { ruleWords } from '../../../shared/tasks-words.ts';
import { dayWords } from '../../../shared/todo-parse.ts';
import './todo.css';

/** The pieces Tasks is drawn from, on the wall and on a phone. */

export const sentence = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);
/** When a task is, in words: "Every Tuesday", "Tomorrow", "December 14". */
export const whenWords = (rule: TaskRule, today: string) => (rule.freq === 'once' ? dayWords(rule.date ?? today, today) : sentence(ruleWords(rule)));
export const whoWords = (who: readonly string[], people: readonly TodoPerson[]) => (who.length ? who.map((id) => people.find((p) => p.id === id)?.name ?? '').filter(Boolean).join(' and ') : 'Anyone');

function Who({ who, people }: { who: readonly string[]; people: readonly TodoPerson[] }) {
  if (!who.length) return <span className="todo-who todo-who-any">Anyone</span>;
  return <>{people.map((p, i) => (who.includes(p.id) ? <span key={p.id} className="todo-who" data-tone={i % 4} title={p.name}>{p.initial}</span> : null))}</>;
}

export function TodoLine({ row, people, today, onTick, onOpen }: { row: TodoRow; people: readonly TodoPerson[]; today: string; onTick?: () => void; onOpen: () => void }) {
  const when = row.late ? `Since ${dayWords(row.due, today).replace('Yesterday', 'yesterday')}` : onTick ? sentence(row.repeat) : [dayWords(row.due, today), row.repeat].filter(Boolean).join(' · ');
  return (
    <li className="todo-line" data-done={row.done} data-late={row.late} data-todo={row.id}>
      {onTick ? (
        <button type="button" className="todo-tick" role="checkbox" aria-checked={row.done} aria-label={row.name} onClick={onTick}>
          <span aria-hidden="true">{row.done ? <svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg> : null}</span>
        </button>
      ) : null}
      <button type="button" className="todo-open" onClick={onTick ?? onOpen} aria-label={onTick ? `${row.done ? 'Untick' : 'Tick'} ${row.name}` : `Change ${row.name}`}>
        <b>{row.name}</b>{when ? <small>{when}</small> : null}
      </button>
      <button type="button" className="todo-edit" onClick={onOpen} aria-label={`Change ${row.name}, for ${whoWords(row.who, people)}`}><Who who={row.who} people={people} /></button>
    </li>
  );
}

export function WhoPicker({ who, people, onChange }: { who: readonly string[]; people: readonly TodoPerson[]; onChange: (who: string[]) => void }) {
  const all = people.length > 1 && who.length === people.length;
  return (
    <div className="todo-choices" role="group" aria-label="Who">
      <button type="button" aria-pressed={!who.length} onClick={() => onChange([])}>Anyone</button>
      {people.map((p) => <button type="button" key={p.id} aria-pressed={!all && who.includes(p.id)} onClick={() => onChange([p.id])}>{p.name}</button>)}
      {people.length > 1 ? <button type="button" aria-pressed={all} onClick={() => onChange(people.map((p) => p.id))}>{people.length === 2 ? 'Both' : 'Everyone'}</button> : null}
    </div>
  );
}

const WEEK = [['M', 1, 'Monday'], ['T', 2, 'Tuesday'], ['W', 3, 'Wednesday'], ['T', 4, 'Thursday'], ['F', 5, 'Friday'], ['S', 6, 'Saturday'], ['S', 0, 'Sunday']] as const;
const plus = (day: string, n: number) => { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

export function WhenPicker({ rule, today, onChange }: { rule: TaskRule; today: string; onChange: (rule: TaskRule) => void }) {
  const weekday = new Date(`${today}T12:00:00Z`).getUTCDay();
  const kinds: [TaskRule['freq'], string, () => TaskRule][] = [
    ['once', 'Once', () => ({ freq: 'once', date: today })],
    ['daily', 'Daily', () => ({ freq: 'daily', interval: 1 })],
    ['weekly', 'Weekly', () => ({ freq: 'weekly', interval: 1, weekdays: [weekday] })],
    ['monthly', 'Monthly', () => ({ freq: 'monthly', interval: 1, monthday: Number(today.slice(8)) })],
  ];
  return (
    <div className="todo-when">
      <div className="todo-choices" role="group" aria-label="When">
        {kinds.map(([freq, label, make]) => <button type="button" key={freq} aria-pressed={rule.freq === freq} onClick={() => { if (rule.freq !== freq) onChange(make()); }}>{label}</button>)}
      </div>
      {rule.freq === 'once' ? (
        <div className="todo-choices todo-choices-small" role="group" aria-label="Which day">
          {([0, 1, 7] as const).map((n) => <button type="button" key={n} aria-pressed={(rule.date ?? today) === plus(today, n)} onClick={() => onChange({ freq: 'once', date: plus(today, n) })}>{n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : 'Next week'}</button>)}
          <Stepper label="day" value={dayWords(rule.date ?? today, today)} down={(rule.date ?? today) > today ? () => onChange({ freq: 'once', date: plus(rule.date!, -1) }) : undefined} up={() => onChange({ freq: 'once', date: plus(rule.date ?? today, 1) })} />
        </div>
      ) : rule.freq === 'daily' ? (
        <Stepper label="how many days" value={sentence(ruleWords(rule))} down={rule.interval > 1 ? () => onChange({ ...rule, interval: rule.interval - 1 }) : undefined} up={rule.interval < 60 ? () => onChange({ ...rule, interval: rule.interval + 1 }) : undefined} />
      ) : rule.freq === 'weekly' ? (
        <div className="todo-week" role="group" aria-label="Which days">
          {WEEK.map(([letter, n, name]) => (
            <button type="button" key={n} aria-label={name} aria-pressed={rule.weekdays.includes(n)} onClick={() => {
              const days = rule.weekdays.includes(n) ? rule.weekdays.filter((d) => d !== n) : [...rule.weekdays, n].sort((a, b) => a - b);
              if (days.length) onChange({ ...rule, weekdays: days });
            }}>{letter}</button>
          ))}
          <button type="button" className="todo-week-every" aria-pressed={rule.interval === 2} onClick={() => onChange({ ...rule, interval: rule.interval === 2 ? 1 : 2 })}>Every other week</button>
        </div>
      ) : 'monthday' in rule ? (
        <Stepper label="day of the month" value={sentence(ruleWords(rule))} down={rule.monthday > 1 ? () => onChange({ ...rule, monthday: rule.monthday - 1 }) : undefined} up={rule.monthday < 31 ? () => onChange({ ...rule, monthday: rule.monthday + 1 }) : undefined} />
      ) : <p className="todo-hint">{sentence(ruleWords(rule))}</p>}
    </div>
  );
}

function Stepper({ label, value, down, up }: { label: string; value: string; down?: () => void; up?: () => void }) {
  return (
    <div className="todo-step">
      <button type="button" aria-label={`Earlier ${label}`} disabled={!down} onClick={down}>−</button><b>{value}</b>
      <button type="button" aria-label={`Later ${label}`} disabled={!up} onClick={up}>+</button>
    </div>
  );
}

export const fieldsOf = (row: TodoRow): TodoFields => ({ name: row.name, note: row.note, who: row.who, rule: row.rule });
