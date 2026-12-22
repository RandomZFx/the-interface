import { expect, test } from 'bun:test';
import { join } from 'node:path';

/** The monitor is asked for its settings rarely: every page reads them once a minute. */
test('monitor readings are remembered until ten minutes pass or one is changed', () => {
  const run = Bun.spawnSync(['python3', '-B', '-c', `
import json, sys
sys.path.insert(0, ${JSON.stringify(join(import.meta.dir, '../examples/pi-helper'))})
import interface_helper as h
now = [0.0]; h.time.monotonic = lambda: now[0]
h.shutil.which = lambda name: name
level = {'10': 70, '62': 40}; gets = []
def fake(args, timeout=0):
    verb, code = args[2], args[3]
    if verb == 'setvcp':
        level[code] = int(args[4]); return True, ''
    gets.append(code); return True, f'VCP {code} C {level[code]} 100'
h.run = fake
h.display(); h.display(); now[0] = 599; h.display(); out = {'first': len(gets)}
now[0] = 600; h.display(); out['later'] = len(gets)
h.set_brightness(30); out['set'] = h.display()['brightness']; out['end'] = len(gets)
print(json.dumps(out))
`]);
  expect(run.stderr.toString()).toBe('');
  expect(JSON.parse(run.stdout.toString())).toEqual({ first: 2, later: 4, set: 30, end: 5 });
});
