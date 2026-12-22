/**
 * Gonzi at the kitchen wall (2026-12): the wall's way to the house's AI companion.
 *
 * The Pi records one thing said into its microphone (examples/pi-gonzi) and the
 * wall page posts that WAV here. This server, never the browser, holds the wall
 * key and talks to Gonzi, so nothing on the wall page can be lifted to reach
 * Gonzi from anywhere else. Wall networks only (BURROW_WALL_NETS).
 *
 *   GONZI_URL       Gonzi's address, e.g. https://192.168.4.2:7790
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

async function call(cfg: GonziConfig, path: string, body: BodyInit, type: string, timeoutMs: number, stop?: AbortSignal): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(`${cfg.url}${path}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${cfg.key}`, 'x-gonzi': '1', 'content-type': type },
      body,
      signal: stop ? AbortSignal.any([stop, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs),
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
  /** They signed off: say the goodbye and close. */
  end: boolean;
};

async function hear(cfg: GonziConfig, audio: Uint8Array): Promise<{ text: string; language: 'en' | 'es' }> {
  const res = await call(cfg, '/api/device/hear', audio as Uint8Array<ArrayBuffer>, 'audio/wav', 60_000);
  const heard = (await res.json()) as { text?: unknown; language?: unknown };
  return { text: typeof heard.text === 'string' ? heard.text.trim() : '', language: heard.language === 'es' ? 'es' : 'en' };
}

function ask(cfg: GonziConfig, text: string, language: string, conversationId: string | null, stream: boolean, stop?: AbortSignal): Promise<Response> {
  const body = JSON.stringify({ text, language, ...(conversationId ? { conversationId } : {}), ...(stream ? { stream: true } : {}) });
  return call(cfg, '/api/device/turn', body, 'application/json', 120_000, stop);
}

function replyFrom(t: Partial<GonziReply>, heard: string, language: string, conversationId: string | null): GonziReply {
  return {
    heard,
    language,
    conversationId: typeof t.conversationId === 'string' ? t.conversationId : conversationId,
    reply: typeof t.reply === 'string' ? t.reply : '',
    state: t.state === 'happy' || t.state === 'confused' ? t.state : 'idle',
    tools: Array.isArray(t.tools) ? t.tools.filter((x): x is string => typeof x === 'string').slice(0, 10) : [],
    confirm: t.confirm && typeof t.confirm.id === 'string' && typeof t.confirm.summary === 'string' ? { id: t.confirm.id, summary: t.confirm.summary } : null,
    error: typeof t.error === 'string' ? t.error : null,
    end: t.end === true,
  };
}

const nothingHeard = (language: string, conversationId: string | null): GonziReply => ({ heard: '', language, conversationId, reply: '', state: 'idle', tools: [], confirm: null, error: null, end: false });

/** What was said (a WAV) → what Gonzi heard → Gonzi's whole answer. */
export async function gonziTurn(cfg: GonziConfig, audio: Uint8Array, conversationId: string | null): Promise<GonziReply> {
  const { text, language } = await hear(cfg, audio);
  if (!text) return nothingHeard(language, conversationId);
  const res = await ask(cfg, text, language, conversationId, false);
  return replyFrom((await res.json()) as Partial<GonziReply>, text, language, conversationId);
}

async function* lines(body: AsyncIterable<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  let held = '';
  for await (const chunk of body) {
    held += decoder.decode(chunk, { stream: true });
    const parts = held.split('\n');
    held = parts.pop() ?? '';
    for (const part of parts) if (part.trim()) yield part;
  }
  if (held.trim()) yield held;
}

/**
 * The same turn, told as it happens, one JSON object a line: `heard`, a `say`
 * for each sentence Gonzi finishes writing, then `done` with the whole reply,
 * or `failed`. Hearing happens before this returns, so a wall that Gonzi
 * cannot hear gets an ordinary error.
 */
