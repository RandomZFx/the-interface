/**
 * Tap-to-talk with Gonzi on the kitchen wall: the sheet's state as a pure
 * function of (state, event). The Pi records (examples/pi-gonzi), this server
 * hands the WAV to Gonzi, and the sheet speaks the reply. Nothing here talks
 * to the network; GonziTalk.tsx does that.
 */

export type GonziPhase = 'closed' | 'blocked' | 'listening' | 'thinking' | 'speaking' | 'confirm' | 'idle';

export type GonziConfirm = { id: string; summary: string };

export type GonziTalkState = {
  open: boolean;
  phase: GonziPhase;
  heard: string;
  reply: string;
  confirm: GonziConfirm | null;
  conversationId: string | null;
  error: string | null;
};

export type GonziEvent =
  | { kind: 'open' }
  | { kind: 'blocked'; error: string }
  | { kind: 'empty' }
  | { kind: 'heard' }
  /** One sentence of an answer that is still being written. */
  | { kind: 'said'; heard: string; text: string }
  | {
      kind: 'answer';
      heard: string;
      reply: string;
      conversationId: string | null;
      confirm: GonziConfirm | null;
      error: string | null;
    }
  | { kind: 'failed'; error: string }
  | { kind: 'spoke' }
  /** He has finished answering and listens for what comes next, the last exchange still up. */
  | { kind: 'followup' }
  | { kind: 'decide' }
  | { kind: 'rest' }
  | { kind: 'again' }
  | { kind: 'close' };

export const CLOSED: GonziTalkState = {
  open: false,
  phase: 'closed',
  heard: '',
  reply: '',
  confirm: null,
  conversationId: null,
  error: null,
};

export const NOT_CONNECTED = 'Gonzi is not connected to the wall yet.';
export const NO_EARS = "Gonzi's ears are not on this screen. Talk at the kitchen wall.";
export const MIC_BUSY = 'Gonzi is already listening. Try again in a moment.';
export const HEARD_NOTHING = "I didn't catch that. Tap Talk again when you're ready.";

/** A tap or a network answer: the next sheet, or the same sheet when the event does not apply. */
export function gonziReduce(state: GonziTalkState, event: GonziEvent): GonziTalkState {
  switch (event.kind) {
    case 'open':
      return { ...CLOSED, open: true, phase: 'listening' };
    case 'blocked':
      if (!state.open) return state;
      return { ...state, phase: 'blocked', error: event.error };
    case 'empty':
      if (state.phase !== 'listening') return state;
      return { ...state, phase: 'idle', error: HEARD_NOTHING };
    case 'heard':
      if (state.phase !== 'listening') return state;
      return { ...state, phase: 'thinking', error: null };
    case 'said':
      if (state.phase === 'thinking') return { ...state, phase: 'speaking', heard: event.heard, reply: event.text, error: null };
      if (state.phase === 'speaking') return { ...state, reply: `${state.reply} ${event.text}` };
      return state;
    case 'answer': {
      if (state.phase !== 'thinking' && state.phase !== 'speaking') return state;
      const conversationId = event.conversationId ?? state.conversationId;
      if (event.error) {
        return { ...state, phase: 'idle', heard: event.heard, reply: event.reply, conversationId, confirm: null, error: event.error };
      }
      return {
        ...state,
        phase: event.reply ? 'speaking' : event.confirm ? 'confirm' : 'idle',
        heard: event.heard,
        reply: event.reply,
        conversationId,
        confirm: event.confirm,
        error: null,
      };
    }
    case 'failed':
      if (!state.open) return state;
      return { ...state, phase: 'idle', error: event.error };
    case 'spoke':
      if (state.phase !== 'speaking') return state;
      return { ...state, phase: state.confirm ? 'confirm' : 'idle' };
    case 'followup':
      if (state.phase !== 'speaking') return state;
      return { ...state, phase: 'listening', confirm: null, error: null };
    case 'decide':
      if (state.phase !== 'confirm' || !state.confirm) return state;
      return { ...state, phase: 'thinking', confirm: null, error: null };
    case 'rest':
      if (!state.open) return state;
      return { ...state, phase: 'idle', confirm: null, error: null };
    case 'again':
      if (!state.open || (state.phase !== 'idle' && state.phase !== 'blocked')) return state;
      return { ...state, phase: 'listening', heard: '', reply: '', confirm: null, error: null };
    case 'close':
      return CLOSED;
  }
}

/** Whether the sheet is in the middle of a recording or an answer: do not idle-close it. */
/** A sentence with his name in it: he stops listening for it while he says that one, or he would call himself. */
export const saysHisName = (text: string): boolean => /gon[szc]/i.test(text);

/** How many times in a row he listens again before waiting for a tap or his name. */
export const MAX_FOLLOW_UPS = 6;
/** The speaker is a moment behind the page: listening sooner would hear the end of his own sentence. */
export const FOLLOW_UP_WAIT_MS = 600;
/** How long his goodbye stays up once said. */
export const GOODBYE_LINGER_MS = 1500;

export function gonziBusy(state: GonziTalkState): boolean {
  return state.phase === 'listening' || state.phase === 'thinking' || state.phase === 'speaking';
}

/** The line under the title: what is happening, in words. */
export function gonziHow(state: GonziTalkState): string {
  switch (state.phase) {
    case 'listening':
      return "I'm listening. Talk when you're ready.";
    case 'thinking':
      return 'Gonzi is thinking…';
    case 'speaking':
      return 'Gonzi is talking.';
    case 'confirm':
      return state.confirm?.summary ?? 'Shall I?';
    case 'blocked':
      return "Can't listen from here.";
    case 'idle':
      return state.error ?? (state.reply ? 'Tap Talk again, or Close.' : HEARD_NOTHING);
    default:
      return '';
  }
}
