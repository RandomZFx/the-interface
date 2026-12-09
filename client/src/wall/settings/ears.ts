/**
 * Gonzi's ears on the kitchen Pi (examples/pi-gonzi/gonzi_ears.py), as the
 * wall calls them: at 127.0.0.1 on the Pi only. Off the Pi there are none, and
 * every call says so rather than throwing.
 */
export const EARS_URL = 'http://127.0.0.1:7783';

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
