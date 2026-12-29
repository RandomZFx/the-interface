/**
 * Puts what pack.ts packed into this Pi's data folder. Whatever is there is
 * moved aside into backups/before-migrate-<time>/ first; nothing is deleted.
 * The server must be stopped (migrate.sh does that).
 *
 *   bun restore.ts <unpacked-dir> <data-dir>
 */
import { Database } from 'bun:sqlite';
import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

/** Settings that belong to the machine, not the household: install.sh writes them in pi.env. */
const OF_THE_MACHINE = ['BURROW_HOST', 'BURROW_PORT', 'BURROW_DB', 'BURROW_MEDIA', 'BURROW_PENSIEVE_CACHE', 'BURROW_BACKUP', 'BURROW_EXPORT', 'BURROW_DEMO_MODE', 'BURROW_FAMILY_CONFIG', 'BURROW_ALLOWED_HOSTS'];
const MOVED = ['burrow.sqlite', 'burrow.sqlite-wal', 'burrow.sqlite-shm', 'media', 'pensieve-cache', 'family.local.json', '.env'];

/** One line a systemd EnvironmentFile and common.sh both read back unchanged. */
export function envLine(key: string, value: string): string {
  if (/[\r\n]/.test(value)) throw new Error(`${key} holds more than one line`);
  return value.includes("'") ? `${key}="${value.replace(/["\\$`]/g, '\\$&')}"` : `${key}='${value}'`;
}

/** What the person should know about the settings brought over. Names only: never a value. */
export function advice(settings: Record<string, string>): string[] {
  const out: string[] = [];
  if (settings.BURROW_ALLOWED_HOSTS !== undefined) out.push('BURROW_ALLOWED_HOSTS was left out: it named the old server.');
  for (const [key, value] of Object.entries(settings)) {
    if (!/_URL$/.test(key) || !value) continue;
    let host: string;
    try { host = new URL(value).hostname; } catch { continue; }
    if (host === 'localhost' || host.startsWith('127.') || host === 'host.docker.internal' || !/[.:]/.test(host)) {
      out.push(`${key} points at a name only the old server knows. Change it in .env to the server's address on your network.`);
    }
  }
  if (settings.BURROW_WEATHER_ENTITY && !settings.BURROW_WEATHER_LAT) {
    out.push('The weather comes from Home Assistant, so it stops when that box is off. For weather without it, remove BURROW_WEATHER_ENTITY and set BURROW_WEATHER_LAT, BURROW_WEATHER_LON and BURROW_WEATHER_UNIT.');
  }
  if (settings.BURROW_FFMPEG && !existsSync(settings.BURROW_FFMPEG)) out.push('Live Photo motion needs ffmpeg: sudo apt install ffmpeg.');
  return out;
}

export function restore(from: string, data: string, stamp = new Date().toISOString().replace(/[:.]/g, '-')): { backup: string | null; notes: string[] } {
  const source = join(from, 'burrow.sqlite');
  if (!existsSync(source)) throw new Error('the pack holds no database');
  const db = new Database(source, { readonly: true });
  const check = db.query<{ integrity_check: string }, []>('PRAGMA integrity_check').get()?.integrity_check;
  const people = db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM users').get()?.n ?? 0;
  db.close();
  if (check !== 'ok' || people === 0) throw new Error(`the database in the pack is not a household's (${check}, ${people} people)`);
  const settings = JSON.parse(readFileSync(join(from, 'settings.json'), 'utf8')) as Record<string, string>;

  // Everything that can refuse does so before the first file moves.
  const dataDir = resolve(data).replace(/\\/g, '/');
  const lines = Object.entries(settings)
    .filter(([key]) => !OF_THE_MACHINE.includes(key))
    .map(([key, value]) => envLine(key, value.replace(/^@DATA@(?=\/)/, dataDir).replace(/^\/app\/var(?=\/|$)/, dataDir)));
  if (settings.BURROW_WALL_NETS === undefined) lines.push(envLine('BURROW_WALL_NETS', '127.0.0.1,::1,private'));

  mkdirSync(data, { recursive: true });
  const extra = existsSync(join(from, 'files')) ? readdirSync(join(from, 'files')) : [];
  const present = [...MOVED, ...extra].filter((name) => existsSync(join(data, name)));
  let backup: string | null = null;
  if (present.length) {
    backup = join(data, 'backups', `before-migrate-${stamp}`);
    if (existsSync(backup)) throw new Error(`${backup} already exists`);
    mkdirSync(backup, { recursive: true, mode: 0o700 });
    for (const name of present) renameSync(join(data, name), join(backup, name));
  }

  cpSync(source, join(data, 'burrow.sqlite'));
  for (const name of ['media', 'pensieve-cache', 'family.local.json']) {
    if (existsSync(join(from, name))) cpSync(join(from, name), join(data, name), { recursive: true });
  }
  for (const name of extra) cpSync(join(from, 'files', name), join(data, name));
  writeFileSync(join(data, '.env'), `# Brought over from the old server.\n${lines.join('\n')}\n`, { mode: 0o600 });
  chmodSync(join(data, 'burrow.sqlite'), 0o600);
  return { backup, notes: advice(settings) };
}

if (import.meta.main) {
  const [from, data] = process.argv.slice(2);
  if (!from || !data) throw new Error('usage: bun restore.ts <unpacked-dir> <data-dir>');
  const done = restore(from, data);
  if (done.backup) console.log(`What this Pi had is kept in ${done.backup}`);
  for (const note of done.notes) console.log(`note: ${note}`);
  console.log('RESTORED');
}
