import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { api, call, type MapCommandResult, type MapDevice, type PensieveSlide } from '../api.ts';
import { wallSlides } from '../screens/PensieveWall.tsx';
import { WallMemories } from './memories/Memories.tsx';
import { BASE_SEASON, isSeasonTheme, type SeasonPayload } from '../../../shared/christmas.ts';
import { createAnswerOrder } from '../answer-order.ts';

function seasonFromDocument(): SeasonPayload {
  if (typeof document === 'undefined') return BASE_SEASON;
  const theme = document.documentElement.dataset.theme;
  return isSeasonTheme(theme) ? { name: 'christmas', theme } : BASE_SEASON;
}
import { WALL_H, WALL_W, type WallDoor, type WallPanel, type WallView, type WallViewHostProps } from './contract.ts';
import { HomeBoard } from './home/HomeBoard.tsx';
import { CLOCK_TICK_MS, houseDay, houseLostLine } from './home/header.ts';
import { createPanelReader, todaysPanel } from './home/reader.ts';
import { buildMark, createFreshWatch, documentBuildMark, FRESH_REQUEST_MS, type FreshReloaded } from './home/fresh.ts';
import { GonziTalk } from './gonzi/GonziTalk.tsx';
import { WallViewHost, useWallAutoView } from './views/WallViewHost.tsx';
import { TimersLayer, TimersProvider, useTimersNow } from './timers/Timers.tsx';
import { wallMayReload } from './reload-rule.ts';
import { createWallHold, WallHoldContext } from './hold.ts';
import { WallFacesProvider } from './people/faces.tsx';
import { wallPlacesOn, wallPlacesToday } from './home/places.ts';
import { useWatchSummons } from './watch/useWatchSummons.ts';
import { useDisplay } from './settings/useDisplay.ts';
import { TouchLost } from './settings/TouchLost.tsx';
import { reportWallView, startWallReport } from './report.ts';
import { startWallCommands } from './commands.ts';
import { useHouseChange } from '../live.ts';
import { ListenPlayer, useListenState } from './music/ListenPlayer.tsx';
import { PictureFrame } from './frame/PictureFrame.tsx';
import { useWindowFollow } from './watch/useWindowFollow.ts';
import { mediaNow, startMedia, useMedia, youtubeOpen } from './media/media.ts';
import { YoutubeOpening } from './media/YoutubeOpening.tsx';
import './settings/wall-settings.css';
import './wall.css';
import './wall-modern.css';

/** A view the stage shows under everything: the home board or a door, never the memories viewer. */
type WallBaseView = Exclude<WallView, 'memories'>;
/** The memories viewer while it is open: the photo that was tapped, and the slides the wall held then. */
type WallMemoriesOpen = { opened: PensieveSlide; slides: PensieveSlide[] };

/** The tab's note of the last reload step a fresh-reload made, and when (ISC-96); per tab, never shared. */
const RELOADED_FOR = 'burrow-wall-reloaded-for';

function readReloadedFor(): FreshReloaded | null {
  try {
    const raw = window.sessionStorage.getItem(RELOADED_FOR);
    if (!raw) return null;
    const note: unknown = JSON.parse(raw);
    if (!note || typeof note !== 'object') return null;
    const { attempt, at } = note as Record<string, unknown>;
    return typeof attempt === 'string' && typeof at === 'number' ? { attempt, at } : null;
  } catch { return null; }
}
function writeReloadedFor(attempt: string): void {
  const note: FreshReloaded = { attempt, at: Date.now() };
  try { window.sessionStorage.setItem(RELOADED_FOR, JSON.stringify(note)); } catch { /* storage refused: the reload still goes */ }
}

/** The stage's scale: the 1920 by 1080 board fitted to the window from its centre, as the mockup's #stage is. */
function stageScale(): number {
  return Math.min(window.innerWidth / WALL_W, window.innerHeight / WALL_H) || 1;
}

/**
 * The page side of ISC-93: touch on the wall never zooms, pans, selects text,
 * opens a menu or leaves the page. The stylesheet sets `touch-action`,
 * `user-select` and `overscroll-behavior` under `html.wall-doc`; these
 * listeners catch what CSS cannot (a long-press menu, a trackpad pinch, a
 * two-finger move where a browser ignores touch-action, a dragged picture).
 */
function useWallDocument() {
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.classList.add('wall-doc');
    const stop = (event: Event) => event.preventDefault();
    const pinch = (event: WheelEvent) => { if (event.ctrlKey) event.preventDefault(); };
    const twoFinger = (event: TouchEvent) => { if (event.touches.length > 1) event.preventDefault(); };
    const blocked: [string, EventListener][] = [['contextmenu', stop], ['dragstart', stop], ['selectstart', stop], ['gesturestart', stop], ['gesturechange', stop]];
    for (const [name, handler] of blocked) document.addEventListener(name, handler);
    document.addEventListener('wheel', pinch, { passive: false });
    document.addEventListener('touchmove', twoFinger, { passive: false });
    return () => {
      root.classList.remove('wall-doc');
      for (const [name, handler] of blocked) document.removeEventListener(name, handler);
      document.removeEventListener('wheel', pinch);
      document.removeEventListener('touchmove', twoFinger);
    };
  }, []);
}

