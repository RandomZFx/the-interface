/**
 * The header's Gonzi button and the conversation are in different places: the
 * button comes and goes with the home board, and the conversation is mounted
 * once for the whole wall, so "Hey Gonzi" is heard on every page.
 */
import { useSyncExternalStore } from 'react';
import { GonziButtonView } from './GonziSheet.tsx';

let live = false;
let ask: (() => void) | null = null;
const listeners = new Set<() => void>();

/** The conversation says whether it is up, so the button can show it. */
export function setGonziLive(next: boolean): void {
  if (live === next) return;
  live = next;
  for (const fn of listeners) fn();
}

/** The conversation takes the button's taps while it is mounted. */
export function onGonziAsked(open: () => void): () => void {
  ask = open;
  return () => { if (ask === open) ask = null; };
}

export function askGonzi(): void {
  ask?.();
}

export function GonziButton() {
  const up = useSyncExternalStore((fn) => { listeners.add(fn); return () => listeners.delete(fn); }, () => live, () => false);
  return <GonziButtonView live={up} onOpen={askGonzi} />;
}
