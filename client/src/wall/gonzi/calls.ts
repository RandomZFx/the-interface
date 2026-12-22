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
};

export async function gonziReady(): Promise<boolean> {
  try {
    const r = await call<{ ready: boolean }>('/api/panel/gonzi');
    return r.ready === true;
  } catch {
    return false;
  }
}

export async function gonziTurn(audio: Blob, conversationId: string | null): Promise<GonziReply> {
  const q = conversationId && /^[A-Za-z0-9_-]{1,40}$/.test(conversationId) ? `?conversation=${encodeURIComponent(conversationId)}` : '';
  return call<GonziReply>(`/api/panel/gonzi/turn${q}`, {
    method: 'POST',
    headers: { 'content-type': 'audio/wav' },
    body: audio,
    signal: AbortSignal.timeout(120_000),
  });
}

export async function gonziDecide(id: string, decision: 'confirm' | 'decline'): Promise<{ status: string; result?: string }> {
  return call<{ status: string; result?: string }>('/api/panel/gonzi/decide', {
    method: 'POST',
    body: JSON.stringify({ id, decision }),
    signal: AbortSignal.timeout(60_000),
  });
}

/** Piper's WAV for a reply; null when Gonzi has no Piper voice, or 204. */
export async function gonziSpeak(text: string, language: string): Promise<Blob | null> {
  const res = await fetch('/api/panel/gonzi/speak', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text: text.slice(0, 600), language: language === 'es' ? 'es' : 'en' }),
    signal: AbortSignal.timeout(30_000),
  });
  if (res.status === 204) return null;
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { message?: unknown } | null;
    throw new Error(typeof body?.message === 'string' ? body.message : `Gonzi said no (${res.status}).`);
  }
  return res.blob();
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