export type WallMediaDeps = {
  command: () => Promise<MapCommandResult>;
  /** The house accepted the command: the panel reader's mark. */
  accepted: () => void;
  /** Put the command's own answer for the speaker on the card. */
  showEntity: (entity: MapDevice) => void;
  setBusy: (busy: boolean) => void;
  setProblem: (message: string) => void;
  reload: () => Promise<void>;
};

/**
 * The home board's Music card: play or pause, the command's own answer on the
 * card at once, then a read. When the house accepts the command every panel
 * read already out may hold the speaker from before it, so the reader applies
 * none of them (its mark): the card never goes back to the old state, and the
 * read asked after the command puts it right.
 */
export async function runWallMedia(deps: WallMediaDeps): Promise<void> {
  deps.setBusy(true);
  deps.setProblem('');
  try {
    const result = await deps.command();
    if (!result.ok) deps.setProblem(result.message);
    else {
      deps.accepted();
      if (result.entity) deps.showEntity(result.entity);
    }
  } catch (error) {
    deps.setProblem(error instanceof Error ? error.message : 'The music would not answer.');
  } finally {
    deps.setBusy(false);
    void deps.reload();
  }
}

/**
 * The stage draws again whenever a player is read (every few seconds); the home
 * board only when something it is handed has changed. Its cards that show a
 * player read it themselves, so they keep up on their own.
 */
const Board = memo(HomeBoard);

/** The wall: its timers around one stage. */
export function WallPage() {
  return (
    <TimersProvider>
      <WallStage />
    </TimersProvider>
  );
}

