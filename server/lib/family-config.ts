import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

// Apart from seed.ts so a module can read the family's file without importing the whole registry.
export type RawFamilyRole = 'admin' | 'member' | 'parent' | 'child' | 'guest';

export function normalizeFamilyRole(role: unknown): 'admin' | 'member' | 'guest' {
  if (role === 'admin' || role === 'parent') return 'admin';
  if (role === 'guest') return 'guest';
  if (role === 'member' || role === 'child') return 'member';
  return 'member';
}

export function normalizePronoun(pronoun: unknown): 'her' | 'him' | null {
  if (typeof pronoun !== 'string') return null;
  const p = pronoun.trim().toLowerCase();
  if (p === 'him' || p === 'he' || p === 'he/him' || p === 'his') return 'him';
  if (p === 'her' || p === 'she' || p === 'she/her' || p === 'hers') return 'her';
  return null;
}

export function resolveFamilyConfigPath(): string {
  const envPath = process.env.BURROW_FAMILY_CONFIG?.trim();
  if (envPath && existsSync(envPath)) return envPath;
  const dbLocalPath = join(
    dirname(process.env.BURROW_DB || join(import.meta.dir, '../../var/burrow.sqlite')),
    'family.local.json',
  );
  if (existsSync(dbLocalPath)) return dbLocalPath;
  const dataLocalPath = join(import.meta.dir, '../../data/family.local.json');
  if (existsSync(dataLocalPath)) return dataLocalPath;
  return join(import.meta.dir, '../../data/family.json');
}

export function familyConfigPath(): string {
  return resolveFamilyConfigPath();
}

export type SeedUser = {
  name: string;
  username: string;
  role: 'admin' | 'member' | 'guest';
  auth: 'password';
  glyph: string;
  birthday: string | null;
  blurb: string;
  sort: number;
  deck: boolean;
  pronoun?: 'him' | 'her' | null;
  called?: string;
  pin?: string;
  earnsKoin?: boolean;
};

export type FamilyConfig = {
  houseName: string;
  dailyTitle: string;
  coinName: string;
  members: SeedUser[];
  zones: [string, string[]][];
  habits: [string, number, number][];
  shop: [string, number][];
};

export type HouseBranding = {
  houseName: string;
  dailyTitle: string;
  coinName: string;
};

export function readFamilyConfig(configPath = resolveFamilyConfigPath()): FamilyConfig {
  const raw = JSON.parse(readFileSync(configPath, 'utf8')) as Partial<FamilyConfig> & {
    members?: (Partial<SeedUser> & { role?: RawFamilyRole; pronoun?: string | null })[];
  };
  return {
    houseName: typeof raw.houseName === 'string' && raw.houseName.trim() ? raw.houseName.trim() : 'The Burrow',
    dailyTitle: typeof raw.dailyTitle === 'string' && raw.dailyTitle.trim() ? raw.dailyTitle.trim() : 'The Daily Burrow',
    coinName: typeof raw.coinName === 'string' && raw.coinName.trim() ? raw.coinName.trim() : 'Burrow Koin',
    members: (raw.members ?? []).map((m, idx) => {
      const pronoun = normalizePronoun(m.pronoun);
      return {
        name: String(m.name ?? ''),
        username: String(m.username ?? ''),
        role: normalizeFamilyRole(m.role),
        auth: 'password' as const,
        glyph: typeof m.glyph === 'string' && m.glyph.trim() ? m.glyph : '🙂',
        birthday: m.birthday ?? null,
        blurb: typeof m.blurb === 'string' ? m.blurb : '',
        sort: typeof m.sort === 'number' ? m.sort : (idx + 1) * 10,
        deck: m.deck ?? true,
        ...(pronoun ? { pronoun } : {}),
        ...(m.called ? { called: m.called } : {}),
        ...(m.pin ? { pin: m.pin } : {}),
        ...(m.earnsKoin !== undefined ? { earnsKoin: m.earnsKoin } : {}),
      };
    }),
    zones: raw.zones ?? [],
    habits: raw.habits ?? [],
    shop: raw.shop ?? [],
  };
}
