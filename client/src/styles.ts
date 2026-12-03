/**
 * Every component's stylesheet, in the one order they have always been read in
 * (2026-12). The screens are fetched in parts now, but their styles are not:
 * rules of equal weight are settled by order, so a sheet that arrived with its
 * screen would win or lose by when it was opened. main.tsx reads this first and
 * the shared sheets after it. A new component's sheet goes at the end.
 */
import './calendar-today.css';
import './home.css';
import './music.css';
import './tick.css';
import './wall/people/people.css';
import './screens/tasks-wall-list.css';
import './wall/koin/koin-wall.css';
import './notice.css';
import './tasks.css';
import './pensieve.css';
import './zone.css';
import './wall/wall-memories.css';
import './wall/wall-timers.css';
import './wall/weather/wall-weather.css';
import './wall/kit/wall-kit.css';
import './wall/timer-start/wall-timer-start.css';
import './wall/note/wall-note.css';
import './wall/dinner/wall-dinner.css';
import './wall/countdowns/wall-countdowns.css';
import './wall/wall-places.css';
import './wall/people/people-row.css';
import './wall/views/week/wall-week.css';
import './wall/views/add-event/wall-add-event.css';
import './wall/wall-month.css';
import './screens/map-music.css';
import './wall/map/wall-map-dogs.css';
import './wall/map/wall-map-floor.css';
import './wall/map/wall-map.css';
import './wall/watch/wall-watch.css';
import './wall/settings/wall-settings.css';
import './wall/music/wall-music.css';
import './wall/wall-views.css';
import './wall/wall-pat.css';
import './wall/front/wall-front.css';
import './wall/views/add-event/wall-voice-undo.css';
import './wall/wall.css';
import './wall/wall-modern.css';
import './screens/remembrall/remembrall.css';
import './screens/watch.css';
import './screens/listen.css';
import './screens/wall-settings/koin/koin-settings.css';
import './screens/wall-settings/faces.css';
import './screens/wall-settings/countdowns.css';
import './screens/wall-settings/dinner-section.css';
import './screens/wall-settings/night-hours.css';
import './screens/wall-settings/note-section.css';
import './grocery.css';
import './calendar.css';
