/**
 * Talking with Gonzi: the sheet that the header button (door.tsx) or "Hey
 * Gonzi" (wake.ts) opens over whatever the wall is showing. A sheet that is open holds the wall (`useWallHold`). The Pi records;
 * this page never sees a microphone.
 */
import { useEffect, useRef, useState } from 'react';
import { WALL_PREVIEW } from '../preview.ts';
import { useWallHold } from '../hold.ts';
import { WALL_IDLE_MS } from '../views/auto-view.ts';
import { earsCancel, earsLevel, earsListen, earsStatus, earsStop } from '../settings/ears.ts';
import { failedWords, gonziDecide, gonziReady, gonziSpeak, gonziTurn, wakePause, type Spoken } from './calls.ts';
import { CLOSED, FOLLOW_UP_WAIT_MS, GOODBYE_LINGER_MS, MAX_FOLLOW_UPS, MIC_BUSY, NO_EARS, NOT_CONNECTED, gonziBusy, gonziReduce, saysHisName, type GonziTalkState } from './flow.ts';
import { GonziSheetView } from './GonziSheet.tsx';
import { onGonziAsked, setGonziLive } from './door.tsx';
import { duck, ducks } from './duck.ts';
import { useHeyGonzi } from './wake.ts';
import { helperDo } from '../settings/helper.ts';
import { mediaNow, youtubeDo } from '../media/media.ts';
import { GonziReminder } from './GonziReminder.tsx';
import { sentenceVoice, type SentenceVoice } from './voice.ts';

