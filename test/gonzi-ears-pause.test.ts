/** When Gonzi's ears decide you stopped talking: a voice near your own loudness counts, noise does not. */
import { expect, test } from 'bun:test';

const script = `
import sys; sys.path.insert(0, 'examples/pi-gonzi')
from gonzi_ears import PauseWatch
def run(noise_speech, noise_level):
    w, out = PauseWatch(500), None
    for i in range(10): out = w.step(0.2, i * 100, 0.9)
    for i in range(10, 20):
        out = w.step(noise_level, i * 100, noise_speech)
        if out == 'stop': break
    return out
print(run(0.05, 0.3), run(0.9, 0.02), run(0.9, 0.15))
`;

test('a loud clatter or faint chatter lets him stop; your own voice keeps him listening', () => {
  const p = Bun.spawnSync(['python3', '-c', script]);
  expect(p.stdout.toString().trim()).toBe('stop stop speaking');
});
