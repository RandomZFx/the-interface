/**
 * Tap-to-talk with Gonzi on the kitchen wall: the sheet's state, its looks,
 * and the header button. Names here are made up.
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  CLOSED, HEARD_NOTHING, NO_EARS, NOT_CONNECTED, gonziBusy, gonziHow, gonziReduce, type GonziTalkState,
} from '../client/src/wall/gonzi/flow.ts';
import { readTurn } from '../client/src/wall/gonzi/calls.ts';
import { GonziReminderView, reminderLabel } from '../client/src/wall/gonzi/GonziReminder.tsx';
import { saysHisName } from '../client/src/wall/gonzi/flow.ts';
import { duck, ducks, DUCKED_VOLUME, musicVolume } from '../client/src/wall/gonzi/duck.ts';
import { nextAsk, wakeCall } from '../client/src/wall/gonzi/wake.ts';
import { sentenceVoice } from '../client/src/wall/gonzi/voice.ts';
import { GonziButtonView, GonziSheetView } from '../client/src/wall/gonzi/GonziSheet.tsx';
import { WallHeader } from '../client/src/wall/home/WallHeader.tsx';

const ROOT = join(import.meta.dir, '..');
const css = () => readFileSync(join(ROOT, 'client/src/wall/gonzi/wall-gonzi.css'), 'utf8');

function step(state: GonziTalkState, event: Parameters<typeof gonziReduce>[1]): GonziTalkState {
  return gonziReduce(state, event);
}

describe('Gonzi tap-to-talk · state', () => {
  test('a tap opens listening; nothing said goes idle with words; close returns to nothing', () => {
    const open = step(CLOSED, { kind: 'open' });
    expect(open).toMatchObject({ open: true, phase: 'listening' });
    expect(gonziBusy(open)).toBe(true);
    expect(gonziHow(open)).toContain("I'm listening");
    const empty = step(open, { kind: 'empty' });
    expect(empty.phase).toBe('idle');
    expect(empty.error).toBe(HEARD_NOTHING);
    expect(gonziBusy(empty)).toBe(false);
    expect(step(empty, { kind: 'close' })).toEqual(CLOSED);
  });

  test('a WAV goes thinking, then a reply is spoken, then idle; a shall-I waits after the voice', () => {
    let s = step(CLOSED, { kind: 'open' });
    s = step(s, { kind: 'heard' });
    expect(s.phase).toBe('thinking');
    s = step(s, { kind: 'answer', heard: 'add milk', reply: 'Milk is on the list.', conversationId: 'c_1', confirm: null, error: null });
    expect(s).toMatchObject({ phase: 'speaking', heard: 'add milk', reply: 'Milk is on the list.', conversationId: 'c_1' });
    s = step(s, { kind: 'spoke' });
    expect(s.phase).toBe('idle');

    s = step(CLOSED, { kind: 'open' });
    s = step(s, { kind: 'heard' });
    s = step(s, {
      kind: 'answer',
      heard: 'turn the lights off',
      reply: 'Shall I turn the kitchen lights off?',
      conversationId: 'c_2',
      confirm: { id: 'a_1', summary: 'Turn off the kitchen lights' },
      error: null,
    });
    expect(s.phase).toBe('speaking');
    expect(s.confirm?.id).toBe('a_1');
    s = step(s, { kind: 'spoke' });
    expect(s.phase).toBe('confirm');
    expect(gonziHow(s)).toBe('Turn off the kitchen lights');
    s = step(s, { kind: 'decide' });
    expect(s.phase).toBe('thinking');
    expect(s.confirm).toBeNull();
    s = step(s, { kind: 'rest' });
    expect(s.phase).toBe('idle');
  });

  test('not connected, no ears, and a failed turn are said in words; talk again listens', () => {
    let s = step(CLOSED, { kind: 'open' });
    s = step(s, { kind: 'blocked', error: NOT_CONNECTED });
    expect(s.phase).toBe('blocked');
    expect(gonziHow(s)).toBe("Can't listen from here.");
    expect(s.error).toBe(NOT_CONNECTED);
    s = step(s, { kind: 'again' });
    expect(s.phase).toBe('listening');
    s = step(s, { kind: 'blocked', error: NO_EARS });
    expect(s.error).toBe(NO_EARS);
    s = step(s, { kind: 'again' });
    s = step(s, { kind: 'heard' });
    s = step(s, { kind: 'failed', error: "Gonzi isn't answering right now." });
    expect(s.phase).toBe('idle');
    expect(s.error).toContain("isn't answering");
  });

  test('sentences show and are spoken while the answer is still being written', () => {
    let s = step(step(CLOSED, { kind: 'open' }), { kind: 'heard' });
    s = step(s, { kind: 'said', heard: 'what is for dinner', text: 'Tacos tonight.' });
    expect(s).toMatchObject({ phase: 'speaking', heard: 'what is for dinner', reply: 'Tacos tonight.' });
    s = step(s, { kind: 'said', heard: 'what is for dinner', text: 'Yum!' });
    expect(s.reply).toBe('Tacos tonight. Yum!');
    s = step(s, { kind: 'answer', heard: 'what is for dinner', reply: 'Tacos tonight. Yum!', conversationId: 'c_3', confirm: null, error: null });
    expect(s).toMatchObject({ phase: 'speaking', conversationId: 'c_3' });
    expect(step(s, { kind: 'spoke' }).phase).toBe('idle');
    expect(step(CLOSED, { kind: 'said', heard: 'x', text: 'y' })).toEqual(CLOSED);
  });

  test('sentences are spoken in order even when a later voice is ready first; stopping silences the rest', async () => {
    const played: string[] = [];
    let release = () => {};
    const slow = new Promise<void>((done) => { release = done; });
    const voice = sentenceVoice(
      async (text) => { if (text === 'one') await slow; return new Blob([text]); },
      async (wav) => { played.push(await wav.text()); },
    );
    voice.say('one');
    voice.say('two');
    release();
    await voice.done();
    expect(played).toEqual(['one', 'two']);
    voice.say('three');
    voice.stop();
    await voice.done();
    expect(played).toEqual(['one', 'two']);
  });

  test('the lines from the server are read even when split anywhere', async () => {
    const whole = [
      { type: 'heard', heard: 'hola', language: 'es' },
      { type: 'say', text: '¿Qué tal?' },
      { type: 'done', heard: 'hola', language: 'es', reply: '¿Qué tal?' },
    ].map((l) => `${JSON.stringify(l)}\n`).join('');
    const bytes = new TextEncoder().encode(whole);
    const body = new ReadableStream({
      start(c) {
        for (let i = 0; i < bytes.length; i += 7) c.enqueue(bytes.slice(i, i + 7));
        c.close();
      },
    });
    const said: string[] = [];
    const reply = await readTurn(new Response(body, { headers: { 'content-type': 'application/x-ndjson' } }), (text, heard, language) => said.push(`${language}:${heard}:${text}`));
    expect(said).toEqual(['es:hola:¿Qué tal?']);
    expect(reply.reply).toBe('¿Qué tal?');
    await expect(readTurn(new Response('', { headers: { 'content-type': 'application/x-ndjson' } }), () => {})).rejects.toThrow("didn't finish");
  });

  test('the music is down while Gonzi has the floor, and back after', () => {
    expect((['listening', 'thinking', 'speaking', 'confirm'] as const).every(ducks)).toBe(true);
    expect((['closed', 'idle', 'blocked'] as const).some(ducks)).toBe(false);
    const real = globalThis.fetch;
    const asked: string[] = [];
    globalThis.fetch = (async (url: string, init?: RequestInit) => { asked.push(`${url} ${init?.body}`); return new Response('{}'); }) as typeof fetch;
    try {
      expect(musicVolume()).toBe(1);
      const back = duck();
      expect(musicVolume()).toBe(DUCKED_VOLUME);
      back();
      expect(musicVolume()).toBe(1);
    } finally {
      globalThis.fetch = real;
    }
    expect(asked).toEqual(['http://127.0.0.1:7783/duck {"on":true}', 'http://127.0.0.1:7783/duck {"on":false}']);
  });

  test('"Hey Gonzi" is acted on only when it was just said', () => {
    expect(wakeCall({ heard: true, at: 100 }, 101_000)).toBe('act');
    expect(wakeCall({ heard: true, at: 100 }, 200_000)).toBe('stale');
    expect(wakeCall({ heard: false, at: null }, 101_000)).toBeNull();
    expect(wakeCall(null, 101_000)).toBeNull();
  });

  test('after answering he listens again, the last exchange still showing', () => {
    let s = step(step(CLOSED, { kind: 'open' }), { kind: 'heard' });
    s = step(s, { kind: 'answer', heard: 'what is for dinner', reply: 'Tacos.', conversationId: 'c_4', confirm: null, error: null });
    s = step(s, { kind: 'followup' });
    expect(s).toMatchObject({ phase: 'listening', heard: 'what is for dinner', reply: 'Tacos.', conversationId: 'c_4' });
    s = step(step(s, { kind: 'heard' }), { kind: 'said', heard: 'and tomorrow', text: 'Soup.' });
    expect(s.reply).toBe('Soup.');
    expect(step(CLOSED, { kind: 'followup' })).toEqual(CLOSED);
  });

  test('events that do not apply leave the sheet alone', () => {
    expect(step(CLOSED, { kind: 'heard' })).toEqual(CLOSED);
    expect(step(CLOSED, { kind: 'empty' })).toEqual(CLOSED);
    const open = step(CLOSED, { kind: 'open' });
    expect(step(open, { kind: 'spoke' }).phase).toBe('listening');
    expect(step(open, { kind: 'decide' }).phase).toBe('listening');
  });
});

describe('Gonzi tap-to-talk · looks', () => {
  test('the header with Settings draws the Talk to Gonzi button, 72 px', () => {
    const html = renderToStaticMarkup(createElement(WallHeader, {
      now: new Date('2026-12-09T18:00:00Z'),
      lost: null,
      onSettings: () => undefined,
    }));
    expect(html).toContain('data-gonzi="button"');
    expect(html).toContain('Talk to Gonzi');
    expect(html).toContain('data-wall-settings=""');
    expect(renderToStaticMarkup(createElement(GonziButtonView, { live: false, onOpen: () => undefined }))).toContain('aria-label="Talk to Gonzi"');
  });

  test('the sheet while listening has Send; idle has Talk again; confirm has Yes and No', () => {
    const listening: GonziTalkState = { ...CLOSED, open: true, phase: 'listening' };
    const listenHtml = renderToStaticMarkup(createElement(GonziSheetView, {
      state: listening, level: 0.4, onClose: () => undefined, onStop: () => undefined, onAgain: () => undefined, onYes: () => undefined, onNo: () => undefined, onTouch: () => undefined,
    }));
    expect(listenHtml).toContain('data-gonzi="stop"');
    expect(listenHtml).toContain('>Send</button>');
    expect(listenHtml).toContain('data-gonzi="meter"');
    expect(listenHtml).not.toContain('data-gonzi="again"');

    const idle: GonziTalkState = { ...CLOSED, open: true, phase: 'idle', heard: 'hello', reply: 'Hi there.' };
    const idleHtml = renderToStaticMarkup(createElement(GonziSheetView, {
      state: idle, level: 0, onClose: () => undefined, onStop: () => undefined, onAgain: () => undefined, onYes: () => undefined, onNo: () => undefined, onTouch: () => undefined,
    }));
    expect(idleHtml).toContain('data-gonzi="again"');
    expect(idleHtml).toContain('You said: hello');
    expect(idleHtml).toContain('Hi there.');

    const confirm: GonziTalkState = {
      ...CLOSED, open: true, phase: 'confirm', heard: 'lights off', reply: 'Shall I?', confirm: { id: 'a_1', summary: 'Turn off the lights' },
    };
    const confirmHtml = renderToStaticMarkup(createElement(GonziSheetView, {
      state: confirm, level: 0, onClose: () => undefined, onStop: () => undefined, onAgain: () => undefined, onYes: () => undefined, onNo: () => undefined, onTouch: () => undefined,
    }));
    expect(confirmHtml).toContain('data-gonzi="yes"');
    expect(confirmHtml).toContain('data-gonzi="no"');
    expect(confirmHtml).toContain('Turn off the lights');
  });

  test('the stylesheet uses tokens only, transitions no colour, and keeps 64 px taps and 20 px type', () => {
    const sheet = css().replace(/\/\*[\s\S]*?\*\//g, '');
    expect(sheet).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(sheet).not.toMatch(/transition\s*:[^;]*background/i);
    expect(sheet).not.toMatch(/transition\s*:[^;]*colou?r/i);
    expect(sheet).toContain('min-height: 72px');
    expect(sheet).toContain('width: 72px; height: 72px');
    const fonts = [...sheet.matchAll(/font-size:\s*(\d+)px/g)].map((m) => Number(m[1]));
    expect(fonts.length).toBeGreaterThan(0);
    expect(Math.min(...fonts)).toBeGreaterThanOrEqual(20);
  });
});

describe('Hey Gonzi · how often the wall asks', () => {
  test('a Pi that stops answering is asked again within seconds; a screen with no Pi rarely', () => {
    expect(nextAsk(0, true)).toBeLessThanOrEqual(400);
    expect(nextAsk(9, true)).toBeLessThanOrEqual(2000);
    expect(nextAsk(9, false)).toBe(60_000);
  });
});

describe('a due reminder on the wall', () => {
  const now = new Date(2026, 11, 22, 15, 0).getTime();
  test('says when it was due, and plainly when it is old', () => {
    expect(reminderLabel(now - 60_000, now)).toBe('Reminder · 2:59 PM');
    expect(reminderLabel(now - 3 * 3_600_000, now)).toBe('Reminder · from earlier today, 12:00 PM');
    expect(reminderLabel(now - 86_400_000, now)).toBe('Reminder · from Monday, Dec 21, 3:00 PM');
  });

  test('shows the text, how many wait, and a way to close it', () => {
    const html = renderToStaticMarkup(createElement(GonziReminderView, { due: { id: 'r', text: 'Water the plants.', dueAt: now }, more: 2, onDone: () => {} }));
    expect(html).toContain('Water the plants.');
    expect(html).toContain('2 more after this one');
    expect(html).toContain('Got it');
  });
});

describe('cutting in while he talks', () => {
  test('only his own name stops him listening for it', () => {
    expect(saysHisName("I'm Gonzi, your bear.")).toBe(true);
    expect(saysHisName('Claro, soy Gonzi.')).toBe(true);
    expect(saysHisName('The game is on Friday.')).toBe(false);
  });
});
