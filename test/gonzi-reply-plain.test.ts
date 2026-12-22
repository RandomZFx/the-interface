import { expect, test } from 'bun:test';
import { plainReply } from '../client/src/wall/gonzi/GonziSheet.tsx';

test('the speech bubble shows plain words, lists and sums kept', () => {
  expect(plainReply('## Today\nYou have **two** things:\n* *milk*\n* `eggs`')).toBe('Today\nYou have two things:\n• milk\n• eggs');
  expect(plainReply('3 * 4 * 2 is 24, and 2*3 is 6.')).toBe('3 * 4 * 2 is 24, and 2*3 is 6.');
  expect(plainReply('Still arriving: **Tras')).toBe('Still arriving: Tras');
});
