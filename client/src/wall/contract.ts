/**
 * The seam between the wall's lanes (run ISA burrow-wall-command-center, pass 1).
 * board owns the shell and the home board, views owns what the doors open,
 * pat owns her presence. Every lane carries this file word for word.
 */
import type { api, MapDevice } from '../api.ts';

export const WALL_W = 1920;
export const WALL_H = 1080;

/**
 * What the stage is showing. `memories` is the photo viewer (run ISA
 * burrow-wall-memories): a layer the shell draws over the home board or THE
 * DAY, never a door. It counts as a view so the idle return closes it and the
 * wall never reloads itself under it. `note` is the family's note board full
 * screen (run ISA wall-kit F6, lane E): a view with no door,
 * opened from the note on the home board, so the wall never reloads under a
 * hand that is writing.
 */
export type WallView = 'home' | 'day' | 'family' | 'house' | 'memories' | 'note' | 'watch' | 'settings' | 'music';
/** The three doors the dock opens, named, so a new view is never a door by accident. */
export type WallDoor = 'day' | 'family' | 'house' | 'note' | 'watch' | 'settings' | 'music';

/** What GET /api/panel answers. */
export type WallPanel = Awaited<ReturnType<typeof api.panel>>;

/** The dock, left to right (ISC-28).  */
export const WALL_DOCK = [
  { id: 'day', label: 'Calendar', sub: 'Week · Month · Photos' },
  { id: 'family', label: 'Tasks', sub: 'Today · Coming up' },
  { id: 'note', label: 'Notes', sub: 'Draw · Leave a note' },
  { id: 'music', label: 'Music', sub: 'Your Jellyfin library' },
  { id: 'watch', label: 'Watch', sub: 'YouTube on this screen' },
] as const satisfies readonly { id: WallDoor; label: string; sub: string }[];

/** Where each /api/panel block is shown: the home board, a door, or both (ISC-13). */
export const WALL_BLOCK_PLACES: Record<string, readonly WallView[]> = {
  calendar: ['home', 'day'],
  pensieve: ['home', 'day'],
  // The home board carries tonight's dinner (grocery) once its lane is on (F10).
  grocery: ['home', 'day'],
  // The note board: its own door, and its count on the dock.
  owlery: ['home'],
  map: ['home', 'house'],
  watch: ['home', 'watch'],
  todo: ['home', 'family'],
  listen: ['home', 'music'],
};

/** What the shell hands the view behind a door, or the note board. */
export interface WallViewHostProps {
  view: WallDoor | 'note';
  panel: WallPanel | null;
  /**
   * When the read that brought `panel` was asked, on the page's answer-order
   * count (answer-order.ts), so a view that also reads the same state itself
   * shows the panel's copy only when it is the newer. Absent counts as asked
   * before everything: the view's own reads always win.
   */
  panelAsked?: number;
  /**
   * The newest answer to a command the home board sent (the Music card's play
   * or pause): the device as the house answered, numbered on the page's
   * answer-order count as it arrived, so THE HOUSE shows it over any read of
   * its own asked before it (ISC-196).
   */
  houseAnswer?: { device: MapDevice; at: number } | null;
  /** Read /api/panel again now; resolves once the shell holds the answer. Call it after every tick. */
  reload: () => Promise<void>;
  onHome: () => void;
  /** A girl's user id when she tapped her ring on the home board: open at her PIN (ISC-21). */
  focusPerson: string | null;
  /** Open the memories viewer on the Pensieve photo at this address (THE DAY's photo pane). */
  onMemories?: (src: string) => void;
  /** True while the memories viewer covers this view: it stays mounted, hidden and inert. */
  under?: boolean;
}

/** The shell calls useWallAutoView with this on every render: the idle return (ISC-31) and the Zone Mode takeover (ISC-85). */
export interface WallAutoViewArgs {
  view: WallView;
  setView: (view: WallView, focusPerson?: string | null) => void;
}

/**
 * The busy hold: a sheet over the home board that holds work in progress says
 * so here, and the wall does not reload itself under it (the reload rule takes
 * `held()` as an input). `hold` returns its own release; releasing twice
 * releases once. A hold lapses by itself WALL_HOLD_MS after it was taken or
 * last touched (hold.ts), so a sheet that forgets to release can never keep
 * the wall on an old build.
 */
export interface WallHold {
  hold: (reason: string) => WallHoldRelease;
  held: () => boolean;
  subscribe: (listener: () => void) => () => void;
}

/** A hold's release, which is also how its holder says "still here": `touch()` restarts its lapse. */
export type WallHoldRelease = (() => void) & { touch: () => void };
