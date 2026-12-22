import { expect, test } from 'bun:test';
import { join } from 'node:path';

/** Sleep keeps the picture on (cutting it powers down the monitor's touchscreen): backlight to 0 and back. */
test('sleeping the screen turns the backlight down, never the output off, and waking restores it', () => {
  const run = Bun.spawnSync(['python3', '-B', '-c', `
import json, sys
sys.path.insert(0, ${JSON.stringify(join(import.meta.dir, '../examples/pi-helper'))})
import interface_helper as h
h.save_state = lambda: None
level = [70]; ran = []
h.run = lambda args, timeout=0: (ran.append(args), (True, ''))[1]
h.vcp = lambda code: (level[0], 100)
h.ddc = lambda *a, **k: (level.__setitem__(0, int(a[2])), (True, ''))[1]
h.screen(False); h.screen(False); asleep = [level[0], h._state['screen_on']]
h.screen(True)
print(json.dumps({'asleep': asleep, 'awake': [level[0], h._state['screen_on']], 'off': [a for a in ran if '--off' in a]}))
`]);
  expect(run.stderr.toString()).toBe('');
  expect(JSON.parse(run.stdout.toString())).toEqual({ asleep: [0, false], awake: [70, true], off: [] });
});
