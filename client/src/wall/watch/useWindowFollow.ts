import { useEffect, useRef } from 'react';
import { api } from '../../api.ts';
import { mediaNow, useMedia, youtubeClose, youtubeDo, youtubeOpen } from '../media/media.ts';
import { WALL_PREVIEW } from '../preview.ts';
import { follow, FOLLOW_START, type Follow } from './follow.ts';

const FOLLOW_MS = 2500;

/** On the Pi, play what phones send in the real YouTube window, and tell the house how it goes (follow.ts). */
export function useWindowFollow(): void {
  const here = useMedia() !== null && !WALL_PREVIEW;
  const state = useRef<Follow>(FOLLOW_START);
  useEffect(() => {
    if (!here) return;
    let live = true;
    let timer = 0;
    const look = async () => {
      try {
        const house = await api.panelWatchState();
        const media = mediaNow();
        if (live && media) {
          const { next, step } = follow(state.current, house, media.youtube, Date.now());
          state.current = next;
          if (step?.to === 'house') await api.panelWatchControl(step.act);
          else if (step?.act === 'open') await youtubeOpen(step.video);
          else if (step?.act === 'close') await youtubeClose();
          else if (step) await youtubeDo(step.act);
        }
      } catch { /* the next look tries again */ }
      if (live) timer = window.setTimeout(look, FOLLOW_MS);
    };
    void look();
    return () => { live = false; window.clearTimeout(timer); };
  }, [here]);
}
