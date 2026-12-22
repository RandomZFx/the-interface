import { useEffect, useRef, useState } from 'react';
import type { CalendarDayView, PensieveSlide } from '../../api.ts';
import { PENSIEVE_TURN_MS } from '../../screens/PensieveWall.tsx';
import { houseClock } from '../home/header.ts';
import { takenWords } from '../home/photo.ts';
import { todayCard } from '../home/today.ts';
import { FRAME_CHECK_MS, frameMayShow, type FrameNow } from './rule.ts';
import './picture-frame.css';

/**
 * The picture frame (2026-12): a wall left alone fills its screen with the
 * family's photos, the time and what is next; one tap brings the board back
 * and presses nothing on it. A photo is shown whole, never cropped, over a
 * soft copy of itself.
 */
export function PictureFrame({ slides, calendar, now, read }: {
  slides: PensieveSlide[];
  calendar: CalendarDayView | null | undefined;
  now: Date;
  /** How the wall stands this instant, never as last rendered. */
  read: () => FrameNow;
}) {
  const [open, setOpen] = useState(false);
  const latest = useRef(read);
  latest.current = read;
  useEffect(() => {
    // Looks both ways: it comes up when the wall may show it, and leaves when something starts.
    // The quiet time starts again with a touch, so a tapped frame stays away.
    const id = window.setInterval(() => setOpen(frameMayShow(latest.current())), FRAME_CHECK_MS);
    return () => window.clearInterval(id);
  }, []);
  if (!open || slides.length === 0) return null;
  return <Frame slides={slides} calendar={calendar} now={now} onClose={() => setOpen(false)} />;
}

export function Frame({ slides, calendar, now, onClose }: { slides: PensieveSlide[]; calendar: CalendarDayView | null | undefined; now: Date; onClose: () => void }) {
  // The photo wanted, and the two drawn: the one on top fades in over the one before once it has loaded.
  const [turn, setTurn] = useState(() => Math.floor(Math.random() * slides.length));
  const [shown, setShown] = useState<{ on: string; under: string | null } | null>(null);
  const slide = slides[turn % slides.length]!;
  useEffect(() => {
    const picture = new Image();
    let live = true;
    let skip = 0;
    picture.onload = () => { if (live) setShown((was) => (was?.on === slide.src ? was : { on: slide.src, under: was?.on ?? null })); };
    // One that will not load is passed over, not left as a gap.
    picture.onerror = () => { skip = window.setTimeout(() => { if (live) setTurn((value) => value + 1); }, 2_000); };
    picture.src = slide.src;
    const id = window.setTimeout(() => setTurn((value) => value + 1), PENSIEVE_TURN_MS);
    return () => { live = false; window.clearTimeout(id); window.clearTimeout(skip); };
  }, [slide.src, turn]);
  const clock = houseClock(now);
  const next = calendar ? todayCard(calendar, now).rows.find((row) => row.kind === 'next') : undefined;
  const drawn = slides.find((one) => one.src === shown?.on);
  return (
    <button type="button" className="wall-frame" data-wall-frame="" aria-label="Back to the dashboard" onClick={onClose}>
      {[shown?.under, shown?.on].map((src) => (src ? (
        <span key={src} className="wall-frame-shot">
          <img className="wall-frame-back" src={src.replace(/\/preview$/, '/thumb')} alt="" draggable={false} />
          <img className="wall-frame-photo" src={src} alt="" draggable={false} />
        </span>
      ) : null))}
      <span className="wall-frame-words">
        <span className="wall-frame-now">
          <b>{clock.time}<small>{clock.half}</small></b>
          <span>{clock.date}</span>
          {next ? <span className="wall-frame-next">{next.flag}: {next.title}{next.time ? ` · ${next.time}` : ''}</span> : null}
        </span>
        {drawn ? <span className="wall-frame-when">{drawn.taken ? takenWords(drawn.taken) : `On this day, ${drawn.year}`}</span> : null}
      </span>
    </button>
  );
}
