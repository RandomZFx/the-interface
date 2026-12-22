/** When the picture frame may cover the wall: left alone on the home board with nothing going on. Pure. */
export const FRAME_AFTER_MS = 5 * 60_000;
export const FRAME_CHECK_MS = 5_000;

export type FrameNow = {
  quietMs: number;
  /** The home board shows: no door and no photo viewer. */
  home: boolean;
  /** A timer runs or rings. */
  timers: boolean;
  /** A sheet holds work in progress (hold.ts), Gonzi's talk included. */
  held: boolean;
  /** Music or a video is playing. */
  playing: boolean;
  /** Night hours, or the screen is asleep: a bright photo stays away. */
  night: boolean;
};

export function frameMayShow(now: FrameNow): boolean {
  return now.quietMs >= FRAME_AFTER_MS && now.home && !now.timers && !now.held && !now.playing && !now.night;
}
