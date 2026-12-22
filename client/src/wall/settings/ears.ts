/**
 * Gonzi's ears on the kitchen Pi (examples/pi-gonzi/gonzi_ears.py), as the
 * wall calls them: at 127.0.0.1 on the Pi only. Off the Pi there are none, and
 * every call says so rather than throwing.
 */
export const EARS_URL = 'http://127.0.0.1:7783';
/** Always-on "Hey Gonzi" on the Pi (examples/pi-gonzi/gonzi_wake.py). Optional. */
export const WAKE_URL = 'http://127.0.0.1:7784';

export type EarsMic = { name: string; label: string; bluetooth: boolean };
export type EarsStatus = { mics: EarsMic[]; mic: string | null; gain: number | null; state: 'idle' | 'listening' | 'testing' };
export type EarsLevel = { state: 'idle' | 'listening' | 'testing'; level: number; left: number | null };

export async function earsStatus(): Promise<EarsStatus | null> {
  try {
    const res = await fetch(`${EARS_URL}/status`, { signal: AbortSignal.timeout(10_000) });
    return res.ok ? ((await res.json()) as EarsStatus) : null;
  } catch {
    return null;
  }
}

export async function earsLevel(): Promise<EarsLevel | null> {
  try {
    const res = await fetch(`${EARS_URL}/level`, { signal: AbortSignal.timeout(2000) });
    return res.ok ? ((await res.json()) as EarsLevel) : null;
  } catch {
    return null;
  }
}

/** A POST to the ears; the answer, or null when there are no ears to ask. */
export async function earsDo(path: string, body: Record<string, unknown> = {}): Promise<{ ok?: boolean; error?: string } | null> {
  try {
    const res = await fetch(`${EARS_URL}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    return (await res.json()) as { ok?: boolean; error?: string };
  } catch {
    return null;
  }
}

export type EarsListen =
  | { kind: 'wav'; data: Blob }
  | { kind: 'empty' }
  | { kind: 'error'; error: string }
  | { kind: 'missing' };

/**
 * Record one thing said; answers when the room goes quiet (`pause` seconds)
 * or when `/stop` is posted. Up to a minute. 204 is nothing said.
 */
export async function earsListen(pause = 1.5, signal?: AbortSignal): Promise<EarsListen> {
  try {
    const res = await fetch(`${EARS_URL}/listen`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ pause }),
      signal: signal ?? AbortSignal.timeout(70_000),
    });
    if (res.status === 204) return { kind: 'empty' };
    if (res.status === 409) return { kind: 'error', error: 'Gonzi is already listening. Try again in a moment.' };
    if (res.status === 503) return { kind: 'error', error: 'No microphone: plug one in.' };
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: unknown } | null;
      return { kind: 'error', error: typeof body?.error === 'string' ? body.error : 'The microphone did not answer.' };
    }
    const data = await res.blob();
    return data.size ? { kind: 'wav', data } : { kind: 'empty' };
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return { kind: 'empty' };
    return { kind: 'missing' };
  }
}

export function earsStop(): Promise<{ ok?: boolean; error?: string } | null> {
  return earsDo('/stop');
}

export function earsCancel(): Promise<{ ok?: boolean; error?: string } | null> {
  return earsDo('/cancel');
}
