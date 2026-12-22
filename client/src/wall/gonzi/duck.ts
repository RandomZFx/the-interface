/**
 * The music turns down while Gonzi listens and talks. The Pi lowers Spotify,
 * AirPlay and the rest (examples/pi-gonzi/gonzi_duck.py); the wall lowers its
 * own library player, and holds a YouTube video that is still playing.
 */
import { mediaNow, youtubeDo } from '../media/media.ts';
import { earsDo } from '../settings/ears.ts';
import type { GonziPhase } from './flow.ts';

/** The library player's volume while Gonzi has the floor, from 0 to 1. */
export const DUCKED_VOLUME = 0.1;
/** The Pi puts the sound back by itself after 90 s, so a long talk asks again. */
const AGAIN_MS = 30_000;

let ducked = false;

export function musicVolume(): number {
  return ducked ? DUCKED_VOLUME : 1;
}

export function ducks(phase: GonziPhase): boolean {
  return phase === 'listening' || phase === 'thinking' || phase === 'speaking' || phase === 'confirm';
}

/** Turn the sound down; the returned function puts it back. */
export function duck(): () => void {
  ducked = true;
  const video = Boolean(mediaNow()?.youtube.now?.playing);
  if (video) void youtubeDo('pause');
  void earsDo('/duck', { on: true });
  const again = setInterval(() => void earsDo('/duck', { on: true }), AGAIN_MS);
  return () => {
    clearInterval(again);
    ducked = false;
    void earsDo('/duck', { on: false });
    if (video) void youtubeDo('play');
  };
}