export async function gonziTurnStream(cfg: GonziConfig, audio: Uint8Array, conversationId: string | null): Promise<ReadableStream<Uint8Array>> {
  const { text, language } = await hear(cfg, audio);
  const stop = new AbortController();
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const enc = new TextEncoder();
      const line = (o: object) => {
        try {
          controller.enqueue(enc.encode(`${JSON.stringify(o)}\n`));
        } catch {}
      };
      try {
        if (!text) return line({ type: 'done', ...nothingHeard(language, conversationId) });
        line({ type: 'heard', heard: text, language });
        const res = await ask(cfg, text, language, conversationId, true, stop.signal);
        // A Gonzi that does not stream answers with one object: that is the whole turn.
        if (!res.headers.get('content-type')?.includes('ndjson') || !res.body) {
          return line({ type: 'done', ...replyFrom((await res.json()) as Partial<GonziReply>, text, language, conversationId) });
        }
        for await (const raw of lines(res.body as unknown as AsyncIterable<Uint8Array>)) {
          const event = JSON.parse(raw) as Partial<GonziReply> & { type?: unknown; text?: unknown };
          if (event.type === 'say' && typeof event.text === 'string') line({ type: 'say', text: event.text.slice(0, 600) });
          else if (event.type === 'done') return line({ type: 'done', ...replyFrom(event, text, language, conversationId) });
          else if (event.type === 'failed') break;
        }
        line({ type: 'failed', error: "Gonzi didn't finish answering." });
      } catch (e) {
        line({ type: 'failed', error: e instanceof GonziError ? e.message : "Gonzi didn't finish answering." });
      } finally {
        try {
          controller.close();
        } catch {}
      }
    },
    cancel() {
      stop.abort();
    },
  });
}

/** "Yes, do it" or "no" to a "shall I?" Gonzi asked on the wall. */
export async function gonziDecide(cfg: GonziConfig, id: string, decision: 'confirm' | 'decline'): Promise<{ status: string; result?: string }> {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new GonziError('no such question', 400);
  const r = await call(cfg, `/api/device/actions/${id}`, JSON.stringify({ decision }), 'application/json', 60_000);
  const j = (await r.json()) as { status?: unknown; result?: unknown };
  return { status: typeof j.status === 'string' ? j.status : 'unknown', ...(typeof j.result === 'string' ? { result: j.result.slice(0, 500) } : {}) };
}

export type GonziReminder = { id: string; text: string; dueAt: number };

/** Reminders that have come due and nobody has closed: the wall profile's own and the shared ones. */
export async function gonziReminders(cfg: GonziConfig): Promise<GonziReminder[]> {
  const r = await call(cfg, '/api/device/reminders', '{}', 'application/json', 8_000);
  const j = (await r.json()) as { reminders?: unknown };
  return (Array.isArray(j.reminders) ? j.reminders : []).slice(0, 10).flatMap((x: Partial<GonziReminder>) =>
    typeof x?.id === 'string' && typeof x.text === 'string' && typeof x.dueAt === 'number' ? [{ id: x.id, text: x.text.slice(0, 300), dueAt: x.dueAt }] : []);
}

export async function gonziReminderSeen(cfg: GonziConfig, id: string): Promise<void> {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new GonziError('no such reminder', 400);
  await call(cfg, `/api/device/reminders/${id}/seen`, '{}', 'application/json', 8_000);
}

/** Gonzi's own voice (Piper) for a reply, and how much faster to play it; null when Gonzi has no Piper voice set. */
export async function gonziSpeak(cfg: GonziConfig, text: string, language: string): Promise<{ wav: Uint8Array; pitch: number } | null> {
  try {
    const r = await call(cfg, '/api/device/speak', JSON.stringify({ text: text.slice(0, 600), language: language === 'es' ? 'es' : 'en' }), 'application/json', 30_000);
    const pitch = Number(r.headers.get('x-gonzi-pitch')) || 1;
    return { wav: new Uint8Array(await r.arrayBuffer()), pitch: Math.min(2, Math.max(0.5, pitch)) };
  } catch (e) {
    if (e instanceof GonziError && e.status === 409) return null;
    throw e;
  }
}
