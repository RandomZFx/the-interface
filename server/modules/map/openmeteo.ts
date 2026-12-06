/**
 * THE WEATHER WITHOUT HOME ASSISTANT: Open-Meteo (https://open-meteo.com).
 *
 * A house with no Home Assistant weather entity can name its place instead:
 * `BURROW_WEATHER_LAT` and `BURROW_WEATHER_LON` (and `BURROW_WEATHER_UNIT`,
 * `fahrenheit` or `celsius`, celsius when unset). This server then reads the
 * free, keyless Open-Meteo forecast every FORECAST_EVERY_MS while the wall is
 * read and hands the wall the same `WeatherView` the Home Assistant lane does.
 * The wall page itself never talks to Open-Meteo.
 *
 * - A panel read never waits: it answers with what is held and starts a read
 *   when one is due. Until the first read lands there is no weather key.
 * - A failed read keeps what was held and is tried again after
 *   FORECAST_RETRY_MS; anything older than WEATHER_MAX_AGE_MS is `stale`
 *   (the reading) or dropped (the days), as for Home Assistant.
 * - Open-Meteo's WMO weather codes are mapped onto Home Assistant's fifteen
 *   sky names, so the wall draws them with the marks it already has.
 *
 * No table, nothing exported: the forecast is read again within seconds of a
 * restart.
 */

import type { HAWeatherCondition } from '../../ha.ts';
import {
  FORECAST_DAYS,
  FORECAST_EVERY_MS,
  FORECAST_RETRY_MS,
  WEATHER_MAX_AGE_MS,
  houseDayOf,
  type WeatherDayView,
  type WeatherView,
} from './weather.ts';

export type OpenMeteoPlace = { lat: number; lon: number; unit: 'fahrenheit' | 'celsius' };

/** The place named for Open-Meteo, or null when none (or a malformed one) is set. */
export function openMeteoPlace(env: Record<string, string | undefined> = process.env): OpenMeteoPlace | null {
  const latText = env.BURROW_WEATHER_LAT?.trim();
  const lonText = env.BURROW_WEATHER_LON?.trim();
  if (!latText || !lonText) return null;
  const lat = Number(latText);
  const lon = Number(lonText);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const unit = env.BURROW_WEATHER_UNIT?.trim().toLowerCase();
  return { lat, lon, unit: unit === 'fahrenheit' || unit === 'f' ? 'fahrenheit' : 'celsius' };
}

/** The Open-Meteo forecast address for a place: the sky now and FORECAST_DAYS days, in the place's own days. */
export function openMeteoUrl(place: OpenMeteoPlace): string {
  const q = new URLSearchParams({
    latitude: place.lat.toFixed(2),
    longitude: place.lon.toFixed(2),
    current: 'temperature_2m,weather_code,is_day',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min',
    temperature_unit: place.unit,
    timezone: 'auto',
    forecast_days: String(FORECAST_DAYS),
  });
  return `https://api.open-meteo.com/v1/forecast?${q}`;
}

/** A WMO weather code (Open-Meteo's `weather_code`) as Home Assistant's sky name, or null when unknown. */
export function skyOf(code: unknown, isDay = true): HAWeatherCondition | null {
  if (typeof code !== 'number' || !Number.isInteger(code)) return null;
  if (code === 0 || code === 1) return isDay ? 'sunny' : 'clear-night';
  if (code === 2) return 'partlycloudy';
  if (code === 3) return 'cloudy';
  if (code === 45 || code === 48) return 'fog';
  if ((code >= 51 && code <= 57) || code === 61 || code === 63 || code === 80 || code === 81) return 'rainy';
  if (code === 65 || code === 82) return 'pouring';
  if (code === 66 || code === 67) return 'snowy-rainy';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snowy';
  if (code === 95 || code === 96 || code === 99) return 'lightning-rainy';
  return null;
}

const num = (v: unknown): number | null => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 200 ? v : null;

/** What one Open-Meteo answer says, taken apart: the reading now and the days. Null when it is not a forecast. */
export type OpenMeteoForecast = {
  now: { condition: HAWeatherCondition; temperature: number | null; observed_at: string | null } | null;
  days: WeatherDayView[];
};

