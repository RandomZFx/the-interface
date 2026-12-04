import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Glob } from 'bun';
import { bluetoothList, inNight, stepTime, timeWords } from '../client/src/wall/settings/helper.ts';

describe('wall Settings: the night window and its times (2026-12)', () => {
  const at = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); const d = new Date(2026, 11, 2); d.setHours(h!, m!); return d; };
  test('a window across midnight, one inside a day, and an off switch', () => {
    const night = { enabled: true, off: '23:00', on: '06:30' };
    expect(['23:00', '23:59', '00:00', '06:29'].every((t) => inNight(night, at(t)))).toBe(true);
    expect(['06:30', '12:00', '22:59'].some((t) => inNight(night, at(t)))).toBe(false);
    const nap = { enabled: true, off: '13:00', on: '15:00' };
    expect(inNight(nap, at('14:00'))).toBe(true);
    expect(inNight(nap, at('15:00'))).toBe(false);
    expect(inNight({ ...night, enabled: false }, at('02:00'))).toBe(false);
  });
  test('times step by half hours round the clock and read as a clock does', () => {
    expect(stepTime('23:30', 30)).toBe('00:00');
    expect(stepTime('00:00', -30)).toBe('23:30');
    expect(timeWords('23:00')).toBe('11:00 PM');
    expect(timeWords('00:30')).toBe('12:30 AM');
    expect(timeWords('12:00')).toBe('12:00 PM');
  });
});

describe('a wall screen owns its outermost style name (2026-12)', () => {
  // Every stylesheet is loaded on every page, so a second rule for the same name squeezes the screen:
  // the phone's Wall settings page once made the wall's Settings 640 px wide.
  test('each is laid out by one rule, in one file', () => {
    const root = join(import.meta.dir, '../client/src');
    const sheets = [...new Glob('**/*.css').scanSync(root)].map((file) => readFileSync(join(root, file), 'utf8'));
    expect(sheets.length).toBeGreaterThan(20);
    for (const name of ['wall-settings', 'wall-listen', 'wall-note', 'todo-door', 'wall-watch-view', 'wall-spotify', 'wall-now-what']) {
      const rules = sheets.flatMap((css) => css.match(new RegExp(`^\\.${name} \\{`, 'gm')) ?? []);
      expect(`${name}: ${rules.length}`).toBe(`${name}: 1`);
    }
  });
});

test('the Bluetooth list: connected, then known, then new; a phone only once paired', () => {
  const d = (name: string, more: object = {}) => ({ mac: name, name, paired: false, connected: false, kind: '', audio: true, phone: false, ...more });
  const list = bluetoothList([d('New B'), d('Phone', { phone: true, paired: true }), d('Stranger', { phone: true }), d('New A'), d('Known', { paired: true }), d('On', { paired: true, connected: true })]);
  expect(list.map((one) => one.name)).toEqual(['On', 'Known', 'Phone', 'New A', 'New B']);
});

test('the Pi lists a found device only when it is named and plays sound', () => {
  const infos = ['\tName: Soundbar\n\tIcon: audio-card\n', '\tAlias: 4C-11-22\n\tIcon: audio-card\n', '\tName: Tag 7\n', '\tName: TV\n\tUUID: Audio Sink (0000110b-0000)\n'];
  const run = Bun.spawnSync(['python3', '-B', '-c', `import json,sys; sys.path.insert(0, ${JSON.stringify(join(import.meta.dir, '../examples/pi-helper'))})
import interface_helper as h; print(json.dumps([h.worth_showing(i) for i in json.loads(sys.argv[1])]))`, JSON.stringify(infos)]);
  expect(JSON.parse(run.stdout.toString())).toEqual([true, false, false, true]);
});
