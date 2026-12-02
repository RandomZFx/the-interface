import type { ReactNode } from 'react';
import { WALL_DOCK, type WallDoor } from '../contract.ts';

const ICONS: Record<(typeof WALL_DOCK)[number]['id'], ReactNode> = {
  day: <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>,
  family: <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="4" /><path d="M8 12.5l3 3 5-6" /></svg>,
  note: <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4z" /><path d="M13.5 6.5l4 4" /></svg>,
  music: <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18V6l11-2v12" /><circle cx="6.5" cy="18" r="2.5" /><circle cx="17.5" cy="16" r="2.5" /></svg>,
  watch: <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="5" width="19" height="14" rx="4" /><path d="M10 9.2v5.6l4.8-2.8z" /></svg>,
};

/**
 * The dock: four doors along the foot of the board, each an icon, a name and a
 * line under it. Calendar, Tasks, Notes and Watch.
 */
export function Dock({ onDoor }: { onDoor: (door: WallDoor) => void; pat?: ReactNode }) {
  return (
    <nav className="wall-dock" data-wall-card="dock" aria-label="Open a screen">
      {WALL_DOCK.map((door) => (
        <div key={door.id} className="wall-door-slot">
          <button type="button" className="wall-door" data-wall-door={door.id} onClick={() => onDoor(door.id)}>
            <span className="wall-door-icon">{ICONS[door.id]}</span>
            <span className="wall-door-words"><b>{door.label}</b><span>{door.sub}</span></span>
          </button>
        </div>
      ))}
    </nav>
  );
}
