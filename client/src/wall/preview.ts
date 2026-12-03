/**
 * A second look at the wall, from a desk (2026-12): `bun run preview:wall`, or
 * `/panel?preview` on any computer. It shows the same live house and its taps
 * are real, but it is not the kitchen screen: it plays no sound and never
 * reports that a song or a video ended or failed, so it cannot skip what the
 * kitchen is playing. Decided once, as the page loads.
 */
const dev = Boolean((import.meta as { env?: { DEV?: boolean } }).env?.DEV);

export const WALL_PREVIEW: boolean = typeof location !== 'undefined' && typeof location.search === 'string'
  && (dev || new URLSearchParams(location.search).has('preview'));
