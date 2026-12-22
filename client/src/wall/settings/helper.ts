/**
 * The Pi device helper (examples/pi-helper/interface_helper.py), as the wall
 * calls it: on the kitchen Pi only, at 127.0.0.1. Any other screen has no
 * helper, and every call says so rather than throwing.
 */
export const HELPER_URL = 'http://127.0.0.1:7781';

export type HelperOutput = { id: number; name: string; bluetooth: boolean; default: boolean };
export type HelperDevice = { mac: string; name: string; paired: boolean; connected: boolean; kind: string; audio: boolean; phone: boolean };
export type HelperStatus = {
  audio: { outputs: HelperOutput[]; volume: number | null; muted: boolean };
  bluetooth: { available: boolean; powered: boolean; discoverable: boolean; scanning: boolean; devices: HelperDevice[] };
  display: {
    brightness: number; hardware_brightness: boolean; monitor_volume: number | null; soft_brightness: number;
    screen_on: boolean; night: { enabled: boolean; off: string; on: string };
  };
  music: { spotify: boolean; airplay: boolean; name: string };
};
export type HelperAnswer = { ok: boolean; message: string; status: HelperStatus };

export async function helperStatus(signal?: AbortSignal): Promise<HelperStatus | null> {
  try {
    const res = await fetch(`${HELPER_URL}/status`, { signal: signal ?? AbortSignal.timeout(8000) });
    return res.ok ? ((await res.json()) as HelperStatus) : null;
  } catch {
    return null;
  }
}

/** Has the helper put the screen to sleep? False where there is no helper (or an older one). */
export async function asleepStatus(): Promise<boolean> {
  try {
    const res = await fetch(`${HELPER_URL}/asleep`, { signal: AbortSignal.timeout(4000) });
    return res.ok && ((await res.json()) as { asleep?: boolean }).asleep === true;
  } catch {
    return false;
  }
}

/** Has the touchscreen dropped off USB? Null where there is no helper (or an older one). */
export async function touchStatus(): Promise<{ lost: boolean; tries: number } | null> {
  try {
    const res = await fetch(`${HELPER_URL}/touch`, { signal: AbortSignal.timeout(8000) });
    return res.ok ? ((await res.json()) as { lost: boolean; tries: number }) : null;
  } catch {
    return null;
  }
}

export async function helperDo(path: string, body: Record<string, unknown> = {}): Promise<HelperAnswer | null> {
  try {
    const res = await fetch(`${HELPER_URL}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(40000),
    });
    return (await res.json()) as HelperAnswer;
  } catch {
    return null;
  }
}

/** Is it night by this schedule at `now` (HH:MM, the house's local clock)? Mirrors the helper's in_night. */
export function inNight(night: { enabled: boolean; off: string; on: string }, now: Date): boolean {
  if (!night.enabled) return false;
  const t = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  return night.off > night.on ? night.off <= t || t < night.on : night.off <= t && t < night.on;
}

/** Step a HH:MM time by `minutes`, wrapping round the day. */
export function stepTime(hhmm: string, minutes: number): string {
  const [h, m] = hhmm.split(':').map(Number);
  const total = ((((h ?? 0) * 60 + (m ?? 0) + minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/** "11:00 PM" from "23:00". */
export function timeWords(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  const hour = (h ?? 0) % 12 || 12;
  return `${hour}:${String(m ?? 0).padStart(2, '0')} ${(h ?? 0) < 12 ? 'AM' : 'PM'}`;
}

/** Tell the wall's dimmer and night-wake that the display settings changed. */
export const DISPLAY_EVENT = 'interface-display';

/** The Bluetooth list's order: what is connected, what is known, then what was just found; phones only once paired. */
export function bluetoothList(devices: HelperDevice[]): HelperDevice[] {
  const rank = (d: HelperDevice) => (d.connected ? 0 : d.paired ? 1 : 2);
  return devices
    .filter((d) => !d.phone || d.paired)
    .sort((a, b) => rank(a) - rank(b) || Number(a.phone) - Number(b.phone) || a.name.localeCompare(b.name));
}
