import type { TaskRule } from './tasks-words.ts';

/**
 * One line, as a person would say it, into a task (2026-12): "take out trash
 * every tuesday and friday", "call the dentist tomorrow for Alex", "rent
 * monthly on the 1st". The words that say when and who are taken out of the
 * name; whatever is not understood stays in it, so nothing typed is lost.
 * Used as someone types, so they see what the house heard before they add it.
 */
export type TodoPerson = { id: string; name: string };
export type ParsedTodo = { name: string; rule: TaskRule; who: string[] };

const DAY: Record<string, number> = { sun: 0, sunday: 0, mon: 1, monday: 1, tue: 2, tues: 2, tuesday: 2, wed: 3, wednesday: 3, thu: 4, thur: 4, thurs: 4, thursday: 4, fri: 5, friday: 5, sat: 6, saturday: 6 };
const MONTH = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const D = '(?:sun(?:day)?|mon(?:day)?|tues?(?:day)?|wed(?:nesday)?|thu(?:rs?(?:day)?)?|fri(?:day)?|sat(?:urday)?)s?';
const LIST = `${D}(?:(?:\\s*,\\s*(?:and\\s+)?|\\s+and\\s+|\\s*&\\s*|\\s+)${D})*`;
const dayNumber = (word: string) => DAY[word.toLowerCase()] ?? DAY[word.toLowerCase().replace(/s$/, '')];
const dayNumbers = (text: string) => [...new Set([...text.matchAll(new RegExp(D, 'gi'))].map((m) => dayNumber(m[0])!))].sort((a, b) => a - b);

