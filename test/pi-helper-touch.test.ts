import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * The Pi helper's touchscreen watch (2026-12), run by python3 against a made-up /sys: a Pi 4 with the
 * monitor's hub in socket 3. Losing it restarts that socket and no other, waits longer each time, and
 * always leaves the socket on.
 */
test('a lost touchscreen restarts its own USB port, backs off, and is told when it is back', () => {
  const sys = mkdtempSync(join(tmpdir(), 'pi-sys-'));
  try {
    const hub = join(sys, 'devices/usb1/1-1');
    const port = join(hub, '1-1:1.0/1-1-port3');
    const input = join(hub, '1-1.3/1-1.3.3/1-1.3.3:1.0/0003:222A:0001.0007/input/input14');
    mkdirSync(join(input, 'event4'), { recursive: true });
    mkdirSync(port, { recursive: true });
    mkdirSync(join(sys, 'class/input'), { recursive: true });
    writeFileSync(join(hub, 'idVendor'), '2109\n');
    writeFileSync(join(hub, 'idProduct'), '3431\n');
    writeFileSync(join(port, 'disable'), '0');
    writeFileSync(join(input, 'properties'), '2\n');
    symlinkSync(input, join(input, 'event4/device'));
    symlinkSync(port, join(hub, '1-1.3/port'));
    symlinkSync(join(input, 'event4'), join(sys, 'class/input/event4'));
    const run = Bun.spawnSync(['python3', '-B', '-c', `
import json, os, sys
sys.path.insert(0, ${JSON.stringify(join(import.meta.dir, '../examples/pi-helper'))})
import interface_helper as h
h.SYS = ${JSON.stringify(sys)}
h.save_state = lambda: None
h.print = lambda *a, **k: None
h.time.sleep = lambda s: None
writes = []
real = h.write_port
h.write_port = lambda p, v: (writes.append([os.path.basename(p), v]), real(p, v))[1]
out = {}
h.touch_pass(0); out['start'] = h.touch(); out['port'] = os.path.basename(h._touch['port'])
link = h.SYS + '/class/input/event4'; to = os.readlink(link); os.remove(link)
tries = []
for t in range(2, 120, 2):
    before = h._touch['tries']; h.touch_pass(t)
    if h._touch['tries'] > before: tries.append(t)
out['lost'] = h.touch()['lost']; out['tries'] = tries; out['writes'] = writes
os.symlink(to, link); h.touch_pass(200); out['back'] = h.touch()
print(json.dumps(out))
`]);
    expect(run.stderr.toString()).toBe('');
    const out = JSON.parse(run.stdout.toString());
    expect(out.start).toEqual({ lost: false, tries: 0 });
    expect(out.port).toBe('1-1-port3');
    expect(out.lost).toBe(true);
    expect(out.tries).toEqual([8, 24, 54, 114]);
    expect(out.writes).toEqual(Array.from({ length: 4 }, () => [['1-1-port3', '1'], ['1-1-port3', '0']]).flat());
    expect(readFileSync(join(port, 'disable'), 'utf8')).toBe('0');
    expect(out.back).toEqual({ lost: false, tries: 0 });
  } finally {
    rmSync(sys, { recursive: true, force: true });
  }
});

test('when restarting its own port does not help, every Pi port goes off and on, ever more rarely', () => {
  const sys = mkdtempSync(join(tmpdir(), 'pi-sys-'));
  try {
    const hub = join(sys, 'bus/usb/devices/1-1');
    const ports = [
      join(sys, 'bus/usb/devices/1-1:1.0/1-1-port1'),
      join(sys, 'bus/usb/devices/1-1:1.0/1-1-port3'),
      join(sys, 'bus/usb/devices/2-0:1.0/usb2-port1'),
    ];
    mkdirSync(hub, { recursive: true });
    writeFileSync(join(hub, 'idVendor'), '2109\n');
    writeFileSync(join(hub, 'idProduct'), '3431\n');
    for (const port of ports) {
      mkdirSync(port, { recursive: true });
      writeFileSync(join(port, 'disable'), '0');
    }
    const run = Bun.spawnSync(['python3', '-B', '-c', `
import json, os, sys
sys.path.insert(0, ${JSON.stringify(join(import.meta.dir, '../examples/pi-helper'))})
import interface_helper as h
h.SYS = ${JSON.stringify(sys)}
h.print = lambda *a, **k: None
h.time.sleep = lambda s: None
h._touch['port'] = h.SYS + '/bus/usb/devices/1-1:1.0/1-1-port3'
alls = []
real = h.restart_all
def spy():
    done = real()
    if done: alls.append(now)
    return done
h.restart_all = spy
for now in range(0, 9000, 2): h.touch_pass(now)
out = {'alls': alls}
# a disk on USB: its power is never cut
disk = h.SYS + '/devices/usb1/1-1/1-1.2/block/sda'
os.makedirs(disk); os.makedirs(h.SYS + '/block'); os.symlink(disk, h.SYS + '/block/sda')
out['withDisk'] = real()
print(json.dumps(out))
`]);
    expect(run.stderr.toString()).toBe('');
    const out = JSON.parse(run.stdout.toString());
    expect(out.alls[0]).toBeLessThan(60);
    const gaps = out.alls.slice(1).map((at: number, i: number) => at - out.alls[i]);
    expect(gaps.length).toBeGreaterThanOrEqual(4);
    for (const [i, least] of [300, 600, 1200, 2400].entries()) expect(gaps[i]).toBeGreaterThanOrEqual(least);
    expect(out.withDisk).toBe(false);
    for (const port of ports) expect(readFileSync(join(port, 'disable'), 'utf8')).toBe('0');
  } finally {
    rmSync(sys, { recursive: true, force: true });
  }
});
