import { afterEach, describe, expect, test } from 'bun:test';
import {
  openMeteoPlace,
  openMeteoUrl,
  openMeteoWeather,
  openMeteoView,
  parseOpenMeteo,
  resetOpenMeteo,
  skyOf,
} from '../server/modules/map/openmeteo.ts';
import { HA_WEATHER_CONDITIONS } from '../server/ha.ts';
import { readFileSync } from 'node:fs';

const answer = {
  utc_offset_seconds: -6 * 3600,
  current: { time: '2026-12-05T14:15', temperature_2m: 68.4, weather_code: 2, is_day: 1 },
  daily: {
    time: ['2026-12-04', '2026-12-05', '2026-12-06', 'bad'],
    weather_code: [0, 3, 63, 0],
    temperature_2m_max: [70, 72.1, 65, 1],
    temperature_2m_min: [50, 55, 49.5, 1],
  },
};
const at = new Date('2026-12-05T20:20:00Z'); // 14:20 in a UTC-6 house

describe('Open-Meteo weather', () => {
  afterEach(() => resetOpenMeteo());

  test('a place is named by latitude and longitude, celsius unless fahrenheit is asked', () => {
    expect(openMeteoPlace({})).toBeNull();
    expect(openMeteoPlace({ BURROW_WEATHER_LAT: '29.83' })).toBeNull();
    expect(openMeteoPlace({ BURROW_WEATHER_LAT: 'x', BURROW_WEATHER_LON: '1' })).toBeNull();
    expect(openMeteoPlace({ BURROW_WEATHER_LAT: '91', BURROW_WEATHER_LON: '1' })).toBeNull();
    expect(openMeteoPlace({ BURROW_WEATHER_LAT: '51.5', BURROW_WEATHER_LON: '-0.1' })).toEqual({ lat: 51.5, lon: -0.1, unit: 'celsius' });
    expect(openMeteoPlace({ BURROW_WEATHER_LAT: '29.83', BURROW_WEATHER_LON: '-95.66', BURROW_WEATHER_UNIT: 'F' })?.unit).toBe('fahrenheit');
  });

  test('the address asks Open-Meteo only, with the place rounded to two decimals', () => {
    const url = new URL(openMeteoUrl({ lat: 29.83456, lon: -95.66123, unit: 'fahrenheit' }));
    expect(url.host).toBe('api.open-meteo.com');
    expect(url.searchParams.get('latitude')).toBe('29.83');
    expect(url.searchParams.get('longitude')).toBe('-95.66');
    expect(url.searchParams.get('temperature_unit')).toBe('fahrenheit');
  });

  test('every WMO code maps to one of Home Assistant\'s sky names', () => {
    const codes = [0, 1, 2, 3, 45, 48, 51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 71, 73, 75, 77, 80, 81, 82, 85, 86, 95, 96, 99];
    for (const code of codes) expect(HA_WEATHER_CONDITIONS).toContain(skyOf(code)!);
    expect(skyOf(0, false)).toBe('clear-night');
    expect(skyOf(65)).toBe('pouring');
    expect(skyOf(42)).toBeNull();
    expect(skyOf('0')).toBeNull();
  });

  test('an answer becomes the reading now and the days, from the house\'s today', () => {
    const parsed = parseOpenMeteo(answer)!;
    expect(parsed.now).toEqual({ condition: 'partlycloudy', temperature: 68.4, observed_at: '2026-12-05T20:15:00.000Z' });
    expect(parsed.days).toHaveLength(3);
    expect(parseOpenMeteo({})).toBeNull();
    expect(parseOpenMeteo('nope')).toBeNull();

    const view = openMeteoView(parsed, at.getTime(), 'fahrenheit', at);
    expect(view.now).toMatchObject({ condition: 'partlycloudy', temperature: 68.4, unit: '°F', stale: false });
    // The house's day is from BURROW_TZ; whatever it is, nothing before it is shown.
    for (const day of view.forecast) expect(day.day >= '2026-12-04').toBe(true);
    expect(view.forecast_at).toBe(view.forecast.length ? at.toISOString() : null);
  });

  test('a forecast held over two hours is stale and its days are dropped', () => {
    const parsed = parseOpenMeteo(answer)!;
    const later = new Date(at.getTime() + 3 * 3600_000);
    const view = openMeteoView(parsed, at.getTime(), 'celsius', later);
    expect(view.now?.stale).toBe(true);
    expect(view.now?.unit).toBe('°C');
    expect(view.forecast).toEqual([]);
    expect(view.forecast_at).toBeNull();
  });

  test('a panel read never waits: nothing until the first read lands, then the forecast', async () => {
    const place = { lat: 29.83, lon: -95.66, unit: 'fahrenheit' as const };
    const urls: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const fetcher = async (url: string) => { urls.push(url); await gate; return { ok: true, json: async () => answer }; };
    expect(openMeteoWeather(at, place, fetcher)).toBeUndefined();
    expect(openMeteoWeather(at, place, fetcher)).toBeUndefined();
    expect(urls).toHaveLength(1); // one read at a time
    release();
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
    const view = openMeteoWeather(new Date(), place, fetcher);
    expect(view?.now?.condition).toBe('partlycloudy');
    expect(urls).toHaveLength(1); // not due again yet
  });

  test('a failed read leaves nothing and never throws', async () => {
    const place = { lat: 1, lon: 1, unit: 'celsius' as const };
    const fetcher = async () => { throw new Error('offline'); };
    expect(openMeteoWeather(at, place, fetcher)).toBeUndefined();
    await new Promise((r) => setTimeout(r, 0));
    expect(openMeteoWeather(at, place, fetcher)).toBeUndefined();
  });

  test('the wall asks the server, never Open-Meteo itself', () => {
    const weather = readFileSync(new URL('../server/modules/map/weather.ts', import.meta.url), 'utf8');
    expect(weather).toContain('openMeteoWeather(at)');
  });
});
