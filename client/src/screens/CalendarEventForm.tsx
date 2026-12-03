import { useState, type FormEvent } from 'react';
import { api, type CalendarEvent } from '../api.ts';
import { addDays, noonUtc } from './Calendar.tsx';

/** Adds an event from a phone, or changes or removes one the house added (2026-12). */
export type EventDraft = { title: string; day: string; all_day: boolean; start: string; end: string; days: number };

/** The wall and the phones mark what they add, so only those can be changed here; one from Google is changed in Google. */
export const canChange = (event: CalendarEvent): boolean => /^family:b0[0-9a-f]{32}$/.test(event.id);

const minutes = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));
const clockOf = (total: number) => `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
/** Moving the start keeps the length; an event ends by the end of its day. */
export function moveStart(draft: EventDraft, start: string): EventDraft {
  if (!start) return { ...draft, start };
  const length = Math.max(15, minutes(draft.end || '00:00') - minutes(draft.start || '00:00'));
  return { ...draft, start, end: clockOf(Math.min(minutes('23:59'), minutes(start) + length)) };
}

function houseClock(iso: string | null, tz: string): string {
  if (!iso) return '';
  return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: tz }).format(new Date(iso));
}

export function draftOf(event: CalendarEvent | null, day: string, tz: string): EventDraft {
  if (!event) return { title: '', day, all_day: false, start: '18:00', end: '19:00', days: 1 };
  const days = event.start_date && event.end_date
    ? Math.max(1, Math.round((noonUtc(event.end_date).getTime() - noonUtc(event.start_date).getTime()) / 86_400_000)) : 1;
  return {
    title: event.title, day: event.start_date ?? event.days[0] ?? day, all_day: event.all_day, days,
    start: houseClock(event.start, tz) || '18:00', end: houseClock(event.end, tz) || '19:00',
  };
}

export function bodyOf(draft: EventDraft): Record<string, unknown> {
  const base = { title: draft.title.trim(), day: draft.day, all_day: draft.all_day };
  return draft.all_day ? { ...base, days: draft.days } : { ...base, start: draft.start, end: draft.end };
}

export function CalendarEventForm({ event, day, tz, onDone, onCancel }: { event: CalendarEvent | null; day: string; tz: string; onDone: (day: string) => void; onCancel: () => void }) {
  const [draft, setDraft] = useState(() => draftOf(event, day, tz));
  // One key for every try of this one add, so a retry never makes a second event.
  const [key] = useState(() => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join(''));
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const [problem, setProblem] = useState('');
  const set = (part: Partial<EventDraft>) => setDraft((was) => ({ ...was, ...part }));
  const backwards = !draft.all_day && draft.start >= draft.end;
  const send = async (work: () => Promise<{ state: string; words: string }>, good: string[], showDay: string) => {
    setBusy(true);
    try {
      const answer = await work();
      if (good.includes(answer.state)) { onDone(showDay); return; }
      setProblem(answer.words);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'That did not save. Try again.');
    }
    setBusy(false);
  };
  const save = (submit: FormEvent) => {
    submit.preventDefault();
    if (backwards) { setProblem('The end has to be after the start.'); return; }
    void send(() => (event ? api.calendarChange(event.id, bodyOf(draft)) : api.calendarAdd({ key, ...bodyOf(draft) })), ['saved', 'changed'], draft.day);
  };
  return (
    <form className="cal-form" onSubmit={save}>
      <label>What<input value={draft.title} required maxLength={120} autoFocus placeholder="Dinner with friends" onChange={(e) => set({ title: e.currentTarget.value })} /></label>
      <label>Day<input type="date" required value={draft.day} onChange={(e) => set({ day: e.currentTarget.value })} /></label>
      <label className="cal-form-check"><input type="checkbox" checked={draft.all_day} onChange={(e) => set({ all_day: e.currentTarget.checked })} />All day</label>
      {draft.all_day ? (
        <label>Last day<input type="date" required min={draft.day} max={addDays(draft.day, 13)} value={addDays(draft.day, draft.days - 1)} onChange={(e) => {
          const last = e.currentTarget.value;
          if (last) set({ days: Math.min(14, Math.max(1, Math.round((noonUtc(last).getTime() - noonUtc(draft.day).getTime()) / 86_400_000) + 1)) });
        }} /></label>
      ) : (
        <div className="cal-form-times">
          <label>Starts<input type="time" required value={draft.start} onChange={(e) => { const start = e.currentTarget.value; setDraft((was) => moveStart(was, start)); }} /></label>
          <label>Ends<input type="time" required value={draft.end} onChange={(e) => set({ end: e.currentTarget.value })} /></label>
        </div>
      )}
      {problem ? <p role="alert">{problem}</p> : null}
      <button type="submit" className="cal-form-save" disabled={busy || !draft.title.trim() || !draft.day}>{event ? 'Save' : 'Add to calendar'}</button>
      <button type="button" disabled={busy} onClick={onCancel}>Cancel</button>
      {event ? <button type="button" className="cal-form-remove" disabled={busy} onClick={() => (sure ? void send(() => api.calendarRemove(event.id), ['removed', 'gone'], day) : setSure(true))}>{sure ? 'Tap again to remove' : 'Remove event'}</button> : null}
    </form>
  );
}