export function GonziTalk() {
  const [state, setState] = useState<GonziTalkState>(CLOSED);
  const [level, setLevel] = useState(0);
  const [touches, setTouches] = useState(0);
  const gen = useRef(0);
  const conversation = useRef<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const voiceRef = useRef<SentenceVoice<Spoken & { named: boolean }> | null>(null);
  const followUps = useRef(0);
  const turnRef = useRef<AbortController | null>(null);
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
    // Cut off mid-sentence, his name must work again now, not when the sentence would have ended.
    void wakePause(0);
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
  const play = async ({ wav, pitch, named }: Spoken & { named: boolean }): Promise<void> => {
    const url = URL.createObjectURL(wav);
    const audio = new Audio(url);
    audioRef.current = audio;
    // His character: higher and faster, the pitch not held, as the Gonzi app plays him.
    audio.preservesPitch = false;
    audio.defaultPlaybackRate = pitch;
    audio.playbackRate = pitch;
    // His name keeps being listened for while he talks, so you can cut in; except while he says it himself.
    audio.addEventListener('loadedmetadata', () => {
      if (!named) return;
      const ms = Number.isFinite(audio.duration) ? (audio.duration / pitch) * 1000 + 400 : 8000;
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

  const newVoice = (language: string): SentenceVoice<Spoken & { named: boolean }> => {
    const voice = sentenceVoice(async (text) => {
      const spoken = WALL_PREVIEW ? null : await gonziSpeak(text, language);
      return spoken && { ...spoken, named: saysHisName(text) };
    }, play);
    voiceRef.current = voice;
    return voice;
  };

  /**
   * Once the last sentence has been spoken he listens again, so a conversation
   * needs no taps. A "shall I?" still waits for Yes or No, and after a goodbye
   * he closes.
   */
  const afterSpeaking = async (voice: SentenceVoice<Spoken & { named: boolean }>, current: number, asking: boolean, ending = false) => {
    await voice.done();
    if (current !== gen.current) return;
    if (ending) {
      // A moment to read his goodbye, even when nothing was spoken aloud.
      await new Promise((done) => window.setTimeout(done, GOODBYE_LINGER_MS));
      if (current === gen.current) close();
      return;
    }
    if (asking || WALL_PREVIEW || followUps.current >= MAX_FOLLOW_UPS) {
      setState((s) => gonziReduce(s, { kind: 'spoke' }));
      return;
    }
    await new Promise((done) => window.setTimeout(done, FOLLOW_UP_WAIT_MS));
    if (current !== gen.current) return;
    followUps.current += 1;
    setTouches((count) => count + 1);
    setState((s) => gonziReduce(s, { kind: 'followup' }));
    void runTurn(current, true);
  };

  const runTurn = async (current: number, followUp = false, woken = false) => {
    // Called by name or following up, he records at once: you are already talking. Anything
    // wrong with Gonzi or the microphone still shows, from the recording or the answer.
    if (!followUp && !woken) {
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
      // Nothing more to say: a conversation ends by itself.
      if (followUp) return close();
      setState((s) => gonziReduce(s, { kind: 'empty' }));
      return;
    }
    setState((s) => gonziReduce(s, { kind: 'heard' }));
    let voice: SentenceVoice<Spoken & { named: boolean }> | null = null;
    const turnStop = new AbortController();
    turnRef.current = turnStop;
    try {
      const turn = await gonziTurn(recorded.data, conversation.current, (text, heard, language) => {
        if (current !== gen.current) return;
        voice ??= newVoice(language);
        voice.say(text);
        setState((s) => gonziReduce(s, { kind: 'said', heard, text }));
      }, turnStop.signal);
      if (current !== gen.current) return;
      // A noise that was not words ends a conversation too.
      if (followUp && !turn.heard && !turn.error) return close();
      if (turn.error) stopAudio();
      setState((s) => gonziReduce(s, {
        kind: 'answer',
        heard: turn.heard,
        reply: turn.reply,
        conversationId: turn.conversationId,
        confirm: turn.confirm,
        error: turn.error,
      }));
      if (turn.end && !turn.reply) return close();
      if (turn.error || !turn.reply) return;
      const spoken: SentenceVoice<Spoken & { named: boolean }> = voice ?? newVoice(turn.language);
      // Nothing came sentence by sentence: say the whole reply.
      if (!spoken.count()) spoken.say(turn.reply);
      await afterSpeaking(spoken, current, Boolean(turn.confirm), turn.end);
    } catch (error) {
      if (current !== gen.current) return;
      stopAudio();
      setState((s) => gonziReduce(s, { kind: 'failed', error: failedWords(error) }));
    }
  };

  const open = (woken = false) => {
    if (state.open) return;
    const current = ++gen.current;
    followUps.current = 0;
    setTouches((count) => count + 1);
    setState((s) => gonziReduce(s, { kind: 'open' }));
    void runTurn(current, false, woken);
  };

  const again = (woken = false) => {
    const current = ++gen.current;
    followUps.current = 0;
    setTouches((count) => count + 1);
    setState((s) => gonziReduce(s, { kind: 'again' }));
    void runTurn(current, false, woken);
  };

  /** His name while he is talking: he stops there and listens. */
  const interrupt = () => {
    const current = ++gen.current;
    turnRef.current?.abort();
    stopAudio();
    followUps.current = 0;
    setTouches((count) => count + 1);
    setState((s) => gonziReduce(s, { kind: 'followup' }));
    void runTurn(current, false, true);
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
          await afterSpeaking(voice, current, false);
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
    if (state.open && state.phase === 'speaking') return interrupt();
    if (state.open && state.phase !== 'idle' && state.phase !== 'blocked') return;
    void helperDo('/display/wake');
    if (mediaNow()?.youtube.shown) void youtubeDo('hide');
    if (state.open) again(true);
    else open(true);
  }, !WALL_PREVIEW);

  const opening = useRef(open);
  opening.current = open;
  useEffect(() => onGonziAsked(() => opening.current()), []);
  useEffect(() => { setGonziLive(state.open); }, [state.open]);

  // A due reminder waits its turn while he is in a conversation.
  if (!state.open) return <GonziReminder />;
  return (
    <GonziSheetView
      state={state}
      level={level}
      onClose={close}
      onStop={() => { setTouches((count) => count + 1); void earsStop(); }}
      onAgain={() => again()}
      onYes={() => decide('confirm')}
      onNo={() => decide('decline')}
      onTouch={() => setTouches((count) => count + 1)}
    />
  );
}
