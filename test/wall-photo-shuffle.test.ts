import { describe, expect, test } from 'bun:test';
import { photoCard, takenWords } from '../client/src/wall/home/photo.ts';
import type { PensievePanelBlock } from '../client/src/api.ts';

describe('the photo card on a day with no memories (2026-12)', () => {
  test('a shuffle photo is named by its own date and said to be from the library; a memory keeps "On this day"', () => {
    expect(takenWords('2025-05-14')).toBe('May 14, 2025');
    expect(takenWords('2026-12-01')).toBe('December 1, 2026');
    const slide = { year: 2025, ago: 'last year', people: [], place: null, src: '/api/panel/m/pensieve/asset/x/preview' };
    const block = (slides: unknown[]) => ({ status: 'ok', asOf: null, slides, people: [] }) as unknown as PensievePanelBlock;
    expect(photoCard(block([{ ...slide, taken: '2025-05-14' }]), 0)).toEqual({ kind: 'photo', src: slide.src, caption: 'May 14, 2025', ago: 'from your library' });
    expect(photoCard(block([slide]), 0)).toEqual({ kind: 'photo', src: slide.src, caption: 'On this day, 2025', ago: 'last year' });
  });
});