export function parseOpenMeteo(answer: unknown): OpenMeteoForecast | null {
  if (!answer || typeof answer !== 'object') return null;
  const a = answer as Record<string, unknown>;
  const offset = typeof a.utc_offset_seconds === 'number' && Number.isFinite(a.utc_offset_seconds) ? a.utc_offset_seconds : 0;
  let now: OpenMeteoForecast['now'] = null;
  const current = a.current as Record<string, unknown> | undefined;
  if (current && typeof current === 'object') {
    const condition = skyOf(current.weather_code, current.is_day !== 0);
    if (condition) {
      // With timezone=auto the time is the place's own wall time, with no offset written.
      const local = typeof current.time === 'string' ? Date.parse(`${current.time}Z`) : NaN;
      now = {
        condition,
        temperature: num(current.temperature_2m),
        observed_at: Number.isFinite(local) ? new Date(local - offset * 1000).toISOString() : null,
      };
    }
  }
  const days: WeatherDayView[] = [];
  const daily = a.daily as Record<string, unknown> | undefined;
  if (daily && typeof daily === 'object' && Array.isArray(daily.time)) {
    const codes = Array.isArray(daily.weather_code) ? daily.weather_code : [];
    const highs = Array.isArray(daily.temperature_2m_max) ? daily.temperature_2m_max : [];
    const lows = Array.isArray(daily.temperature_2m_min) ? daily.temperature_2m_min : [];
    daily.time.forEach((day, i) => {
      if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return;
      const condition = skyOf(codes[i]);
      const high = num(highs[i]);
      const low = num(lows[i]);
      if (condition === null && high === null && low === null) return;
      days.push({ day, condition: condition ?? '', high, low });
    });
  }
  if (!now && !days.length) return null;
  return { now, days };
}

/**
 * The wall's weather from a held forecast at `at`: the reading is `stale`
 * past WEATHER_MAX_AGE_MS (or with no time), the days drop then too, and the
 * days start at the house's today.
 */
export function openMeteoView(held: OpenMeteoForecast, fetchedAt: number, unit: OpenMeteoPlace['unit'], at: Date): WeatherView {
  const age = at.getTime() - fetchedAt;
  const fresh = age <= WEATHER_MAX_AGE_MS && age >= -60_000;
  const today = houseDayOf(at);
  const forecast = fresh ? held.days.filter((d) => d.day >= today).slice(0, FORECAST_DAYS) : [];
  const observedAge = held.now?.observed_at ? at.getTime() - Date.parse(held.now.observed_at) : Infinity;
  return {
    now: held.now
      ? {
          condition: held.now.condition,
          temperature: held.now.temperature,
          unit: unit === 'fahrenheit' ? '°F' : '°C',
          observed_at: held.now.observed_at,
          stale: !fresh || observedAge > WEATHER_MAX_AGE_MS || observedAge < -60_000,
        }
      : null,
    forecast,
    forecast_at: forecast.length ? new Date(fetchedAt).toISOString() : null,
  };
}

// ---------------------------------------------------------------- the forecast, kept in memory

type Held = { key: string; forecast: OpenMeteoForecast | null; fetchedAt: number | null; triedAt: number | null; ok: boolean; reading?: Promise<void> };
let held: Held | null = null;

type Fetcher = (url: string, init: { signal: AbortSignal }) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

function heldFor(place: OpenMeteoPlace): Held {
  const key = openMeteoUrl(place);
  if (!held || held.key !== key) held = { key, forecast: null, fetchedAt: null, triedAt: null, ok: false };
  return held;
}

/** Read the forecast once now; one read at a time. Never throws. */
export function readOpenMeteo(place: OpenMeteoPlace, at: () => number = Date.now, fetcher: Fetcher = fetch): Promise<void> {
  const entry = heldFor(place);
  if (entry.reading) return entry.reading;
  entry.triedAt = at();
  entry.reading = fetcher(entry.key, { signal: AbortSignal.timeout(10_000) })
    .then(async (res) => {
      if (!res.ok) throw new Error('open-meteo answered with an error');
      const parsed = parseOpenMeteo(await res.json());
      if (!parsed) throw new Error('open-meteo answered with no forecast');
      entry.forecast = parsed;
      entry.fetchedAt = at();
      entry.ok = true;
    })
    .catch(() => { entry.ok = false; })
    .finally(() => { entry.reading = undefined; });
  return entry.reading;
}

/** Forget what is held; for tests. */
export function resetOpenMeteo(): void { held = null; }

/**
 * The wall panel's weather from Open-Meteo, or undefined when no place is
 * named or nothing has been read yet. Starts a read when one is due.
 */
export function openMeteoWeather(at: Date, place: OpenMeteoPlace | null = openMeteoPlace(), fetcher: Fetcher = fetch): WeatherView | undefined {
  if (!place) return undefined;
  const entry = heldFor(place);
  const now = at.getTime();
  const due = !entry.reading && (entry.triedAt === null || now - entry.triedAt >= (entry.ok ? FORECAST_EVERY_MS : FORECAST_RETRY_MS));
  if (due) void readOpenMeteo(place, () => Date.now(), fetcher);
  if (!entry.forecast || entry.fetchedAt === null) return undefined;
  return openMeteoView(entry.forecast, entry.fetchedAt, place.unit, at);
}