function WallStage() {
  const timersNow = useTimersNow();
  // The panel on screen and when the read that brought it was asked (the
  // page's answer-order count), so THE HOUSE shows the panel's map only when
  // it is newer than the map it already shows.
  const [board, setBoard] = useState<{ panel: WallPanel; asked: number } | null>(null);
  // The house season: it starts as the theme the server stamped into this
  // document and is read again with every wall refresh, so an open wall
  // follows a parent's switch on its next read.
  const [season, setSeason] = useState<SeasonPayload>(() => seasonFromDocument());
  // The view under everything: the home board or a door. The memories viewer is
  // a layer over it, held apart, so closing the viewer shows this view as it was.
  const [view, setViewState] = useState<WallBaseView>('home');
  const [memories, setMemories] = useState<WallMemoriesOpen | null>(null);
  const shown: WallView = memories ? 'memories' : view;
  const [focusPerson, setFocusPerson] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  // What the home board and the doors are handed: none of another house day's blocks as today's (ISC-178).
  const panel = useMemo(() => todaysPanel(board?.panel ?? null, now), [board, now]);
  // When the wall opened, and when the house last answered (null until it first does): ISC-179.
  const [openedAt] = useState(() => Date.now());
  const [heardAt, setHeardAt] = useState<number | null>(null);
  const [musicBusy, setMusicBusy] = useState(false);
  const [musicProblem, setMusicProblem] = useState('');
  // The last Music command's answer for THE HOUSE (ISC-196), numbered from the
  // page's one answer-order count the moment it arrives.
  const [houseAnswer, setHouseAnswer] = useState<WallViewHostProps['houseAnswer']>(null);
  const [moments] = useState(createAnswerOrder);
  const [scale, setScale] = useState(1);
  const lastTouch = useRef(Date.now());
  // What the stage shows as last set, written by setView and by the viewer's
  // open and close themselves, so a check made before React's next render (the
  // fresh-reload watch) sees a door or the viewer that just opened.
  const viewNow = useRef<WallView>(shown);
  const baseNow = useRef<WallBaseView>(view);
  const panelNow = useRef<WallPanel | null>(null);
  panelNow.current = panel;

  const reader = useMemo(() => createPanelReader({
    // The reader hands each read a signal it aborts at the read's deadline, so a read nobody is waiting for
    // closes its request instead of holding a connection open (the same path and answer as api.panel).
    load: (signal) => call<WallPanel>('/api/panel', { signal }),
    apply: (next, asked) => {
      setBoard({ panel: next, asked });
      setSeason(next.season ?? BASE_SEASON);
    },
    now: Date.now,
    onHeard: setHeardAt,
  }), []);
  const reload = useCallback(() => reader.read(), [reader]);
  // A sheet over the home board that holds work in progress (hold.ts): the wall does not reload under it.
  const [hold] = useState(createWallHold);

  useEffect(() => {
    void reader.read();
    return reader.start((run, ms) => window.setTimeout(run, ms), (id) => window.clearTimeout(id));
  }, [reader]);
  // Something was added or ticked somewhere: read now rather than at the next poll.
  useHouseChange('wall', () => void reader.read());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), CLOCK_TICK_MS);
    return () => window.clearInterval(timer);
  }, []);

  // Every change of view closes the memories viewer: a door and the idle
  // return both come through here.
  const setView = useCallback((next: WallView, person: string | null = null) => {
    viewNow.current = next;
    // The viewer opens through openMemories, on a photo, never from here: asked for by name, nothing changes.
    if (next === 'memories') { viewNow.current = baseNow.current; return; }
    baseNow.current = next;
    setMemories(null);
    setViewState(next);
    setFocusPerson(next === 'home' ? null : person);
  }, []);
  /** A tap on a wall photo: open the viewer on it, with the slides the wall holds at that moment. */
  const openMemories = useCallback((src: string) => {
    const slides = wallSlides(panelNow.current?.blocks.pensieve);
    const opened = slides.find((slide) => slide.src === src);
    if (!opened) return;
    viewNow.current = 'memories';
    setMemories({ opened, slides });
  }, []);
  /** CLOSE: back to the view the viewer was opened over, as it was. */
  const closeMemories = useCallback(() => {
    viewNow.current = baseNow.current;
    setMemories(null);
  }, []);
  // The viewer counts as a view of its own here, so the idle return closes it
  // after the same untouched 90 seconds, on the home board as on a door.
  useWallAutoView({ view: shown, setView });
  // A phone pressed Play now: bring the player up, whatever the wall was showing.
  // On the Pi the video opens in the real YouTube window instead (media/media.ts, watch/follow.ts).
  const hasWindow = useMedia() !== null;
  useWatchSummons(shown !== 'watch' && !hasWindow, () => setView('watch'));
  useEffect(startMedia, []);
  useEffect(startWallReport, []);
  useEffect(() => reportWallView(shown), [shown]);
  // Commands an agent queued for the wall (Gonzi: "show the calendar", "dim the screen").
  const showRef = useRef<(view: WallView) => void>(() => {});
  useEffect(() => startWallCommands((v) => showRef.current(v)), []);
  useWindowFollow();
  const [youtubeAsked, setYoutubeAsked] = useState({ at: 0, problem: '' });
  const openWatch = useCallback((item?: string) => {
    const say = (problem: string) => {
      if (!problem) return;
      setYoutubeAsked({ at: 0, problem });
      window.setTimeout(() => setYoutubeAsked({ at: 0, problem: '' }), 6000);
    };
    // A queued video is started by the house: without it, say so rather than "Opening YouTube…" and nothing.
    if (item) void api.panelWatchControl('play', item).catch(() => say(hasWindow ? 'The wall could not reach the house. Try again in a moment.' : ''));
    if (!hasWindow) { setView('watch'); return; }
    setYoutubeAsked({ at: Date.now(), problem: '' });
    if (item) return; // the window follows the house's player
    void youtubeOpen().then(say);
  }, [hasWindow, setView]);
  showRef.current = (v: WallView) => (v === 'watch' ? openWatch() : setView(v));
  // Software dimming (a monitor without HDMI brightness) and tap-to-wake at night (settings/useDisplay.ts).
  const { dim, asleep, wake, isNight } = useDisplay();

  // Read by the picture frame, which stays away while anything plays.
  const listening = useListenState()?.player.status === 'playing';
  const somethingPlays = () => {
    const media = mediaNow();
    return listening || media?.spotify.status === 'playing' || media?.spotify.status === 'buffering' || media?.youtube.shown === true;
  };

  useWallDocument();
  useLayoutEffect(() => {
    const fit = () => setScale(stageScale());
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);

  useEffect(() => {
    const touched = () => { lastTouch.current = Date.now(); };
    window.addEventListener('pointerdown', touched, true);
    window.addEventListener('keydown', touched, true);
    return () => {
      window.removeEventListener('pointerdown', touched, true);
      window.removeEventListener('keydown', touched, true);
    };
  }, []);

  // ISC-96: a new deploy is picked up while the wall sits idle on home.
  useEffect(() => createFreshWatch({
    current: documentBuildMark(document),
    fetchMark: async () => {
      // The deadline covers the body too: a stalled body is aborted, never held open.
      const response = await fetch('/panel', { cache: 'no-store', credentials: 'same-origin', signal: AbortSignal.timeout(FRESH_REQUEST_MS) });
      if (!response.ok) return null;
      return buildMark(await response.text(), window.location.href) || null;
    },
    quietFor: () => Date.now() - lastTouch.current,
    // Read this instant, never from the last render: a door can open
    // between a render and the moment the watch decides.
    canReload: () => {
      // Home, no timer the page alone remembers, and no sheet over
      // the home board holding work in progress: the rule decides all of it (reload-rule.ts).
      return wallMayReload(viewNow.current, timersNow(), hold.held());
    },
    reloadedFor: readReloadedFor,
    now: Date.now,
    reload: (attempt) => { writeReloadedFor(attempt); window.location.reload(); },
    schedule: (run, ms) => window.setTimeout(run, ms),
    cancel: (id) => window.clearTimeout(id),
  }).start(), [timersNow, hold]);

  const onMedia = useCallback((entityId: string, action: 'play' | 'pause') => runWallMedia({
    command: () => api.panelMapMedia(entityId, action),
    accepted: reader.mark,
    // The patched panel keeps its read's `asked`: only the one speaker in it
    // is newer than that read. THE HOUSE, whose own reads that number may
    // trail, is handed the speaker itself, numbered as it arrived.
    showEntity: (entity) => {
      setHouseAnswer({ device: entity, at: moments.ask() });
      setBoard((current) => {
        const map = current?.panel.blocks.map;
        if (!current || !map) return current;
        const next = { ...current.panel, blocks: { ...current.panel.blocks, map: { ...map, devices: map.devices.map((device) => device.entity_id === entity.entity_id ? entity : device) } } };
        return { ...current, panel: next };
      });
    },
    setBusy: setMusicBusy,
    setProblem: setMusicProblem,
    reload,
  }), [reader, reload, moments]);

  const lost = houseLostLine(heardAt, openedAt, now.getTime());
  // The home board's places whose lanes are on, less the dinner on a day with none and the weather
  // while there is no reading to say, the faces until one is chosen, and the countdown on a day with
  // none to come (home/places.ts); wall-places.css makes room only for these,
  // and the board draws these.
  const placesOn = useMemo(() => wallPlacesToday(wallPlacesOn(), panel?.blocks.grocery?.dinner, houseDay(now), panel?.blocks.map?.weather, now, panel?.blocks.pensieve?.people, panel?.blocks.calendar?.countdowns), [panel, now]);
  // The home board's taps, the same functions from one draw to the next so the board can sit still.
  const openDoor = useCallback((door: WallDoor) => (door === 'watch' ? openWatch() : setView(door)), [openWatch, setView]);
  const openRing = useCallback((id: string) => setView('family', id), [setView]);
  const openNote = useCallback(() => setView('note'), [setView]);
  const music = useMemo(() => ({ busy: musicBusy, problem: musicProblem, onMedia: (id: string, action: 'play' | 'pause') => { void onMedia(id, action); } }), [musicBusy, musicProblem, onMedia]);

  return (
      <WallHoldContext.Provider value={hold}>
      <WallFacesProvider people={panel?.blocks.pensieve?.people}>
      <div
        className="app panel wall"
        data-wall="stage"
        data-wall-view={view}
        data-wall-memories={memories ? 'open' : undefined}
        data-places={placesOn.length ? placesOn.join(' ') : undefined}
        data-season={season.name}
        style={{ transform: `translate(-50%, -50%) scale(${scale})` }}
      >
        {view === 'home'
          ? (
            <Board
              panel={panel}
              now={now}
              lost={lost}
              music={music}
              onDoor={openDoor}
              onWatch={openWatch}
              onRing={openRing}
              onMemories={openMemories}
              onNote={openNote}
              under={memories !== null}
              places={placesOn}
            />
          )
          : (
            <WallViewHost view={view} panel={panel} panelAsked={board?.asked ?? 0} reload={reload}
              onHome={() => setView('home')}
              focusPerson={focusPerson}
              onMemories={openMemories}
              under={memories !== null}
              houseAnswer={houseAnswer}
            />
          )}
        {memories && <WallMemories opened={memories.opened} slides={memories.slides} onClose={closeMemories} />}
        <PictureFrame
          slides={wallSlides(panel?.blocks.pensieve)}
          calendar={panel?.blocks.calendar}
          now={now}
          read={() => ({
            quietMs: Date.now() - lastTouch.current,
            home: viewNow.current === 'home',
            timers: timersNow().holdsReload,
            held: hold.held(),
            playing: somethingPlays(),
            night: isNight(),
          })}
        />
        <TimersLayer home={view === 'home'} />
        <GonziTalk />
        <YoutubeOpening asked={youtubeAsked.at} problem={youtubeAsked.problem} />
        <TouchLost />
      </div>
      <ListenPlayer />
      {dim > 0 ? <div className="wall-dim" aria-hidden="true" style={{ opacity: dim }} /> : null}
      {asleep ? <button type="button" className="wall-asleep" aria-label="Wake the screen" onClick={wake} /> : null}
      </WallFacesProvider>
      </WallHoldContext.Provider>
  );
}
