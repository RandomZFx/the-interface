/**
 * The wall's three calls to Gonzi (server/gonzi.ts) and the optional pause of
 * the Pi's wake word so Gonzi's own voice does not wake him. Speak is a WAV,
 * so it does not go through `call` (which always reads JSON).
 */
import { call } from '../../api.ts';
import { WAKE_URL } from '../settings/ears.ts';
import type { GonziConfirm } from './flow.ts';

export type GonziReply = {
  heard: string;
  language: string;
  conversationId: string | null;
  reply: string;
  state: 'happy' | 'confused' | 'idle';
  tools: string[];
  confirm: GonziConfirm | null;
  error: string | null;
  /** They signed off: say the goodbye and close. */
  end?: boolean;
};

export async function gonziReady(): Promise<boolean> {
  try {
    const r = await call<{ ready: boolean }>('/api/panel/gonzi');
    return r.ready === true;
  } catch {
    return false;
  }
}

export type GonziDue = { id: string; text: string; dueAt: number };

// Plain fetches: `call` counts a POST as a change and would refresh the board at every check.
const post = (path: string, body: unknown) =>
  fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000) });

/** Reminders that are due; null when nothing answered. */
export async function gonziReminders(): Promise<GonziDue[] | null> {
  try {
    const res = await post('/api/panel/gonzi/reminders', {});
    return res.ok ? ((await res.json()) as { reminders: GonziDue[] }).reminders : null;
  } catch {
    return null;
  }
}

export async function gonziReminderSeen(id: string): Promise<void> {
  try {
    await post('/api/panel/gonzi/reminders/seen', { id });
  } catch {
    /* still due: the next check brings it back */
  }
}

type TurnLine =
  | { type: 'heard'; heard: string; language: string }
  | { type: 'say'; text: string }
  | ({ type: 'done' } & GonziReply)
  | { type: 'failed'; error: string };

/**
 * One turn. `onSay` gets each sentence as Gonzi finishes writing it; the
 * answer is the whole reply, once he is done.
 */
export async function gonziTurn(
  audio: Blob,
  conversationId: string | null,
  onSay: (text: string, heard: string, language: string) => void,
  /** Cut off by his name: the answer is dropped and Gonzi stops writing it. */
  stop?: AbortSignal,
): Promise<GonziReply> {
  const q = conversationId && /^[A-Za-z0-9_-]{1,40}$/.test(conversationId) ? `&conversation=${encodeURIComponent(conversationId)}` : '';
  const res = await fetch(`/api/panel/gonzi/turn?stream=1${q}`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'audio/wav' },
    body: audio,
    signal: stop ? AbortSignal.any([stop, AbortSignal.timeout(120_000)]) : AbortSignal.timeout(120_000),
  });
  if (!res.ok) await refused(res);
  return readTurn(res, onSay);
}

/** The server's lines (server/gonzi.ts), or one whole object from a server that does not stream. */
export async function readTurn(res: Response, onSay: (text: string, heard: string, language: string) => void): Promise<GonziReply> {
  if (!res.headers.get('content-type')?.includes('ndjson') || !res.body) return (await res.json()) as GonziReply;
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let held = '';
  let heard = '';
  let language = 'en';
  for (;;) {
    const { done, value } = await reader.read();
    held += value ? decoder.decode(value, { stream: true }) : '';
    const parts = held.split('\n');
    held = done ? '' : (parts.pop() ?? '');
    for (const part of parts) {
      if (!part.trim()) continue;
      const line = JSON.parse(part) as TurnLine;
      if (line.type === 'heard') ({ heard, language } = line);
      else if (line.type === 'say') onSay(line.text, heard, language);
      else if (line.type === 'failed') throw new Error(line.error);
      else if (line.type === 'done') return line;
    }
    if (done) throw new Error("Gonzi didn't finish answering.");
  }
}

async function refused(res: Response): Promise<never> {
  const body = (await res.json().catch(() => null)) as { message?: unknown } | null;
  throw new Error(typeof body?.message === 'string' ? body.message : `Gonzi said no (${res.status}).`);
}

export async function gonziDecide(id: string, decision: 'confirm' | 'decline'): Promise<{ status: string; result?: string }> {
  return call<{ status: string; result?: string }>('/api/panel/gonzi/decide', {
    method: 'POST',
    body: JSON.stringify({ id, decision }),
    signal: AbortSignal.timeout(60_000),
  });
}

export type Spoken = { wav: Blob; pitch: number };

/** Piper's WAV for a reply, and how much faster to play it; null when Gonzi has no Piper voice, or 204. */
export async function gonziSpeak(text: string, language: string): Promise<Spoken | null> {
  const res = await fetch('/api/panel/gonzi/speak', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text: text.slice(0, 600), language: language === 'es' ? 'es' : 'en' }),
    signal: AbortSignal.timeout(30_000),
  });
  if (res.status === 204) return null;
  if (!res.ok) await refused(res);
  return { wav: await res.blob(), pitch: Number(res.headers.get('x-gonzi-pitch')) || 1 };
}

/** Pause "Hey Gonzi" while Gonzi talks back. Missing wake is fine. */
export async function wakePause(ms: number): Promise<void> {
  try {
    await fetch(`${WAKE_URL}/pause`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ms: Math.max(0, Math.min(60_000, Math.round(ms))) }),
      signal: AbortSignal.timeout(2000),
    });
  } catch {
    /* the wake listener is optional */
  }
}

export function failedWords(error: unknown): string {
  if (error && typeof error === 'object' && 'message' in error && typeof (error as { message: unknown }).message === 'string') {
    const message = (error as { message: string }).message.trim();
    if (message) return message.slice(0, 300);
  }
  return "Gonzi isn't answering right now.";
}
