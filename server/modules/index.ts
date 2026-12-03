import type { DB } from '../db.ts';
import type { BurrowModule } from '../module.ts';
import { habitsFrom } from '../daily-habits.ts';
import { scriptorium } from './scriptorium/index.ts';
import { owlery } from './owlery/index.ts';
import { grocery } from './grocery/index.ts';
import { calendar } from './calendar/index.ts';
import { music } from './music/index.ts';
import { pensieve } from './pensieve/index.ts';
import { tasks } from './tasks/index.ts';
import { map } from './map/index.ts';
import { watch } from './watch/index.ts';
import { listen } from './listen/index.ts';
import { todo } from './todo/index.ts';

/**
 * THE REGISTRY.
 *
 * One line per module, and that line is the module's entire connection to the
 * app. Delete it and the module vanishes from the schema plan, the API, the
 * navigation, the home screen, the wall panel and the export — with no other
 * edit anywhere in the codebase. (ISC-42)
 */
export const MODULES: BurrowModule[] = [scriptorium, owlery, grocery, calendar, music, pensieve, tasks, map, watch, listen, todo];

/**
 * Registered but kept off the portal menu (2026-12 redesign): their data and
 * routes stay (the Map's timers and weather feed the wall header), and a module
 * comes back by leaving this list. The Map returns once Home Assistant is set up.
 */
export const HIDDEN_FROM_NAV: ReadonlySet<string> = new Set(['scriptorium', 'music', 'map', 'owlery', 'tasks']);

// Tasks asks the registered modules for the daily habits they keep (the contract's `dailyHabits`).
habitsFrom(() => MODULES);

export function moduleById(id: string): BurrowModule | undefined {
  return MODULES.find((m) => m.id === id);
}

/**
 * Start every module's background work. The SERVER calls this; `createApp`
 * deliberately does not, so building the app in a test or a script never
 * acquires a timer (`server/module.ts` § start).
 */
export function startModules(db: DB, mods: BurrowModule[] = MODULES): void {
  for (const m of mods) m.start?.(db);
}

// These take the module list as an argument so a test can pass a filtered one
// and watch the whole surface disappear — which is the actual claim.
export function allMigrations(mods: BurrowModule[] = MODULES) {
  return mods.flatMap((m) => m.migrations);
}

export function navigation(
  mods: BurrowModule[] = MODULES,
  viewer?: { admin?: boolean; family?: boolean; scopes?: string[] },
) {
  const scopes = viewer?.scopes;
  const visibleModules = scopes
    ? mods.filter(
        (module) =>
          scopes.includes('*') || scopes.includes(`${module.id}:read`),
      )
    : mods;
  return [
    { label: 'Home', glyph: '🏠', href: '/', order: 10 },
    ...visibleModules.filter(m => !HIDDEN_FROM_NAV.has(m.id) && (!m.parentsOnly || viewer?.admin === true)).map((m) => m.nav),
    ...(viewer?.family === false
      ? []
      : [{ label: 'Family', glyph: '🃏', href: '/family', order: 90 }]),
    ...(viewer?.admin
      ? [
          { label: 'The kitchen wall', glyph: '🖼', href: '/wall-settings', order: 79, adminOnly: true },
          { label: 'Admin', glyph: '🗝', href: '/admin', order: 95 },
        ]
      : []),
  ].sort((a, b) => a.order - b.order);
}
