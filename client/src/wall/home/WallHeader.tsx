import type { MapWeather } from '../../api.ts';
import { houseClock } from './header.ts';
import { TimerPills } from '../timers/Timers.tsx';
import type { WallPlaceId } from './places.ts';
import { HeaderWeather } from '../weather/HeaderWeather.tsx';
import { HeaderRoomGate, useHeaderRoom } from '../weather/HeaderRoom.tsx';
import { TimerControl } from '../timer-start/TimerControl.tsx';
import { GonziTalk } from '../gonzi/GonziTalk.tsx';

export type WallHeaderProps = {
  now: Date;
  lost: string | null;
  /** The Map block's weather, for the weather place. */
  weather?: MapWeather;
  /** The board's places that are on. */
  places?: readonly WallPlaceId[];
  /** Open Settings (the gear beside the clock). */
  onSettings?: () => void;
};

/**
 * The home board's header: THE BURROW, the house's date and a large clock, in
 * the house's own zone (ISC-27). When the Burrow has not answered for five
 * minutes the line under the name says so in words (ISC-92); it clears on the
 * next good read. While timers run, or a finished one's quiet notice stands,
 * they sit between the name and the clock and the date shortens to make room
 * (run ISA F8, ISC-113, ISC-115, ISC-155).
 *
 * Two places wait on it (places.ts, run ISA wall-kit): the
 * Timer control after the timers (lane I) and the weather before the date
 * (lane D3). Talk to Gonzi sits beside Settings when the live wall passes
 * `onSettings` (client/src/wall/gonzi). The weather shares the row with one running timer at most and
 * never with the quiet notice (weather/HeaderRoom.tsx, the rule agreed with the
 * timers' owner): with two or more running, or the notice standing, it steps
 * out and the header is laid out exactly as with no weather, the date beside
 * the clock and the timers' row at its full width. With the weather there and
 * one timer running, the date moves under THE BURROW, where the family's name
 * sits, so the timer keeps its room (the approved mockup's fullest header).
 * While the line under the name says the house is lost and the timers are in
 * the row, the weather gives its place to the timers too: the lost line holds
 * THE BURROW's corner, the date is back beside the clock, and with the
 * weather's 340 px gone too the row would be narrower than the quiet notice and
 * the count pill need (ISC-202's measure); the reading the wall holds then is
 * only the last the house sent. While those lanes are off the header is as it
 * was.
 *
 * The timers change every second while one runs. The header reads none of it:
 * the pills are their own leaf, and the two facts the header lays out by come
 * from HeaderRoomGate, so the header draws again only when one of those changes
 * or its own props do.
 */
export function WallHeader(props: WallHeaderProps) {
  return <HeaderRoomGate><WallHeaderRow {...props} /></HeaderRoomGate>;
}

function WallHeaderRow({ now, lost, weather, places = [], onSettings }: WallHeaderProps) {
  const clock = houseClock(now);
  const room = useHeaderRoom();
  const timers = room.timers;
  const weatherOn = places.includes('weather') && room.weather && !(lost && timers);
  const [weekday, ...rest] = clock.date.split(' ');
  return (
    <header className="wall-header" data-wall-card="header">
      <div className="wall-word">
        <b className="wall-weekday">{weekday}</b>
        {lost
          ? <small className="wall-lost" role="alert"><span className="wall-lost-mark" aria-hidden="true">!</span>{lost}</small>
          : <small>{rest.join(' ')}</small>}
      </div>
      <div className="wall-head-right">
        {timers ? <TimerPills /> : null}
        {weatherOn ? <div className="wall-place" data-place="weather"><HeaderWeather weather={weather} now={now} /></div> : null}
        {places.includes('timer') ? <div className="wall-place" data-place="timer"><TimerControl /></div> : null}
        <div className="wall-when">
          <div className="wall-clock">{clock.time}<span>{clock.half}</span></div>
        </div>
        {onSettings ? (
          <>
            <GonziTalk />
            <button type="button" className="wall-gear" data-wall-settings="" aria-label="Settings: sound, Bluetooth and display" onClick={onSettings}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.2" /><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" /></svg>
            </button>
          </>
        ) : null}
      </div>
    </header>
  );
}
