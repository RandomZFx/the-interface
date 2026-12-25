/**
 * Asking the kitchen wall to do something: show a page, wake the screen, turn
 * it off, set its brightness or the speaker's volume, or work its Spotify speaker. An agent (Gonzi) or a
 * person queues a command with `POST /api/wall/command` (`core:write`); the
 * wall reads new commands every few seconds from
 * `GET /api/panel/wall/commands` (wall networks only) and carries them out
 * itself, through its own page and the Pi helper — nothing reaches the Pi from
 * outside. Commands live in memory for a minute and are never written to SQLite:
 * a command nobody picked up in a minute is stale, and a restart forgets them.
 */

/** The wall pages a command may show (not Settings, not the memories viewer). */
export const WALL_SHOW_VIEWS = ['home', 'day', 'family', 'house', 'note', 'music', 'watch'] as const;
export type WallShowView = (typeof WALL_SHOW_VIEWS)[number];

const SPOTIFY_DOES = ['play', 'pause', 'next', 'prev'] as const;
/** A song, album, artist or playlist, and nothing else. */
const SPOTIFY_URI = /^spotify:(track|album|artist|playlist):[A-Za-z0-9]{22}$/;

export type WallCommandBody =
  | { kind: 'show'; view: WallShowView }
  | { kind: 'wake' }
  | { kind: 'screen'; on: boolean }
  | { kind: 'brightness'; level: number }
  | { kind: 'volume'; level: number }
  | { kind: 'spotify'; do: (typeof SPOTIFY_DOES)[number]; uri?: string };

export type WallCommand = WallCommandBody & { id: number; at: string; by: string };

const TTL_MS = 60_000;
const MAX_QUEUED = 20;
// Starts at the clock so ids keep rising across a restart and the wall never skips a new one.
let seq = Date.now();
let queue: WallCommand[] = [];

/** Checks an untrusted body against the fixed list; throws a plain-words Error. */
export function readWallCommand(raw: unknown): WallCommandBody {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('a wall command is an object');
  const b = raw as Record<string, unknown>;
  const level = (): number => {
    const n = b.level;
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > 100) throw new Error('level is a whole number from 0 to 100');
    return n;
  };
  const only = (...keys: string[]) => {
    if (Object.keys(b).some((k) => !['kind', ...keys].includes(k))) throw new Error('unknown field for this command');
  };
  switch (b.kind) {
    case 'show':
      only('view');
      if (!WALL_SHOW_VIEWS.includes(b.view as WallShowView)) throw new Error(`view is one of ${WALL_SHOW_VIEWS.join(', ')}`);
      return { kind: 'show', view: b.view as WallShowView };
    case 'wake':
      only();
      return { kind: 'wake' };
    case 'screen':
      only('on');
      if (typeof b.on !== 'boolean') throw new Error('on is true or false');
      return { kind: 'screen', on: b.on };
    case 'brightness':
      only('level');
      return { kind: 'brightness', level: level() };
    case 'volume':
      only('level');
      return { kind: 'volume', level: level() };
    case 'spotify': {
      only('do', 'uri');
      const act = SPOTIFY_DOES.find((d) => d === b.do);
      if (!act) throw new Error(`do is one of ${SPOTIFY_DOES.join(', ')}`);
      if (b.uri === undefined) return { kind: 'spotify', do: act };
      if (act !== 'play' || typeof b.uri !== 'string' || !SPOTIFY_URI.test(b.uri)) throw new Error('uri is a Spotify song, album, artist or playlist, with play');
      return { kind: 'spotify', do: act, uri: b.uri };
    }
    default:
      throw new Error('kind is show, wake, screen, brightness, volume or spotify');
  }
}

function prune(now: number): void {
  queue = queue.filter((c) => now - Date.parse(c.at) < TTL_MS).slice(-MAX_QUEUED);
}

export function queueWallCommand(body: WallCommandBody, by: string, at = new Date()): WallCommand {
  prune(at.getTime());
  const cmd = { ...body, id: ++seq, at: at.toISOString(), by: by.slice(0, 60) } as WallCommand;
  queue.push(cmd);
  return cmd;
}

/** Commands newer than `after`; with no `after`, none (a fresh wall starts from now), plus where it is. */
export function wallCommandsAfter(after: number | null, at = new Date()): { commands: WallCommand[]; last: number } {
  prune(at.getTime());
  if (after === null) return { commands: [], last: seq };
  return { commands: queue.filter((c) => c.id > after), last: seq };
}

export function resetWallCommands(): void {
  queue = [];
}
