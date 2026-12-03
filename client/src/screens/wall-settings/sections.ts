/**
 * The parents' wall settings (run ISA wall-kit, build plan
 * A-R2; approved mockup beats-9-parents.html): one section per thing a parent
 * sets for the kitchen wall from a signed-in phone, each its lane's file.
 *
 * The page /wall-settings lists the sections that are on, in the mockup's
 * order, and /wall-settings/<id> opens one. A section is on only while its
 * lane's file says READY; while every one is off there is no such page and
 * both addresses are what any unknown address is today.
 */
import type { ComponentType } from 'react';
import type { Person } from '../../api.ts';
import * as faces from './FacesSection.tsx';
import * as countdowns from './CountdownsSection.tsx';
import * as dinner from './DinnerSection.tsx';
import * as calendar from './CalendarSection.tsx';
import * as note from './NoteSection.tsx';

/** What every section is handed: the signed-in parent and the app's navigation. */
export type WallSettingsSectionProps = { me: Person; go: (href: string) => void };

export type WallSettingsSection = {
  id: string;
  /** The hub row's words, as the mockup names it. */
  label: string;
  /** One line under it: what it changes. */
  note: string;
  lane: string;
  ready: boolean;
  Section: ComponentType<WallSettingsSectionProps>;
};

export const WALL_SETTINGS_PATH = '/wall-settings';

export const WALL_SETTINGS_SECTIONS: readonly WallSettingsSection[] = [
  { id: 'faces', label: 'Faces', note: 'The photo used for each of you', lane: 'C', ready: faces.READY, Section: faces.FacesSection },
  { id: 'countdowns', label: 'Countdowns', note: 'Trips, birthdays and holidays', lane: 'D4', ready: countdowns.READY, Section: countdowns.CountdownsSection },
  { id: 'dinner', label: 'Dinner', note: 'What is for dinner this week', lane: 'D10', ready: dinner.READY, Section: dinner.DinnerSection },
  { id: 'calendar', label: 'Adding events at the wall', note: 'Turn it on or off, and check it', lane: 'H', ready: calendar.READY, Section: calendar.CalendarSection },
  { id: 'note', label: 'Notes', note: 'Bring back a note that was cleared', lane: 'E', ready: note.READY, Section: note.NoteSection },
];

/**
 * What an address opens: 'hub' for /wall-settings, a section's id for
 * /wall-settings/<id>, or null when it is not a page: not a parent, no
 * section on, or a section that is off.
 */
export function wallSettingsPage(
  path: string,
  role: Person['role'],
  sections: readonly WallSettingsSection[] = WALL_SETTINGS_SECTIONS,
): 'hub' | string | null {
  if (role !== 'admin') return null;
  const on = sections.filter((section) => section.ready);
  if (on.length === 0) return null;
  if (path === WALL_SETTINGS_PATH) return 'hub';
  if (!path.startsWith(`${WALL_SETTINGS_PATH}/`)) return null;
  const id = path.slice(WALL_SETTINGS_PATH.length + 1);
  return on.some((section) => section.id === id) ? id : null;
}