const shift = (day: string, n: number) => { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const weekday = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();
/** The next such weekday, today included. */
const coming = (today: string, wanted: number) => shift(today, (wanted - weekday(today) + 7) % 7);
function dateOf(today: string, month: number, date: number): string | null {
  for (const year of [Number(today.slice(0, 4)), Number(today.slice(0, 4)) + 1]) {
    const day = `${year}-${String(month + 1).padStart(2, '0')}-${String(date).padStart(2, '0')}`;
    const real = new Date(`${day}T12:00:00Z`);
    if (Number.isNaN(real.getTime()) || real.toISOString().slice(0, 10) !== day) continue;
    if (day >= today) return day;
  }
  return null;
}

type When = [RegExp, (m: RegExpMatchArray, today: string) => TaskRule | null];
const every = (n: number) => Math.min(365, Math.max(1, n));
const WHEN: When[] = [
  [/\b(?:every ?day|daily|each day)\b/i, () => ({ freq: 'daily', interval: 1 })],
  [/\bevery other day\b/i, () => ({ freq: 'daily', interval: 2 })],
  [/\bevery (\d{1,3}) days\b/i, (m) => ({ freq: 'daily', interval: every(Number(m[1])) })],
  [/\b(?:every |on )?weekdays\b|\bevery weekday\b/i, () => ({ freq: 'weekly', interval: 1, weekdays: [1, 2, 3, 4, 5] })],
  [/\b(?:every |on )?weekends\b|\bevery weekend\b/i, () => ({ freq: 'weekly', interval: 1, weekdays: [0, 6] })],
  [new RegExp(`\\b(?:every other|every 2 weeks on) (${LIST})\\b`, 'i'), (m) => ({ freq: 'weekly', interval: 2, weekdays: dayNumbers(m[1]!) })],
  [new RegExp(`\\b(?:every|each|weekly on) (${LIST})\\b`, 'i'), (m) => ({ freq: 'weekly', interval: 1, weekdays: dayNumbers(m[1]!) })],
  [/\bevery other week\b/i, (_m, today) => ({ freq: 'weekly', interval: 2, weekdays: [weekday(today)] })],
  [/\bevery (\d{1,2}) weeks\b/i, (m, today) => ({ freq: 'weekly', interval: every(Number(m[1])), weekdays: [weekday(today)] })],
  [/\b(?:weekly|every week)\b/i, (_m, today) => ({ freq: 'weekly', interval: 1, weekdays: [weekday(today)] })],
  [/\b(?:monthly|every month)(?: on)?(?: the)? (\d{1,2})(?:st|nd|rd|th)?\b/i, (m) => (Number(m[1]) >= 1 && Number(m[1]) <= 31 ? { freq: 'monthly', interval: 1, monthday: Number(m[1]) } : null)],
  [/\b(?:on )?the (\d{1,2})(?:st|nd|rd|th)? (?:of )?(?:every|each) month\b/i, (m) => (Number(m[1]) >= 1 && Number(m[1]) <= 31 ? { freq: 'monthly', interval: 1, monthday: Number(m[1]) } : null)],
  [/\b(?:monthly|every month)\b/i, (_m, today) => ({ freq: 'monthly', interval: 1, monthday: Number(today.slice(8)) })],
  // "fridays", "on mondays and thursdays": a plural day is every one of them.
  [/\b(?:on )?((?:(?:sun|mon|tues|wednes|thurs|fri|satur)days)(?:(?:,? and |, | & )(?:sun|mon|tues|wednes|thurs|fri|satur)days)*)\b/i, (m) => ({ freq: 'weekly', interval: 1, weekdays: dayNumbers(m[1]!) })],
  [/\b(?:today|tonight)\b/i, (_m, today) => ({ freq: 'once', date: today })],
  [/\btomorrow\b/i, (_m, today) => ({ freq: 'once', date: shift(today, 1) })],
  [/\bin (\d{1,3}) days\b/i, (m, today) => ({ freq: 'once', date: shift(today, Number(m[1])) })],
  [/\bnext week\b/i, (_m, today) => ({ freq: 'once', date: shift(today, 7) })],
  [new RegExp(`\\b(?:on |by |this )(${D})\\b`, 'i'), (m, today) => ({ freq: 'once', date: coming(today, dayNumber(m[1]!)!) })],
  [new RegExp(`\\bnext (${D})\\b`, 'i'), (m, today) => ({ freq: 'once', date: coming(shift(today, 1), dayNumber(m[1]!)!) })],
  [/\b(?:on |by )?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* (\d{1,2})(?:st|nd|rd|th)?\b/i, (m, today) => { const date = dateOf(today, MONTH.indexOf(m[1]!.toLowerCase()), Number(m[2])); return date ? { freq: 'once', date } : null; }],
  // A bare weekday, said in full, at the very end: "laundry friday" (and never "watch the sun").
  [/\s((?:sun|mon|tues|wednes|thurs|fri|satur)day)$/i, (m, today) => ({ freq: 'once', date: coming(today, dayNumber(m[1]!)!) })],
];

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function parseTodo(input: string, people: readonly TodoPerson[], today: string): ParsedTodo {
  let text = input.trim().replace(/\s+/g, ' ');
  let who: string[] = [];
  const take = (re: RegExp) => { const m = text.match(re); if (m) text = `${text.slice(0, m.index)} ${text.slice(m.index! + m[0].length)}`.replace(/\s+/g, ' ').trim(); return m; };
  if (people.length > 1 && take(/(?:\bfor (?:both(?: of us)?|us both|everyone)\b|@both\b)/i)) who = people.map((p) => p.id);
  else {
    for (const person of people) if (take(new RegExp(`(?:@|\\bfor )${escape(person.name)}\\b`, 'i'))) who.push(person.id);
    // "for Alex and Sam": the second name is left behind an "and".
    if (who.length) for (const person of people) if (!who.includes(person.id) && take(new RegExp(`\\band @?${escape(person.name)}\\b`, 'i'))) who.push(person.id);
  }
  let rule: TaskRule = { freq: 'once', date: today };
  for (const [re, make] of WHEN) {
    const m = text.match(re);
    const made = m && make(m, today);
    if (!made) continue;
    const rest = `${text.slice(0, m.index)} ${text.slice(m.index! + m[0].length)}`.replace(/\s+/g, ' ').replace(/[\s,]+$/, '').trim();
    if (!rest) break; // the words are the whole task ("Friday"): keep them as its name
    text = rest;
    rule = made;
    break;
  }
  return { name: text ? text[0]!.toUpperCase() + text.slice(1) : '', rule, who };
}

const NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** A day as it is said from today: "Today", "Tomorrow", "Friday" inside a week, else "December 14". */
export function dayWords(day: string, today: string): string {
  if (day === today) return 'Today';
  if (day === shift(today, 1)) return 'Tomorrow';
  if (day === shift(today, -1)) return 'Yesterday';
  if (day > shift(today, -7) && day < shift(today, 7)) return NAMES[weekday(day)]!;
  return `${MONTHS[Number(day.slice(5, 7)) - 1]} ${Number(day.slice(8))}`;
}
