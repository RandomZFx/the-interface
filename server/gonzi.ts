/**
 * Gonzi at the kitchen wall (2026-12): the wall's way to the house's AI companion.
 *
 * The Pi records one thing said into its microphone (examples/pi-gonzi) and the
 * wall page posts that WAV here. This server, never the browser, holds the wall
 * key and talks to Gonzi, so nothing on the wall page can be lifted to reach
 * Gonzi from anywhere else. Wall networks only (BURROW_WALL_NETS).
 *
 *   GONZI_URL       Gonzi's address, e.g. https://192.168.1.85:7790
 *   GONZI_WALL_KEY  the key made in Gonzi → Admin → Integrations → Kitchen wall
 *   GONZI_CA        a file holding Gonzi's own TLS certificate (PEM): Gonzi's
 *                   certificate is its own, so the server trusts it and nothing else
 *
 * Nothing said is stored or logged here.
 */
import { readFileSync } from 'node:fs';

export type GonziConfig = { url: string; key: string; ca: string | null };

export function gonziConfig(env: Record<string, string | undefined> = process.env): GonziConfig | null {
  const key = env.GONZI_WALL_KEY?.trim() ?? '';
  let url = '';
  try {
    const u = new URL(env.GONZI_URL?.trim() ?? '');
    if ((u.protocol === 'https:' || u.protocol === 'http:') && !u.username && !u.password) url = u.origin;
  } catch {}
  if (!url || !/^gw_[A-Za-z0-9_-]{20,80}$/.test(key)) return null;
  let ca: string | null = null;
  if (env.GONZI_CA) {
    try {
      ca = readFileSync(env.GONZI_CA, 'utf8');
    } catch {
      return null;
    }
  }
  return { url, key, ca };
}

export class GonziError extends Error {
  constructor(message: string, readonly status = 502) {
    super(message);
  }
}

async function call(cfg: GonziConfig, path: string, body: BodyInit, type: string, timeoutMs: number): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(`${cfg.url}${path}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${cfg.key}`, 'x-gonzi': '1', 'content-type': type },
      body,
      signal: AbortSignal.timeout(timeoutMs),
      ...(cfg.ca ? { tls: { ca: cfg.ca } } : {}),
    } as RequestInit);
  } catch {
    throw new GonziError("Gonzi isn't answering right now.", 503);
  }
  if (!res.ok) {
    const msg = await res.json().then((j: { error?: unknown }) => (typeof j.error === 'string' ? j.error : ''), () => '');
    throw new GonziError(msg.slice(0, 300) || `Gonzi said no (${res.status}).`, res.status === 401 ? 503 : res.status >= 500 ? 502 : res.status);
  }
  return res;
}

export type GonziReply = {
  heard: string;
  language: string;
  conversationId: string | null;
  reply: string;
  state: 'happy' | 'confused' | 'idle';
  tools: string[];
  confirm: { id: string; summary: string } | null;
  error: string | null;
};

/** What was said (a WAV) → what Gonzi heard → Gonzi's whole answer. */
export async function gonziTurn(cfg: GonziConfig, audio: Uint8Array, conversationId: string | null): Promise<GonziReply> {
  const heardRes = await call(cfg, '/api/device/hear', audio as Uint8Array<ArrayBuffer>, 'audio/wav', 60_000);
  const heard = (await heardRes.json()) as { text?: unknown; language?: unknown };
  const text = typeof heard.text === 'string' ? heard.text.trim() : '';
  const language = heard.language === 'es' ? 'es' : 'en';
  if (!text) return { heard: '', language, conversationId, reply: '', state: 'idle', tools: [], confirm: null, error: null };
  const turnRes = await call(cfg, '/api/device/turn', JSON.stringify({ text, language, ...(conversationId ? { conversationId } : {}) }), 'application/json', 120_000);
  const t = (await turnRes.json()) as Partial<GonziReply>;
  return {
    heard: text,
    language,
    conversationId: typeof t.conversationId === 'string' ? t.conversationId : conversationId,
    reply: typeof t.reply === 'string' ? t.reply : '',
    state: t.state === 'happy' || t.state === 'confused' ? t.state : 'idle',
    tools: Array.isArray(t.tools) ? t.tools.filter((x): x is string => typeof x === 'string').slice(0, 10) : [],
    confirm: t.confirm && typeof t.confirm.id === 'string' && typeof t.confirm.summary === 'string' ? { id: t.confirm.id, summary: t.confirm.summary } : null,
    error: typeof t.error === 'string' ? t.error : null,
  };
}

/** "Yes, do it" or "no" to a "shall I?" Gonzi asked on the wall. */
export async function gonziDecide(cfg: GonziConfig, id: string, decision: 'confirm' | 'decline'): Promise<{ status: string; result?: string }> {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new GonziError('no such question', 400);
  const r = await call(cfg, `/api/device/actions/${id}`, JSON.stringify({ decision }), 'application/json', 60_000);
  const j = (await r.json()) as { status?: unknown; result?: unknown };
  return { status: typeof j.status === 'string' ? j.status : 'unknown', ...(typeof j.result === 'string' ? { result: j.result.slice(0, 500) } : {}) };
}

/** Gonzi's own voice (Piper) for a reply; null when Gonzi has no Piper voice set. */
export async function gonziSpeak(cfg: GonziConfig, text: string, language: string): Promise<Uint8Array | null> {
  try {
    const r = await call(cfg, '/api/device/speak', JSON.stringify({ text: text.slice(0, 600), language: language === 'es' ? 'es' : 'en' }), 'application/json', 30_000);
    return new Uint8Array(await r.arrayBuffer());
  } catch (e) {
    if (e instanceof GonziError && e.status === 409) return null;
    throw e;
  }
}
