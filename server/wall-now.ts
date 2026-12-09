/**
 * "What is on the kitchen wall right now", in a few lines an assistant can
 * read: the same blocks the wall draws (`GET /api/panel`), cut down to their
 * words and numbers, plus the wall's last minute report (which page it shows,
 * whether the screen is on). Served to tokens at `GET /api/wall/now`
 * (`core:read`). It reads only; nothing here writes.
 */

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export type WallNow = {
  wall: { online: boolean; seconds_since_report: number | null; showing: string | null; screen_on: boolean | null; brightness: number | null; volume: number | null; night: unknown };
  today: string;
  weather: { now: string | null; today: string | null };
  calendar: { events: string[]; work: string | null; countdowns: string[] };
  tasks: { today: string[]; upcoming: string[] };
  dinner: { today: string | null; ahead: string[] };
  groceries_needed: number | null;
  music: { playing: string | null; status: string | null; queued: number };
  video: { playing: string | null; status: string | null };
  verse: string | null;
  note_board: string;
  photos: number;
};

export function wallNow(panel: { today: string; blocks: Obj }, status: { online: boolean; seconds_since: number | null; helper: unknown; page: unknown }): WallNow {
  const b = panel.blocks;
  const helper = obj(status.helper);
  const display = obj(helper.display);
  const audio = obj(helper.audio);
  const page = obj(status.page);
  const names = new Map(arr(obj(b.todo).people).map((p) => [String(obj(p).id), str(obj(p).name) ?? '?']));
  const today = panel.today.slice(0, 10);

  const weather = obj(obj(b.map).weather);
  const wnow = obj(weather.now);
  const wtoday = obj(arr(weather.forecast)[0]);
  const calendar = obj(b.calendar);
  const pill = obj(calendar.pill);
  const todo = obj(b.todo);
  const task = (t: unknown) => {
    const x = obj(t);
    const who = arr(x.who).map((id) => names.get(String(id)) ?? '?').join(' & ');
    const bits = [str(x.repeat), who && `for ${who}`, x.late === true && 'late', x.done === true && 'done', str(x.due) && str(x.due) !== today && `due ${x.due}`].filter(Boolean);
    return `${str(x.name) ?? '?'}${bits.length ? ` (${bits.join(', ')})` : ''}`;
  };
  const dinners = arr(obj(b.grocery).dinner).map(obj);
  const listen = obj(b.listen);
  const lplayer = obj(listen.player);
  const lcur = obj(lplayer.current);
  const wplayer = obj(obj(b.watch).player);
  const wcur = obj(wplayer.current);
  const verse = obj(obj(b.scriptorium).verse);
  const strokes = arr(obj(obj(obj(b.owlery).note).ink).strokes).length;

  return {
    wall: {
      online: status.online,
      seconds_since_report: status.seconds_since,
      showing: str(page.view),
      screen_on: typeof display.screen_on === 'boolean' ? display.screen_on : null,
      brightness: num(display.brightness),
      volume: num(audio.volume),
      night: display.night ?? null,
    },
    today,
    weather: {
      now: wnow.temperature !== undefined ? `${str(wnow.condition) ?? ''} ${num(wnow.temperature)?.toFixed(0) ?? '?'}${str(wnow.unit) ?? ''}`.trim() : null,
      today: wtoday.high !== undefined ? `${str(wtoday.condition) ?? ''}, high ${num(wtoday.high)?.toFixed(0)}, low ${num(wtoday.low)?.toFixed(0)}` : null,
    },
    calendar: {
      events: arr(calendar.events).map((e) => {
        const x = obj(e);
        const when = x.all_day === true ? 'all day' : [str(x.start_label), str(x.end_label)].filter(Boolean).join('–');
        return `${str(x.title) ?? '?'}${when ? ` (${when})` : ''}${str(x.location) ? ` at ${x.location}` : ''}`;
      }),
      work: str(pill.text),
      countdowns: arr(calendar.countdowns).map((c) => `${str(obj(c).label) ?? '?'}: ${str(obj(c).words) ?? '?'}`),
    },
    tasks: { today: arr(todo.today).map(task), upcoming: arr(todo.upcoming).map(task) },
    dinner: {
      today: str(dinners.find((d) => d.day === today)?.dish) ?? null,
      ahead: dinners.filter((d) => d.day !== today && str(d.dish)).map((d) => `${d.day}: ${d.dish}`),
    },
    groceries_needed: num(obj(b.grocery).needs),
    music: {
      playing: str(lcur.title) ? `${lcur.title}${str(lcur.artist) ? ` by ${lcur.artist}` : ''}` : null,
      status: str(lplayer.status),
      queued: arr(listen.queue).length,
    },
    video: { playing: str(wcur.title), status: str(wplayer.status) },
    verse: str(verse.text) ? `${verse.text} (${str(verse.reference) ?? ''})` : null,
    note_board: strokes ? `a hand-drawn note (${strokes} strokes; drawings cannot be read as text)` : 'empty',
    photos: arr(obj(b.pensieve).slides).length,
  };
}
