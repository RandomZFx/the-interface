import { useEffect, useState } from 'react';
import { useMedia } from './media.ts';

/** The Pi needs some seconds to open YouTube: say so from the tap until it is up. */
export function YoutubeOpening({ asked, problem }: { asked: number; problem: string }) {
  const media = useMedia();
  const [late, setLate] = useState(true);
  useEffect(() => {
    if (!asked) { setLate(true); return; } // answered: a problem must show, not "Opening" for ever
    setLate(false);
    const id = window.setTimeout(() => setLate(true), 4000);
    return () => window.clearTimeout(id);
  }, [asked]);
  const opening = media?.youtube.opening || (!late && media && !media.youtube.shown);
  if (problem && !opening) return <div className="wall-opening" role="alert"><b>{problem}</b></div>;
  if (!opening) return null;
  return <div className="wall-opening" role="status"><b>Opening YouTube…</b><span>The Home button on it brings you back here.</span></div>;
}
