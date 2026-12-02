import { useEffect, useRef } from 'react';
import { api } from '../../api.ts';

const SUMMON_POLL_MS = 3000;

/**
 * While the wall is NOT showing Watch, read the Watch player every few seconds;
 * when a phone starts a video (the player's seq moves and it is playing), call
 * `open` so the wall brings the player up by itself. The first read only
 * remembers where the player is, so a reload never jumps into an old video.
 */
export function useWatchSummons(enabled: boolean, open: () => void): void {
  const lastSeq = useRef<number | null>(null);
  const go = useRef(open);
  go.current = open;
  useEffect(() => {
    if (!enabled) { lastSeq.current = null; return; }
    let live = true;
    const read = async () => {
      try {
        const state = await api.panelWatchState();
        if (!live) return;
        const seq = state.player.seq;
        if (lastSeq.current !== null && seq !== lastSeq.current && state.player.status === 'playing') go.current();
        lastSeq.current = seq;
      } catch { /* the next read tries again */ }
    };
    void read();
    const id = window.setInterval(read, SUMMON_POLL_MS);
    return () => { live = false; window.clearInterval(id); };
  }, [enabled]);
}
