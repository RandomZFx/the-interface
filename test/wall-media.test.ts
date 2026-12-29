import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import type { WatchState } from '../client/src/api.ts';
import { clock, type Media, type YoutubeState } from '../client/src/wall/media/media.ts';
import { nowPlaying } from '../client/src/wall/media/now.ts';
import { follow, FOLLOW_START, type Follow, type FollowStep } from '../client/src/wall/watch/follow.ts';

const item = (video_id: string) => ({ id: `wat_${video_id}`, video_id, title: video_id, channel: null, added_by: 'Sam', added_at: '', problem: null });
const house = (seq: number, status: 'idle' | 'playing' | 'paused', video?: string): WatchState => ({ player: { seq, status, current: video ? item(video) : null }, queue: [], recent: [] });
const win = (id?: string, more: object = {}): YoutubeState => ({ open: Boolean(id), opening: false, shown: true, now: id ? { id, title: id, channel: 'C', playing: true, ended: false, ad: false, position: 5, duration: 60, ...more } : null });

describe('the YouTube window and the phones stay in step', () => {
  test('a phone plays, pauses and stops; the end of a video moves the house on', () => {
    let state: Follow = FOLLOW_START;
    const at = (now: number, h: WatchState, w: YoutubeState): FollowStep | null => { const out = follow(state, h, w, now); state = out.next; return out.step; };
    expect(at(0, house(4, 'playing', 'old'), win())).toBeNull(); // a reload never jumps into an old video
    expect(at(1000, house(5, 'playing', 'one'), win())).toEqual({ to: 'window', act: 'open', video: 'one' });
    expect(at(9000, house(5, 'playing', 'one'), win())).toBeNull(); // still opening
    expect(at(12_000, house(5, 'playing', 'one'), win('one'))).toBeNull();
    expect(at(20_000, house(6, 'paused', 'one'), win('one'))).toEqual({ to: 'window', act: 'pause' });
    expect(at(21_000, house(6, 'paused', 'one'), win('one'))).toBeNull(); // not obeyed yet: not a person pressing play
    expect(at(30_000, house(6, 'paused', 'one'), win('one'))).toEqual({ to: 'house', act: 'resume' });
    expect(at(40_000, house(7, 'playing', 'one'), win('one'))).toEqual({ to: 'window', act: 'play' });
    expect(at(60_000, house(7, 'playing', 'one'), win('one', { playing: false, ended: true }))).toEqual({ to: 'house', act: 'ended' });
    expect(at(61_000, house(8, 'playing', 'two'), win('one', { playing: false, ended: true }))).toEqual({ to: 'window', act: 'open', video: 'two' });
    expect(at(70_000, house(8, 'playing', 'two'), win('two'))).toBeNull();
    expect(at(80_000, house(9, 'idle'), win('two'))).toEqual({ to: 'window', act: 'close' });
  });
  test('a slow start is waited for, not taken for a closed window', () => {
    const slow = { ...win(), open: true, opening: true };
    const waiting = follow({ seq: 2, opened: 'sent', quietUntil: 30_000 }, house(2, 'playing', 'sent'), slow, 45_000);
    expect(waiting.step).toBeNull();
    const up = follow(waiting.next, house(2, 'playing', 'sent'), win('sent'), 47_000);
    expect(up.step).toBeNull();
    expect(follow(up.next, house(2, 'playing', 'sent'), win(), 60_000).step).toEqual({ to: 'house', act: 'stop' });
  });
  test('someone goes on to another video, or closes the window: the phone is told it stopped, once', () => {
    for (const w of [win('mine'), win()]) {
      const out = follow({ seq: 3, opened: 'sent', quietUntil: 0 }, house(3, 'playing', 'sent'), w, 50_000);
      expect(out.step).toEqual({ to: 'house', act: 'stop' });
      expect(follow(out.next, house(4, 'idle'), w, 53_000).step).toBeNull(); // and their own video plays on
    }
  });
});

test('Now playing: what plays comes before what is paused', () => {
  const song = { title: 'Song', artist: 'Band', cover: null, position: 1000, duration: 9000, from: null };
  const media = (spotify: 'playing' | 'paused', video: object): Media => ({ youtube: win('v', video), spotify: { ready: true, status: spotify, now: song, volume: 70, shuffle: false, repeat: 'off', queue: [], again: [] } });
  expect(nowPlaying(media('playing', { playing: false }), null, null)).toMatchObject({ source: 'spotify', position: 1, duration: 9 });
  expect(nowPlaying(media('paused', {}), null, null)?.source).toBe('youtube');
  expect(nowPlaying(media('paused', { playing: false, ended: true }), null, null)).toMatchObject({ source: 'spotify', playing: false });
  expect(nowPlaying(null, null, house(1, 'playing', 'x'))?.source).toBe('sent');
  expect(nowPlaying(null, null, null)).toBeNull();
  expect([clock(61), clock(3727)]).toEqual(['1:01', '1:02:07']);
});

