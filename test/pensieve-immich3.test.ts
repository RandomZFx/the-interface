import { expect, test } from 'bun:test';
import { durationSeconds, storedItem } from '../server/modules/pensieve/items.ts';

test("a video's length reads from Immich 2 (a clock) and Immich 3 (milliseconds)", () => {
  expect(durationSeconds('0:01:12.34500')).toBe(72);
  expect(durationSeconds(72_345)).toBe(72);
  expect(durationSeconds(0)).toBe(0);
  for (const bad of [null, undefined, -5, Number.NaN, Infinity, 'soon', {}]) expect(durationSeconds(bad)).toBeNull();
  const video = { id: '11111111-1111-4111-8111-111111111111', type: 'VIDEO', localDateTime: '2025-12-13T10:00:00.000Z', duration: 5400 };
  expect(storedItem(video)?.durationSec).toBe(5);
});
