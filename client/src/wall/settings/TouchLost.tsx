import { useEffect, useState } from 'react';
import { touchStatus } from './helper.ts';
import './touch-lost.css';

/**
 * The touchscreen's own USB cable came loose (2026-12): the picture stays but no
 * finger is felt, which looks like a frozen screen. The Pi's helper notices and
 * restarts the port; this says what is wrong, and that it is back.
 * A screen with no helper is asked once a minute and shows nothing.
 */
export function TouchLost() {
  const [state, setState] = useState<'fine' | 'lost' | 'back'>('fine');
  useEffect(() => {
    let live = true;
    let timer = 0;
    const look = async () => {
      const touch = await touchStatus();
      if (!live) return;
      if (touch) setState((was) => (touch.lost ? 'lost' : was === 'lost' ? 'back' : was));
      timer = window.setTimeout(look, touch ? 3000 : 60_000);
    };
    void look();
    return () => { live = false; window.clearTimeout(timer); };
  }, []);
  useEffect(() => {
    if (state !== 'back') return;
    const id = window.setTimeout(() => setState('fine'), 5000);
    return () => window.clearTimeout(id);
  }, [state]);
  if (state === 'fine') return null;
  return <TouchNotice back={state === 'back'} />;
}

export function TouchNotice({ back }: { back: boolean }) {
  return (
    <div className="wall-touch-lost" role="alert" data-back={back}>
      {back
        ? <b>Touch is working again</b>
        : <><b>Touch isn&rsquo;t working: the touchscreen was disconnected</b><span>Trying to reconnect. If this stays, push in the USB cable at the monitor and at the Pi.</span></>}
    </div>
  );
}
