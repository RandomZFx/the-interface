/**
 * Tap Gonzi on the kitchen wall: the header's button, and the bear with his
 * speech bubble that it brings up in the corner, the board still showing.
 * Plain functions of their props, so every look can be checked directly.
 * Touch surfaces are HTML buttons; the mic mark is a picture inside them.
 */
import { Bear, type AvatarState } from './Bear.tsx';
import { gonziHow, type GonziTalkState } from './flow.ts';
import './wall-gonzi.css';

export function GonziButtonView({ live, onOpen }: { live: boolean; onOpen: () => void }) {
  return (
    <button
      type="button"
      className="wall-gz-button"
      data-gonzi="button"
      aria-label="Talk to Gonzi"
      aria-pressed={live}
      onClick={onOpen}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 3a3.2 3.2 0 0 0-3.2 3.2v6.1a3.2 3.2 0 1 0 6.4 0V6.2A3.2 3.2 0 0 0 12 3z" />
        <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M8 21h8" />
      </svg>
    </button>
  );
}

export type GonziSheetViewProps = {
  state: GonziTalkState;
  level: number;
  onClose: () => void;
  onStop: () => void;
  onAgain: () => void;
  onYes: () => void;
  onNo: () => void;
  onTouch: () => void;
};

/** His reply without the markdown marks: the bubble shows plain words. Stars between numbers are sums and stay. */
export function plainReply(reply: string): string {
  return reply
    .replace(/```\w*\n?/g, '')
    .replace(/`/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^\s*#{1,6}\s+/gm, '')
    .replace(/^(\s*)\*\s+/gm, '$1• ')
    .replace(/\*\*|__/g, '')
    .replace(/(?<![\w*])\*(?=\S)([^*\n]*?\S)\*(?![\w*])/g, '$1');
}

/** His face for what is going on. */
export function bearMood(state: GonziTalkState): AvatarState {
  if (state.phase === 'listening' || state.phase === 'thinking' || state.phase === 'speaking') return state.phase;
  if (state.phase === 'blocked' || state.error) return 'confused';
  return state.phase === 'idle' && state.reply ? 'happy' : 'idle';
}

export function GonziSheetView({ state, level, onClose, onStop, onAgain, onYes, onNo, onTouch }: GonziSheetViewProps) {
  const how = gonziHow(state);
  const listening = state.phase === 'listening';
  const confirm = state.phase === 'confirm' && state.confirm;
  const canAgain = state.phase === 'idle' || state.phase === 'blocked';
  const bar = Math.min(100, Math.round(Math.sqrt(Math.max(0, level)) * 100));
  return (
    <div className="wall-gz" data-gonzi="layer" data-phase={state.phase}>
      <section className="wall-gz-bubble" data-gonzi="sheet" role="dialog" aria-label="Talk to Gonzi" onPointerDown={onTouch}>
        <button type="button" className="wall-gz-close" data-gonzi="close" aria-label="Close Gonzi" onClick={onClose}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19" /></svg>
        </button>
        <em className="wall-gz-how" data-gonzi="how" aria-live="polite">{how}</em>
        {/* A long answer keeps its newest words in sight. */}
        <div className="wall-gz-body">
          {state.heard ? <p className="wall-gz-heard" data-gonzi="heard">You said: {state.heard}</p> : null}
          {state.reply ? <p className="wall-gz-reply" data-gonzi="reply">{plainReply(state.reply)}</p> : null}
          {state.error && state.error !== how ? <p className="wall-gz-error" data-gonzi="error" role="alert">{state.error}</p> : null}
        </div>
        {listening ? (
          <div className="wall-gz-meter" data-gonzi="meter" aria-hidden="true">
            <span style={{ width: `${bar}%` }} />
          </div>
        ) : null}
        {listening || confirm || canAgain ? (
          <div className="wall-gz-actions">
            {listening ? (
              <button type="button" className="wall-gz-action" data-gonzi="stop" onClick={onStop}>Send</button>
            ) : null}
            {confirm ? (
              <>
                <button type="button" className="wall-gz-action wall-gz-action-primary" data-gonzi="yes" onClick={onYes}>Yes</button>
                <button type="button" className="wall-gz-action" data-gonzi="no" onClick={onNo}>No</button>
              </>
            ) : null}
            {canAgain ? (
              <button type="button" className="wall-gz-action wall-gz-action-primary" data-gonzi="again" onClick={onAgain}>Talk again</button>
            ) : null}
          </div>
        ) : null}
      </section>
      <div className="wall-gz-bear" data-gonzi="bear">
        <Bear state={bearMood(state)} size={340} />
      </div>
    </div>
  );
}
