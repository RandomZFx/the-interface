import type { ReactNode } from 'react';
import type { WallDoor, WallPanel } from '../contract.ts';
import { usePensieveTurn, wallSlides } from '../../screens/PensieveWall.tsx';
import { WallHeader } from './WallHeader.tsx';
import { TodayCard } from './TodayCard.tsx';
import { WatchCard } from './WatchCard.tsx';
import { api } from '../../api.ts';
import { TodoCard } from '../../todo/WallTodo.tsx';
import { CountdownLine } from '../countdowns/CountdownLine.tsx';
import { PhotoCard } from './PhotoCard.tsx';
import { Dock } from './Dock.tsx';
import { wallPlacesOn, wallPlacesToday, WallPlacesShown, type WallPlaceId } from './places.ts';
import { NoteSlip } from '../note/NoteSlip.tsx';
import { DinnerLine } from '../dinner/DinnerLine.tsx';
import { houseDay } from './header.ts';
import '../wall-places.css';

/**
 * The home board: the approved mockup (design/wall-home-mockup.html) carrying
 * the family's live GET /api/panel answer. Header, Today, Music, Tasks, the
 * photo, This week, and the dock, each in the mockup's
 * place and size on the 1920 by 1080 stage. Nothing on it scrolls.
 *
 * The board's new places (places.ts, run ISA wall-kit): the
 * weather and the Timer control in the header, the faces and the dinner on
 * Today, the balances and a countdown on Tasks, and the family's note pinned
 * beside the photo. Each is drawn only while its lane is on, and the dinner
 * only on a day that has one, the faces only once a face is chosen, the
 * countdown only on a day with one to come (wallPlacesToday); the shell names those that are
 * in the stage's `data-places`, and wall-places.css makes room for them only
 * then. The Today card reads them from WallPlacesShown.
 */
export function HomeBoard({
  panel,
  now,
  lost,
  music,
  onDoor,
  onRing,
  onMemories,
  onNote,
  under = false,
  places = wallPlacesOn(),
}: {
  panel: WallPanel | null;
  now: Date;
  lost: string | null;
  music: { busy: boolean; problem: string; onMedia: (entityId: string, action: 'play' | 'pause') => void };
  onDoor: (door: WallDoor) => void;
  onRing: (id: string) => void;
  /** Open the memories viewer on the photo at this address. */
  onMemories?: (src: string) => void;
  /** Open the family's note board full screen (the note place). */
  onNote?: () => void;
  /** True while the memories viewer covers the board: it stays mounted, hidden and inert. */
  under?: boolean;
  /** The places that are on: every lane's switch, unless a test names them. */
  places?: readonly WallPlaceId[];
}) {
  const blocks = panel?.blocks;
  const turn = usePensieveTurn(wallSlides(blocks?.pensieve).length);
  const day = houseDay(now);
  const shown = wallPlacesToday(places, blocks?.grocery?.dinner, day, blocks?.map?.weather, now, blocks?.pensieve?.people, blocks?.calendar?.countdowns);
  return (
    <WallPlacesShown.Provider value={shown}>
    <div className="wall-home" inert={under}>
      <WallHeader now={now} lost={lost} weather={blocks?.map?.weather} places={shown} onSettings={() => onDoor('settings')} />
      <TodayCard calendar={blocks?.calendar} now={now} />
      {shown.includes('dinner') ? <div className="wall-place" data-place="dinner"><DinnerLine dinner={blocks?.grocery?.dinner} day={day} /></div> : null}
      {shown.includes('countdown') ? <div className="wall-place" data-place="countdown"><CountdownLine countdowns={blocks?.calendar?.countdowns} now={now} /></div> : null}
      <TodoCard initial={blocks?.todo} onMore={() => onDoor('family')} />
      {shown.includes('note') ? <div className="wall-place" data-place="note"><NoteSlip note={blocks?.owlery?.note} onOpen={() => onNote?.()} /></div> : null}
      <PhotoCard block={blocks?.pensieve} index={turn} onOpen={onMemories} />
      <WatchCard watch={blocks?.watch} onOpen={() => {
        const watch = blocks?.watch;
        // Nothing up yet: start the first queued video, then open the player.
        if (watch && watch.player.status === 'idle' && watch.queue[0]) void api.panelWatchControl('play', watch.queue[0].id).catch(() => undefined);
        onDoor('watch');
      }} />
      <Dock onDoor={onDoor} />
    </div>
    </WallPlacesShown.Provider>
  );
}
