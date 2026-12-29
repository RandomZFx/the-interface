import { useEffect, useRef, useState } from 'react';
import { WALL_PREVIEW } from '../preview.ts';
import { DISPLAY_EVENT, asleepStatus, helperDo, helperStatus, inNight, type HelperStatus } from './helper.ts';

/**
 * The wall page's side of the display settings (2026-12):
 * - a monitor that takes no brightness over HDMI is dimmed by a black layer over
 *   the page, as dark as Settings says;
 * - while the screen sleeps, a black cover lies over the page; a tap on it
 *   wakes the screen and presses nothing underneath;
 * - inside the night window, a touch keeps the screen awake for ten more minutes.
 * Off the Pi there is no helper: nothing is dimmed and nothing is asked.
 */
export function useDisplay(): { dim: number; asleep: boolean; wake: () => void; isNight: () => boolean } {
  const [asleep, setAsleep] = useState(false);
  const [display, setDisplay] = useState<HelperStatus['display'] | null>(null);
  // Whether a helper has ever answered this page: a screen with none is not asked every few seconds.
  const found = useRef(false);
  useEffect(() => {
    let live = true;
    const read = async () => {
      const status = await helperStatus();
      if (status) found.current = true;
      if (live) setDisplay(status?.display ?? null);
    };
    void read();
    const id = window.setInterval(read, 60_000);
    const changed = () => { void read(); };
    window.addEventListener(DISPLAY_EVENT, changed);
    return () => { live = false; window.clearInterval(id); window.removeEventListener(DISPLAY_EVENT, changed); };
  }, []);

  useEffect(() => {
    if (WALL_PREVIEW) return;
    let live = true;
    let asked = 0;
    const read = async () => {
      // With no helper found, ask a few times as the Pi starts, then once a minute.
      if (!found.current && asked++ > 3 && asked % 12 !== 0) return;
      const now = await asleepStatus();
      if (live) setAsleep(now);
    };
    void read();
    const id = window.setInterval(read, 5_000);
    return () => { live = false; window.clearInterval(id); };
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
  const wake = () => { setAsleep(false); void helperDo('/display/wake'); };
  return { dim: Math.min(0.85, Math.max(0, (100 - level) / 100)), asleep, wake, isNight: () => asleep || (display ? inNight(display.night, new Date()) : false) };
}
