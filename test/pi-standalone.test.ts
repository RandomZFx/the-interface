import { Database } from 'bun:sqlite';
import { afterAll, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pack } from '../examples/pi-standalone/pack.ts';
import { advice, envLine, restore } from '../examples/pi-standalone/restore.ts';

const repo = resolve(import.meta.dir, '..');
const tmp = mkdtempSync(join(tmpdir(), 'pi-standalone-'));
afterAll(() => {
  try { rmSync(tmp, { recursive: true, force: true }); } catch {} // Windows holds SQLite files a moment longer
});

const read = (db: string, sql: string) => {
  const handle = new Database(db, { readonly: true });
  const rows = handle.query(sql).all();
  handle.close();
  return rows;
};

test('a running server is packed whole and put on the Pi without losing what the Pi had', async () => {
  const server = join(tmp, 'server');
  mkdirSync(join(server, 'media'), { recursive: true });
  writeFileSync(join(server, 'media', 'a.jpg'), 'picture');
  writeFileSync(join(server, 'family.local.json'), '{"members":[]}');
  writeFileSync(join(server, 'gonzi-ca.pem'), 'certificate');
  const live = new Database(join(server, 'burrow.sqlite'), { create: true });
  live.exec('PRAGMA journal_mode = WAL; CREATE TABLE users (name TEXT); INSERT INTO users VALUES (\'Alex\')');
  // Still in the -wal file: the writer is open, as the live server is.
  live.exec("INSERT INTO users VALUES ('Sam')");

  const before = { db: process.env.BURROW_DB, family: process.env.BURROW_FAMILY_CONFIG };
  process.env.BURROW_DB = join(server, 'burrow.sqlite');
  delete process.env.BURROW_FAMILY_CONFIG;
  const out = join(tmp, 'pack');
  try {
    await pack(out, repo, {
      BURROW_DB: join(server, 'burrow.sqlite'),
      BURROW_MEDIA: join(server, 'media'),
      BURROW_PENSIEVE_CACHE: join(server, 'no-cache'),
      BURROW_PORT: '7780',
      BURROW_ALLOWED_HOSTS: '192.168.4.2:7780',
      BURROW_TZ: 'America/Chicago',
      GONZI_CA: join(server, 'gonzi-ca.pem'),
      GONZI_WALL_KEY: 'gw_$not`expanded',
      HOME: '/root',
    });
  } finally {
    before.db === undefined ? delete process.env.BURROW_DB : (process.env.BURROW_DB = before.db);
    if (before.family !== undefined) process.env.BURROW_FAMILY_CONFIG = before.family;
    live.close();
  }

  const pi = join(tmp, 'pi');
  mkdirSync(pi);
  writeFileSync(join(pi, 'pi.env'), 'BURROW_PORT=7780\n');
  writeFileSync(join(pi, '.env'), 'OLD=1\n');
  const done = restore(out, pi, 'stamp');

  expect(read(join(pi, 'burrow.sqlite'), 'SELECT name FROM users ORDER BY name')).toEqual([{ name: 'Alex' }, { name: 'Sam' }]);
  expect(readFileSync(join(pi, 'media', 'a.jpg'), 'utf8')).toBe('picture');
  expect(readFileSync(join(pi, 'family.local.json'), 'utf8')).toBe('{"members":[]}');
  expect(readFileSync(join(pi, 'gonzi-ca.pem'), 'utf8')).toBe('certificate');
  expect(readFileSync(join(done.backup!, '.env'), 'utf8')).toBe('OLD=1\n');
  expect(existsSync(join(pi, 'pi.env'))).toBe(true);
  const env = readFileSync(join(pi, '.env'), 'utf8');
  expect(env).toContain(`GONZI_CA='${pi.replace(/\\/g, '/')}/gonzi-ca.pem'`);
  expect(env).toContain("BURROW_WALL_NETS='127.0.0.1,::1,private'");
  expect(env).not.toMatch(/BURROW_(PORT|DB|ALLOWED_HOSTS)|HOME=/);
  expect(done.notes.join(' ')).toContain('BURROW_ALLOWED_HOSTS');

  // A second run keeps the first one's result too.
  restore(out, pi, 'again');
  expect(readdirSync(join(pi, 'backups')).sort()).toEqual(['before-migrate-again', 'before-migrate-stamp']);
});

test('a pack with no household in it changes nothing', () => {
  const bad = join(tmp, 'bad');
  const pi = join(tmp, 'untouched');
  mkdirSync(bad);
  mkdirSync(pi);
  const empty = new Database(join(bad, 'burrow.sqlite'), { create: true });
  empty.exec('CREATE TABLE users (name TEXT)');
  empty.close();
  writeFileSync(join(pi, '.env'), 'OLD=1\n');
  expect(() => restore(bad, pi)).toThrow('not a household');
  expect(readdirSync(pi)).toEqual(['.env']);
});

test('settings are read back by the shell exactly as written', () => {
  const sh = Bun.which('sh');
  if (!sh) return;
  const values = {
    A: 'plain',
    B: '{"media_player.kitchen":"Kitchen"}',
    C: 'gw_$HOME`x` \\n',
    D: "Sam's \"house\" $PATH",
  };
  const file = join(tmp, 'values.env').replace(/\\/g, '/');
  writeFileSync(file, `# comment\n${Object.entries(values).map(([k, v]) => envLine(k, v)).join('\n')}\n`);
  const common = join(repo, 'examples/pi-standalone/common.sh').replace(/\\/g, '/');
  const out = Bun.spawnSync([sh, '-c', `set -eu; . "${common}"; load_env "${file}"; printf '%s\\n' "$A" "$B" "$C" "$D"`]);
  expect(out.stdout.toString().split('\n').slice(0, 4)).toEqual(Object.values(values));
});

test('advice names settings that only the old server understood', () => {
  const notes = advice({ BURROW_HASS_URL: 'http://homeassistant:8123', BURROW_IMMICH_URL: 'http://192.168.4.2:2283' }).join(' ');
  expect(notes).toContain('BURROW_HASS_URL');
  expect(notes).not.toContain('BURROW_IMMICH_URL');
});
