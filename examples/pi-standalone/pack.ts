/**
 * Runs inside the old server's container (server-pack.sh), so the settings it
 * reads are the ones the server is really using. Writes one folder holding a
 * consistent database, the uploads, the family file, the photo cache and the
 * settings. Changes nothing of the server's own data.
 *
 *   bun pack.ts <out-dir> [app-dir]
 */
import { Database } from 'bun:sqlite';
import { cpSync, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export async function pack(out: string, app: string, env: Record<string, string | undefined> = process.env): Promise<string[]> {
  const notes: string[] = [];
  const dbPath = env.BURROW_DB || join(app, 'var', 'burrow.sqlite');
  if (!existsSync(dbPath)) throw new Error(`no database at ${dbPath}`);
  if (existsSync(out)) throw new Error(`${out} already exists`);
  mkdirSync(join(out, 'files'), { recursive: true, mode: 0o700 });

  // VACUUM INTO reads one point in time, with what is still in the -wal file. A plain copy would not.
  const target = join(out, 'burrow.sqlite');
  const live = new Database(dbPath);
  live.exec('PRAGMA busy_timeout = 10000');
  live.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
  live.close();
  const copy = new Database(target, { readonly: true });
  const check = copy.query<{ integrity_check: string }, []>('PRAGMA integrity_check').get()?.integrity_check;
  copy.close();
  if (check !== 'ok') throw new Error(`the copy did not verify: ${check}`);

  const folders = {
    media: env.BURROW_MEDIA || join(app, 'var', 'media'),
    'pensieve-cache': env.BURROW_PENSIEVE_CACHE || join(app, 'var', 'pensieve-cache'),
  };
  for (const [name, from] of Object.entries(folders)) {
    if (existsSync(from)) cpSync(from, join(out, name), { recursive: true });
  }

  const settings: Record<string, string> = {};
  for (const [key, value] of Object.entries(env)) {
    if (/^(BURROW|GONZI)_/.test(key) && value !== undefined) settings[key] = value;
  }

  // Ask the server's own code which family file it reads; the tracked sample one is not the family's.
  const config = await import(pathToFileURL(join(app, 'server/lib/family-config.ts')).href);
  const family = resolve(app, config.resolveFamilyConfigPath());
  if (basename(family) !== 'family.json') cpSync(family, join(out, 'family.local.json'));
  else notes.push('The server has no family file of its own (the people are in the database all the same).');
  delete settings.BURROW_FAMILY_CONFIG;

  // A settings value naming a file of the server's (Gonzi's certificate) travels with it.
  for (const key of ['GONZI_CA']) {
    const file = settings[key];
    if (!file) continue;
    const from = resolve(app, file);
    if (existsSync(from) && statSync(from).isFile()) {
      cpSync(from, join(out, 'files', basename(from)));
      settings[key] = `@DATA@/${basename(from)}`;
    } else notes.push(`${key} names a file that is not there; set it on the Pi by hand.`);
  }

  writeFileSync(join(out, 'settings.json'), JSON.stringify(settings, null, 2), { mode: 0o600 });
  return notes;
}

if (import.meta.main) {
  const [out, app] = process.argv.slice(2);
  if (!out) throw new Error('usage: bun pack.ts <out-dir> [app-dir]');
  for (const note of await pack(out, app ?? process.cwd())) console.log(`note: ${note}`);
}
