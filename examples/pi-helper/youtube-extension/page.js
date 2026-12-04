// Runs on every page in the kitchen screen's own YouTube window (a link in a video's
// description can leave youtube.com, and there must be a way home from there too).
// A Home button that stays over the page (and over a full-screen video), and once
// a second a word to the helper about what is playing, which answers with anything
// the wall asked for.
(() => {
  const host = document.createElement('div');
  const root = host.attachShadow({ mode: 'closed' });
  root.innerHTML = `<style>
    button { position: fixed; left: 20px; bottom: 20px; z-index: 2147483647; display: flex; align-items: center; gap: 10px; height: 68px; padding: 0 26px 0 18px;
      border: 2px solid rgba(255,255,255,.35); border-radius: 34px; background: #2563eb; color: #fff; font: 700 22px Inter, Roboto, sans-serif; box-shadow: 0 6px 24px rgba(0,0,0,.5); touch-action: manipulation; }
    button.film { bottom: 96px; } /* clear of the player's own bar */
    button.quiet { opacity: .25; }
    svg { width: 30px; height: 30px; fill: none; stroke: currentColor; stroke-width: 2.4; stroke-linecap: round; stroke-linejoin: round; }
  </style><button type="button" aria-label="Home: back to the dashboard"><svg viewBox="0 0 24 24"><path d="M4 11.5 12 5l8 6.500M6.500 10v9h11v-9"/></svg>Home</button>`;
  const button = root.querySelector('button');
  const put = () => (document.fullscreenElement && document.fullscreenElement.tagName !== 'VIDEO' ? document.fullscreenElement : document.documentElement).append(host);
  put();
  document.addEventListener('fullscreenchange', () => { put(); button.classList.toggle('film', Boolean(document.fullscreenElement)); });

  // Over a video it fades until the screen is touched.
  let touched = Date.now();
  addEventListener('pointerdown', () => { touched = Date.now(); button.classList.remove('quiet'); }, { capture: true, passive: true });

  const video = () => {
    const all = [...document.querySelectorAll('video.html5-main-video')];
    return all.find((one) => one.currentSrc && one.duration > 0 && one.closest('#movie_player')) ?? null;
  };
  const now = () => {
    const v = location.host === 'www.youtube.com' && location.pathname === '/watch' ? video() : null;
    if (!v) return null;
    const ad = Boolean(v.closest('.ad-showing'));
    const title = document.querySelector('ytd-watch-metadata #title h1')?.textContent?.trim() || document.title.replace(/^\(\d+\) /, '').replace(/ - YouTube$/, '');
    return {
      id: new URLSearchParams(location.search).get('v') ?? '', title,
      channel: document.querySelector('ytd-watch-metadata ytd-channel-name a')?.textContent?.trim() ?? '',
      playing: !v.paused && !v.ended, ended: v.ended && !ad, ad,
      position: ad ? 0 : Math.round(v.currentTime), duration: !ad && Number.isFinite(v.duration) ? Math.round(v.duration) : 0,
    };
  };
  const obey = (command) => {
    const v = video();
    if (command === 'pause') v?.pause();
    else if (command === 'play') void v?.play().catch(() => undefined);
    else if (command === 'hide') v?.pause();
    else if (command === 'next') document.querySelector('.ytp-next-button')?.click();
  };
  const send = async (message) => {
    try { return await chrome.runtime.sendMessage(message); } catch { return null; }
  };
  button.addEventListener('click', () => { void send({ go: 'home', keep: Boolean(now() && !now().ended) }); });
  setInterval(async () => {
    const playing = now();
    button.classList.toggle('quiet', Boolean(playing?.playing) && Boolean(document.fullscreenElement) && Date.now() - touched > 4000);
    const answer = await send({ report: { now: playing, idle: Math.round((Date.now() - touched) / 1000) } });
    if (answer?.command) obey(answer.command);
  }, 1000);
})();