test('the Pi: Spotify’s messages become one state, and the YouTube window is told, obeyed and closed', () => {
  const run = Bun.spawnSync(['python3', '-B', '-c', `
import json, sys, time
sys.path.insert(0, ${JSON.stringify(join(import.meta.dir, '../examples/pi-helper'))})
import media as m
m.AGAIN_PATH = '/dev/null/none'
calls = []
m.run = lambda a, timeout=0: (calls.append(a), (True, 'active'))[1]
def ent(uri, kind, name, **d): return {'uri': uri, 'entity_type': kind, 'decorations': {'identity': {'name': name}, **d}}
pic = {'cover': [{'url': 'https://i.scdn.co/image/abc', 'size': 'large'}]}
track = ent('spotify:track:1', 'track', 'Song', visual_identity=pic, creators=[{'entity': ent('', 'artist', 'A')}, {'entity': ent('', 'artist', 'B')}], playback={'duration_ms': 200000})
out = {}
m.spotify_event({'type': 'playback_state', 'status': 'playing', 'item': track, 'context': ent('spotify:playlist:9', 'playlist', 'Mix'), 'volume': 65, 'is_active': True,
  'position': {'position_ms': 1000, 'timestamp_ms': time.time() * 1000 - 4000, 'speed': 1.0}, 'options': {'shuffle': True, 'repeat': 'context'}})
m.spotify_event({'type': 'queue_changed', 'next': [{'item': ent('spotify:track:2', 'track', 'Next')}]})
m.spotify_event({'type': 'volume_changed', 'volume': 40})
s = out['playing'] = m.spotify()
out['moved'] = 4900 < s['now']['position'] < 6500
m.spotify_event({'type': 'playback_changed', 'status': 'paused'}); out['paused'] = m.spotify()['status']
m.spotify_event({'type': 'device_changed', 'is_active': False}); out['left'] = m.spotify()['now']
out['bad'] = [m.spotify_do({'do': 'again', 'uri': '--help'})[0], m.youtube_open({'video': '../../etc'})[0], m.keep_cover('http://10.0.0.1/x')]
m.ctl = lambda *a, **k: (calls.append(['ctl', *a]), (True, ''))[1]
m.youtube_open({'video': 'aqz-KE-bpKQ'}); out['opened'] = calls[-1][-1]; out['opening'] = m.youtube()['opening']
m.spotify_event({'type': 'playback_changed', 'status': 'playing'})
vid = {'now': {'id': 'aqz-KE-bpKQ', 'playing': True}, 'idle': 0, 'shown': True}
out['first'] = m.youtube_report(vid); time.sleep(.2); out['one_sound'] = calls[-1]
m.youtube_do({'do': 'hide'}); out['told'] = m.youtube_report(vid); out['once'] = m.youtube_report(vid)
now = time.time(); n = len(calls); m.youtube_pass(now + 1); out['kept'] = len(calls) == n
hidden = {'now': None, 'idle': 999, 'shown': False}
m.youtube_report(hidden); m.memory_free = lambda: 2000; n = len(calls); m.youtube_pass(time.time() + 1); out['ready'] = len(calls) == n
m.memory_free = lambda: 100; m.youtube_pass(time.time() + 1); out['short'] = m.youtube()['open']; m.memory_free = lambda: None
m.youtube_open({}); m.youtube_report(hidden); m._youtube['active_at'] = now - 901; m.youtube_pass(now + 1); out['closed'] = [calls[-1][:3], m.youtube()['open']]
print(json.dumps(out))
`]);
  expect(run.stderr.toString()).toBe('');
  const out = JSON.parse(run.stdout.toString().trim().split('\n').pop()!); // the helper's own log lines come first
  expect(out.playing).toMatchObject({ status: 'playing', volume: 40, shuffle: true, repeat: 'context', now: { title: 'Song', artist: 'A, B', duration: 200000, from: { kind: 'playlist', name: 'Mix' } }, queue: [{ title: 'Next' }], again: [{ uri: 'spotify:playlist:9', name: 'Mix' }] });
  expect(out.playing.now.cover).toMatch(/^[0-9a-f]{20}$/);
  expect(out.playing.again[0].cover).toBe(out.playing.now.cover);
  expect(out).toMatchObject({
    moved: true, paused: 'paused', left: null, bad: [false, false, null],
    opened: '--app=https://www.youtube.com/watch?v=aqz-KE-bpKQ', opening: true,
    first: { command: null }, one_sound: ['ctl', 'pause'], told: { command: 'hide' }, once: { command: null },
    kept: true, ready: true, short: false, closed: [['systemctl', '--user', 'stop'], false],
  });
});
