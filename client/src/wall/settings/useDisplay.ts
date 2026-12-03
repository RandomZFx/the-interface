import { useEffect, useState } from 'react';
import { WALL_PREVIEW } from '../preview.ts';
import { DISPLAY_EVENT, helperDo, helperStatus, inNight, type HelperStatus } from './helper.ts';

/**
 * The wall page's side of the display settings (2026-12):
 * - a monitor that takes no brightness over HDMI is dimmed by a black layer over
 *   the page, as dark as Settings says;
 * - inside the night window, a touch asks the helper to wake the screen
 *   (it stays on for ten minutes, then sleeps again).
 * Off the Pi there is no helper: nothing is dimmed and nothing is asked.
 */
export function useDisplay(): { dim: number } {
  const [display, setDisplay] = useState<HelperStatus['display'] | null>(null);
  useEffect(() => {
    let live = true;
    const read = async () => {
      const status = await helperStatus();
      if (live) setDisplay(status?.display ?? null);
    };
    void read();
    const id = window.setInterval(read, 60_000);
    const changed = () => { void read(); };
    window.addEventListener(DISPLAY_EVENT, changed);
    return () => { live = false; window.clearInterval(id); window.removeEventListener(DISPLAY_EVENT, changed); };
  }, []);

  useEffect(() => {
    if (!display?.night.enabled || WALL_PREVIEW) return; // a click at a desk does not wake the kitchen
    const night = display.night;
    const touch = () => { if (inNight(night, new Date())) void helperDo('/display/wake'); };
    window.addEventListener('pointerdown', touch, { capture: true, passive: true });
    return () => window.removeEventListener('pointerdown', touch, { capture: true });
  }, [display?.night.enabled, display?.night.off, display?.night.on]); // eslint-disable-line react-hooks/exhaustive-deps

  const level = display && !display.hardware_brightness ? display.soft_brightness : 100;
  // 100% is no layer; 5% is the darkest the slider goes, still readable up close.
  return { dim: Math.min(0.85, Math.max(0, (100 - level) / 100)) };
}
