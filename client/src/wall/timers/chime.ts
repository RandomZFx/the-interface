import { useEffect } from 'react';
import { WALL_PREVIEW } from '../preview.ts';

/** The alarm: three rising notes, every two seconds, for as long as it rings. */
const NOTES = [880, 1108.7, 1318.5] as const;
const EVERY_MS = 2_000;

/** Ring out loud while a timer is done and nobody has stopped it (never from a desk's preview). */
export function useTimerChime(ringing: boolean): void {
  useEffect(() => {
    if (!ringing || WALL_PREVIEW || typeof AudioContext === 'undefined') return;
    const audio = new AudioContext();
    const play = () => {
      NOTES.forEach((hz, i) => {
        const at = audio.currentTime + i * 0.22;
        const note = audio.createOscillator();
        const level = audio.createGain();
        note.type = 'triangle';
        note.frequency.value = hz;
        level.gain.setValueAtTime(0.0001, at);
        level.gain.exponentialRampToValueAtTime(0.6, at + 0.02);
        level.gain.exponentialRampToValueAtTime(0.0001, at + 0.5);
        note.connect(level).connect(audio.destination);
        note.start(at);
        note.stop(at + 0.55);
      });
    };
    void audio.resume().catch(() => undefined);
    play();
    const again = setInterval(play, EVERY_MS);
    return () => {
      clearInterval(again);
      void audio.close().catch(() => undefined);
    };
  }, [ringing]);
}
