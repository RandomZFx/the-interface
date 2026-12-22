/**
 * A reminder that has come due: the bear brings it to the corner of the wall and
 * it stays until someone taps "Got it". One at a time, oldest first. Silent.
 * Which reminders these are is Gonzi's choice: the wall profile's own and the
 * shared ones.
 */
import { useEffect, useRef, useState } from 'react';
import { WALL_PREVIEW } from '../preview.ts';
import { Bear } from './Bear.tsx';
import { gonziReady, gonziReminders, gonziReminderSeen, type GonziDue } from './calls.ts';
import './wall-gonzi.css';

const POLL_MS = 20_000;

/** "Reminder · 3:00 PM", saying so when it is an old one. */
export function reminderLabel(dueAt: number, now = Date.now()): string {
  const due = new Date(dueAt);
  const time = due.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  if (due.toDateString() !== new Date(now).toDateString()) {
    return `Reminder · from ${due.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })}, ${time}`;
  }
  return now - dueAt > 10 * 60_000 ? `Reminder · from earlier today, ${time}` : `Reminder · ${time}`;
}

export function GonziReminderView({ due, more, onDone }: { due: GonziDue; more: number; onDone: () => void }) {
  return (
    <div className="wall-gz" data-gonzi="reminder">
      <section className="wall-gz-bubble" role="dialog" aria-label="Reminder">
        <em className="wall-gz-when">{reminderLabel(due.dueAt)}</em>
        <p className="wall-gz-reply">{due.text}</p>
        {more > 0 ? <p className="wall-gz-heard">{more} more after this one</p> : null}
        <div className="wall-gz-actions">
          <button type="button" className="wall-gz-done" data-gonzi="got-it" onClick={onDone}>Got it</button>
        </div>
      </section>
      <div className="wall-gz-bear">
        <Bear state="happy" size={300} />
      </div>
    </div>
  );
}

export function GonziReminder() {
  const [list, setList] = useState<GonziDue[]>([]);
  // Closed here but not yet answered for: a poll in between must not bring it back.
  const closing = useRef(new Set<string>());

  useEffect(() => {
    if (WALL_PREVIEW) return undefined;
    let stopped = false;
    let timer = 0;
    const ask = async () => {
      const due = (await gonziReady()) ? await gonziReminders() : [];
      if (stopped) return;
      // Null is "no answer": keep showing what is up.
      if (due) setList(due.filter((r) => !closing.current.has(r.id)));
      timer = window.setTimeout(() => void ask(), POLL_MS);
    };
    void ask();
    return () => { stopped = true; window.clearTimeout(timer); };
  }, []);

  const first = list[0];
  if (!first) return null;
  const done = () => {
    closing.current.add(first.id);
    setList((l) => l.filter((r) => r.id !== first.id));
    // If Gonzi did not hear it, the next poll shows it again.
    void gonziReminderSeen(first.id).finally(() => closing.current.delete(first.id));
  };
  return <GonziReminderView due={first} more={list.length - 1} onDone={done} />;
}
