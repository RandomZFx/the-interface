import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb, type DB } from '../server/db.ts';
import { rid } from '../server/lib/ids.ts';
import { allMigrations } from '../server/modules/index.ts';
import { controlWatch, problemWords, watchState } from '../server/modules/watch/index.ts';
import { refusedWords } from '../client/src/wall/watch/WallWatch.tsx';
import { youtubeId } from '../server/modules/watch/youtube.ts';

const tmp = mkdtempSync(join(tmpdir(), 'burrow-watch-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

function fresh(): DB {
  return openDb(join(tmp, `${rid('watch')}.sqlite`), allMigrations());
}
function queue(db: DB, id: string, videoId: string, title: string, at: string) {
  db.query(`INSERT INTO watch_items (id, video_id, title, channel, added_by, added_at, state) VALUES (?, ?, ?, NULL, NULL, ?, 'queued')`).run(id, videoId, title, at);
}

describe('Watch', () => {
  test('links from a phone: watch, short, shorts and shared text all give the video id; other sites give none', () => {
    for (const link of ['https://www.youtube.com/watch?v=VpXRPrwezQ8', 'https://youtu.be/VpXRPrwezQ8?si=x', 'youtube.com/shorts/VpXRPrwezQ8', 'Look at this https://m.youtube.com/watch?v=VpXRPrwezQ8&t=3 !', 'VpXRPrwezQ8']) {
      expect(youtubeId(link), link).toBe('VpXRPrwezQ8');
    }
    for (const link of ['https://vimeo.com/123', 'https://evil.example/watch?v=VpXRPrwezQ8', 'not a link', '']) expect(youtubeId(link), link).toBeNull();
  });

  test('a video YouTube refuses is marked with why, in words, and the next one plays', () => {
    const db = fresh();
    queue(db, 'wat_a', 'VpXRPrwezQ8', 'Blocked song', '2026-12-01T00:00:01Z');
    queue(db, 'wat_b', 'sM-OCrhzHxs', 'Fine video', '2026-12-01T00:00:02Z');
    controlWatch(db, 'play', 'wat_a');
    expect(watchState(db).player.current?.id).toBe('wat_a');
    controlWatch(db, 'failed', null, 150);
    const state = watchState(db);
    expect(state.player.status).toBe('playing');
    expect(state.player.current?.id).toBe('wat_b');
    expect(state.recent[0]).toMatchObject({ id: 'wat_a', problem: problemWords(150) });
    expect(state.recent[0]!.problem).toContain('outside youtube.com');
    // A video that ends on its own carries no problem.
    controlWatch(db, 'ended');
    expect(watchState(db).player.status).toBe('idle');
    expect(watchState(db).recent.find((item) => item.id === 'wat_b')?.problem).toBeNull();
    db.close();
  });

  test('the wall and the house say the same thing for the uploader\'s block', () => {
    for (const code of [101, 150]) {
      expect(refusedWords(code)).toContain('outside youtube.com');
      expect(problemWords(code)).toContain('outside youtube.com');
    }
    expect(problemWords(100)).toContain('removed or made private');
    expect(refusedWords(100)).toContain('removed or made private');
  });
});
