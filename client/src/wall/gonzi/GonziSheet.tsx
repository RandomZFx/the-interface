/**
 * Tap Gonzi on the kitchen wall: the header's button and the sheet it opens.
 * Plain functions of their props, so every look can be checked directly.
 * Touch surfaces are HTML buttons; the mic mark is a picture inside them.
 */
import { gonziHow, type GonziTalkState } from './flow.ts';
import './wall-gonzi.css';

export function GonziButtonView({ live, onOpen }: { live: boolean; onOpen: (stage: HTMLElement | null) => void }) {
  return (
    <button
      type="button"
      className="wall-gz-button"
      data-gonzi="button"
      aria-label="Talk to Gonzi"
      aria-pressed={live}
      onClick={(event) => {
        const stage = event.currentTarget.closest<HTMLElement>('[data-wall="stage"]');
        onOpen(stage);
      }}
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

export function GonziSheetView({ state, level, onClose, onStop, onAgain, onYes, onNo, onTouch }: GonziSheetViewProps) {
  const how = gonziHow(state);
  const listening = state.phase === 'listening';
  const confirm = state.phase === 'confirm' && state.confirm;
  const canAgain = state.phase === 'idle' || state.phase === 'blocked';
  const bar = Math.min(100, Math.round(Math.sqrt(Math.max(0, level)) * 100));
  return (
    <div className="wall-gz" data-gonzi="layer" data-phase={state.phase}>
      <button
        type="button"
        className="wall-gz-scrim"
        data-gonzi="scrim"
        data-no-press=""
        aria-label="Close Gonzi"
        disabled={listening || state.phase === 'thinking' || state.phase === 'speaking'}
        onClick={onClose}
      />
      <section className="wall-gz-sheet" data-gonzi="sheet" role="dialog" aria-modal="true" aria-label="Talk to Gonzi" onPointerDown={onTouch}>
        <div className="wall-gz-head">
          <h1 className="wall-gz-title">
            <span>Gonzi</span>
            <em data-gonzi="how" aria-live="polite">{how}</em>
          </h1>
          <button type="button" className="wall-gz-close" data-gonzi="close" onClick={onClose}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19" /></svg>
            Close
          </button>
        </div>
        <div className="wall-gz-body">
          {listening ? (
            <div className="wall-gz-meter" data-gonzi="meter" aria-hidden="true">
              <span style={{ width: `${bar}%` }} />
            </div>
          ) : null}
          {state.heard ? <p className="wall-gz-heard" data-gonzi="heard">You said: {state.heard}</p> : null}
          {state.reply ? <p className="wall-gz-reply" data-gonzi="reply">{state.reply}</p> : null}
          {state.error ? (
            <p className="wall-gz-error" data-gonzi="error" role="alert">
              <span className="wall-gz-error-mark" aria-hidden="true">!</span>
              {state.error}
            </p>
          ) : null}
        </div>
        <div className="wall-gz-actions">
          {listening ? (
            <button type="button" className="wall-gz-action wall-gz-action-primary" data-gonzi="stop" onClick={onStop}>
              I'm done
            </button>
          ) : null}
          {confirm ? (
            <>
              <button type="button" className="wall-gz-action wall-gz-action-primary" data-gonzi="yes" onClick={onYes}>Yes</button>
              <button type="button" className="wall-gz-action" data-gonzi="no" onClick={onNo}>No</button>
            </>
          ) : null}
          {canAgain ? (
            <button type="button" className="wall-gz-action wall-gz-action-primary" data-gonzi="again" onClick={onAgain}>
              Talk again
            </button>
          ) : null}
        </div>
      </section>
    </div>
  );
}
