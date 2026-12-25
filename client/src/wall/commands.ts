/**
 * The wall carries out commands queued for it (server/wall-commands.ts), read
 * every few seconds: show a page, wake the screen, turn it off, set brightness
 * or the speaker's volume. Screen and sound go through the Pi helper, the same
 * way the wall's own Settings do; off the Pi there is no helper, so only "show"
 * does anything. The first read only learns where the queue is, so a reload
 * never replays old commands.
 */
import { call } from '../api.ts';
import { DISPLAY_EVENT, helperDo } from './settings/helper.ts';

const EVERY_MS = 3000;

export type WallShowView = 'home' | 'day' | 'family' | 'house' | 'note' | 'music' | 'watch';
type Command =
  | { id: number; kind: 'show'; view: WallShowView }
  | { id: number; kind: 'wake' }
  | { id: number; kind: 'screen'; on: boolean }
  | { id: number; kind: 'brightness'; level: number }
  | { id: number; kind: 'volume'; level: number }
  | { id: number; kind: 'spotify'; do: 'play' | 'pause' | 'next' | 'prev'; uri?: string };

async function carryOut(c: Command, show: (view: WallShowView) => void): Promise<void> {
  switch (c.kind) {
    case 'show':
      await helperDo('/display/wake');
      show(c.view);
      break;
    case 'wake':
      await helperDo('/display/wake');
      break;
    case 'screen':
      await helperDo('/display/screen', { on: c.on });
      break;
    case 'brightness':
      await helperDo('/display/brightness', { level: c.level });
      break;
    case 'volume':
      await helperDo('/audio/volume', { level: c.level });
      break;
    case 'spotify':
      // The helper's "again" is what plays a named thing, taking the speaker over first.
      await helperDo('/media/spotify', c.uri ? { do: 'again', uri: c.uri } : { do: c.do });
      break;
  }
  window.dispatchEvent(new Event(DISPLAY_EVENT));
}

/** Starts reading commands; returns its stop, for a useEffect. */
export function startWallCommands(show: (view: WallShowView) => void): () => void {
  let after: number | null = null;
  let live = true;
  let busy = false;
  const read = async () => {
    if (busy) return;
    busy = true;
    try {
      const q = after === null ? '' : `?after=${after}`;
      const res = await call<{ commands: Command[]; last: number }>(`/api/panel/wall/commands${q}`);
      if (!live) return;
      for (const c of res.commands) await carryOut(c, show);
      after = res.last;
    } catch {
      /* the next read tries again */
    } finally {
      busy = false;
    }
  };
  void read();
  const t = window.setInterval(() => void read(), EVERY_MS);
  return () => { live = false; window.clearInterval(t); };
}
