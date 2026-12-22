/**
 * "Hey Gonzi" on the wall: the Pi listens (examples/pi-gonzi/gonzi_wake.py)
 * and this page asks it whether it has heard its name, then does what the
 * button does. No audio comes to this page.
 */
import { useEffect, useRef } from 'react';
import { WAKE_URL } from '../settings/ears.ts';

const EVERY_MS = 400;
/** A screen with no Pi behind it asks once a minute. */
const AWAY_MS = 60_000;
/** A hearing older than this was said to a page that was not there. */
export const FRESH_MS = 5000;

/** Whether this answer of the Pi's is a call to act on now; `null` when there is nothing to clear. */
export function wakeCall(answer: { heard?: unknown; at?: unknown } | null, now: number): 'act' | 'stale' | null {
  if (answer?.heard !== true) return null;
  return typeof answer.at === 'number' && now - answer.at * 1000 < FRESH_MS ? 'act' : 'stale';
}

export function useHeyGonzi(onCall: () => void, listening: boolean): void {
  const call = useRef(onCall);
  call.current = onCall;
  useEffect(() => {
    if (!listening) return undefined;
    let live = true;
    let timer = 0;
    let missed = 0;
    const look = async () => {
      try {
        const res = await fetch(`${WAKE_URL}/heard`, { signal: AbortSignal.timeout(3000) });
        const found = wakeCall(res.ok ? await res.json() : null, Date.now());
        missed = 0;
        if (found && live) {
          await fetch(`${WAKE_URL}/ack`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(2000) });
          if (found === 'act' && live) call.current();
        }
      } catch {
        missed += 1;
      }
      if (live) timer = window.setTimeout(look, missed > 3 ? AWAY_MS : EVERY_MS);
    };
    void look();
    return () => { live = false; window.clearTimeout(timer); };
  }, [listening]);
}
