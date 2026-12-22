/**
 * Tap-to-talk with Gonzi: the header button, and the sheet it opens over the
 * board. A sheet that is open holds the wall (`useWallHold`). The Pi records;
 * this page never sees a microphone.
 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { WALL_PREVIEW } from '../preview.ts';
import { useWallHold } from '../hold.ts';
import { WALL_IDLE_MS } from '../views/auto-view.ts';
import { earsCancel, earsLevel, earsListen, earsStatus, earsStop } from '../settings/ears.ts';
import { failedWords, gonziDecide, gonziReady, gonziSpeak, gonziTurn, wakePause } from './calls.ts';
import { CLOSED, MIC_BUSY, NO_EARS, NOT_CONNECTED, gonziBusy, gonziReduce, type GonziTalkState } from './flow.ts';
import { GonziButtonView, GonziSheetView } from './GonziSheet.tsx';
import { duck, ducks } from './duck.ts';
import { useHeyGonzi } from './wake.ts';
import { helperDo } from '../settings/helper.ts';
import { mediaNow, youtubeDo } from '../media/media.ts';
import { sentenceVoice, type SentenceVoice } from './voice.ts';

export function GonziTalk() {
  const [state, setState] = useState<GonziTalkState>(CLOSED);
  const [stage, setStage] = useState<HTMLElement | null>(null);
  const [level, setLevel] = useState(0);
  const [touches, setTouches] = useState(0);
  const gen = useRef(0);
  const conversation = useRef<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const voiceRef = useRef<SentenceVoice | null>(null);
  conversation.current = state.conversationId;

  useWallHold(state.open, 'gonzi-talk', touches);

  // The music stays down from the tap until Gonzi is done, not sentence by sentence.
  const quiet = !WALL_PREVIEW && ducks(state.phase);
  useEffect(() => (quiet ? duck() : undefined), [quiet]);

  useEffect(() => {
    if (!state.open || gonziBusy(state) || state.phase === 'confirm') return undefined;
    const id = window.setTimeout(() => {
      gen.current += 1;
      void earsCancel();
      stopAudio();
      setState(CLOSED);
      setLevel(0);
    }, WALL_IDLE_MS);
    return () => window.clearTimeout(id);
  }, [state.open, state.phase, touches]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (state.phase !== 'listening') {
      setLevel(0);
      return undefined;
    }
    const id = window.setInterval(async () => {
      const now = await earsLevel();
      if (now && now.state === 'listening') setLevel(now.level);
    }, 150);
    return () => window.clearInterval(id);
  }, [state.phase]);

  const stopAudio = () => {
    voiceRef.current?.stop();
    voiceRef.current = null;
    const audio = audioRef.current;
    audioRef.current = null;
    if (!audio) return;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
  };

  const close = () => {
    gen.current += 1;
    void earsCancel();
    stopAudio();
    setState(CLOSED);
    setLevel(0);
  };

  /** Plays one sentence; settles when it ends, fails or is silenced. */
  const play = async (wav: Blob): Promise<void> => {
    const url = URL.createObjectURL(wav);
    const audio = new Audio(url);
    audioRef.current = audio;
    audio.addEventListener('loadedmetadata', () => {
      const ms = Number.isFinite(audio.duration) ? audio.duration * 1000 + 400 : 8000;
      void wakePause(ms);
    });
    try {
      await new Promise<void>((resolve, reject) => {
        for (const end of ['ended', 'error', 'pause']) audio.addEventListener(end, () => resolve(), { once: true });
        audio.play().catch(reject);
      });
    } finally {
      URL.revokeObjectURL(url);
      if (audioRef.current === audio) audioRef.current = null;
    }
  };

  const newVoice = (language: string): SentenceVoice => {
    const voice = sentenceVoice(async (text) => (WALL_PREVIEW ? null : gonziSpeak(text, language)), play);
    voiceRef.current = voice;
    return voice;
  };

  /** Once the last sentence has been spoken, the sheet moves on. */
  const afterSpeaking = async (voice: SentenceVoice, current: number) => {
    await voice.done();
    if (current === gen.current) setState((s) => gonziReduce(s, { kind: 'spoke' }));
  };

  const runTurn = async (current: number) => {
    const ready = await gonziReady();
    if (current !== gen.current) return;
    if (!ready) {
      setState((s) => gonziReduce(s, { kind: 'blocked', error: NOT_CONNECTED }));
      return;
    }
    const ears = await earsStatus();
    if (current !== gen.current) return;
    if (!ears) {
      setState((s) => gonziReduce(s, { kind: 'blocked', error: NO_EARS }));
      return;
    }
    if (ears.state !== 'idle') {
      setState((s) => gonziReduce(s, { kind: 'blocked', error: MIC_BUSY }));
      return;
    }
    const recorded = await earsListen();
    if (current !== gen.current) return;
    if (recorded.kind === 'missing') {
      setState((s) => gonziReduce(s, { kind: 'blocked', error: NO_EARS }));
      return;
    }
    if (recorded.kind === 'error') {
      setState((s) => gonziReduce(s, { kind: 'failed', error: recorded.error }));
      return;
    }
    if (recorded.kind === 'empty') {
      setState((s) => gonziReduce(s, { kind: 'empty' }));
      return;
    }
    setState((s) => gonziReduce(s, { kind: 'heard' }));
    let voice: SentenceVoice | null = null;
    try {
      const turn = await gonziTurn(recorded.data, conversation.current, (text, heard, language) => {
        if (current !== gen.current) return;
        voice ??= newVoice(language);
        voice.say(text);
        setState((s) => gonziReduce(s, { kind: 'said', heard, text }));
      });
      if (current !== gen.current) return;
      if (turn.error) stopAudio();
      setState((s) => gonziReduce(s, {
        kind: 'answer',
        heard: turn.heard,
        reply: turn.reply,
        conversationId: turn.conversationId,
        confirm: turn.confirm,
        error: turn.error,
      }));
      if (turn.error || !turn.reply) return;
      const spoken: SentenceVoice = voice ?? newVoice(turn.language);
      // Nothing came sentence by sentence: say the whole reply.
      if (!spoken.count()) spoken.say(turn.reply);
      await afterSpeaking(spoken, current);
    } catch (error) {
      if (current !== gen.current) return;
      stopAudio();
      setState((s) => gonziReduce(s, { kind: 'failed', error: failedWords(error) }));
    }
  };

  const open = (found: HTMLElement | null) => {
    if (state.open) return;
    const current = ++gen.current;
    setStage(found);
    setTouches((count) => count + 1);
    setState((s) => gonziReduce(s, { kind: 'open' }));
    void runTurn(current);
  };

  const again = () => {
    const current = ++gen.current;
    setTouches((count) => count + 1);
    setState((s) => gonziReduce(s, { kind: 'again' }));
    void runTurn(current);
  };

  const decide = (decision: 'confirm' | 'decline') => {
    const id = state.confirm?.id;
    if (!id) return;
    const current = gen.current;
    setTouches((count) => count + 1);
    setState((s) => gonziReduce(s, { kind: 'decide' }));
    void (async () => {
      try {
        const out = await gonziDecide(id, decision);
        if (current !== gen.current) return;
        const result = typeof out.result === 'string' ? out.result.trim() : '';
        if (result) {
          setState((s) => gonziReduce(s, {
            kind: 'answer',
            heard: s.heard,
            reply: result,
            conversationId: s.conversationId,
            confirm: null,
            error: null,
          }));
          const voice = newVoice('en');
          voice.say(result);
          await afterSpeaking(voice, current);
        } else {
          setState((s) => gonziReduce(s, { kind: 'rest' }));
        }
      } catch (error) {
        if (current !== gen.current) return;
        setState((s) => gonziReduce(s, { kind: 'failed', error: failedWords(error) }));
      }
    })();
  };

  // "Hey Gonzi" does what the button does, and first makes sure the sheet can be seen.
  useHeyGonzi(() => {
    if (state.open && state.phase !== 'idle' && state.phase !== 'blocked') return;
    void helperDo('/display/wake');
    if (mediaNow()?.youtube.shown) void youtubeDo('hide');
    if (state.open) again();
    else open(document.querySelector<HTMLElement>('[data-wall="stage"]'));
  }, !WALL_PREVIEW);

  return (
    <>
      <GonziButtonView live={state.open} onOpen={open} />
      {state.open && stage
        ? createPortal(
          <GonziSheetView
            state={state}
            level={level}
            onClose={close}
            onStop={() => { setTouches((count) => count + 1); void earsStop(); }}
            onAgain={again}
            onYes={() => decide('confirm')}
            onNo={() => decide('decline')}
            onTouch={() => setTouches((count) => count + 1)}
          />,
          stage,
        )
        : null}
    </>
  );
}
