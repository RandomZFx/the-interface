import { StrictMode, type ComponentType } from 'react';
import { createRoot } from 'react-dom/client';
import { documentRetired, onRetired, takeDown, watchDocument } from './kept.ts';
import { personActed } from './kept.ts';
import './styles.ts';
import '@fontsource-variable/inter';
import './app.css';
import { startSchemeClock } from './scheme.ts';
import './map-batch.css';
import './owlery-canvas.css';
import './family-shell.css';
import './burrow-dropdown.css';
import './modern.css';

// The theme is the server's: `index.html` arrives with the house season stamped
// on <html data-theme>, and the session or the wall payload repaints it
// (christmas/season.tsx). Nothing a device stores decides it (Christmas ISC-51).

const container = document.getElementById('root')!;
startSchemeClock();
const root = createRoot(container);

// Smooth pass round 3 (ISA Decisions 2026-11-12 S4, A5, A7). When the server answers this document as anyone but the
// person it opened for, the kept store retires it: the screen leaves in that frame, the React root is unmounted (every
// screen's own cleanup runs, a recording or an upload stops), a neutral screen with a reload button takes its place,
// and the document is replaced. If the replacement is held back (the loop guard, or a leave prompt cancelled), the
// neutral screen stays.
onRetired((to) => {
  takeDown({
    hide: () => { container.hidden = true; container.setAttribute('aria-hidden', 'true'); },
    unmount: () => root.unmount(),
    neutral: (reload) => document.body.append(neutralScreen(reload)),
    replace: (to) => {
      const target = new URL(to ?? window.location.href, window.location.href);
      // The same address (a hash alone is no reload) is reloaded; anywhere else is navigated to.
      if (target.pathname === window.location.pathname && target.search === window.location.search) window.location.reload();
      else window.location.assign(target.href);
    },
    storage: () => window.sessionStorage,
    now: () => Date.now(),
  }, to);
});
// Returning to this tab, and another tab's session change, put the identity in doubt until the server answers again.
watchDocument();
// A person's own press or key is never a reload loop: it forgets the loop guard's time (A7).
const acted = () => personActed(() => window.sessionStorage);
window.addEventListener('pointerdown', acted, { capture: true, passive: true });
window.addEventListener('keydown', acted, { capture: true, passive: true });
// A retired document the browser brings back from its back-forward cache (Back after a sign-out or a view-as change)
// holds only the neutral screen it was left on; it opens again at its own address, as whoever the cookie now names,
// instead of staying on "Opening the Burrow again…" until someone taps Reload (smooth pass merge).
window.addEventListener('pageshow', (event) => {
  if (event.persisted && documentRetired()) window.location.reload();
});

/** Says nothing about anyone: the page is being opened again. Built from plain elements, outside React. */
function neutralScreen(reload: () => void): HTMLElement {
  const screen = document.createElement('main');
  screen.className = 'app';
  screen.setAttribute('role', 'status');
  const words = document.createElement('p');
  words.textContent = 'Opening the Burrow again…';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'btn';
  button.textContent = 'Reload';
  button.addEventListener('click', reload);
  screen.append(words, button);
  return screen;
}

// The kitchen wall and the family's portal are two apps that share this page (2026-12): each fetches only its own.
const load = (): Promise<ComponentType> => (window.location.pathname === '/panel'
  ? import('./screens/Panel.tsx').then((m) => m.Panel as ComponentType)
  : import('./App.tsx').then((m) => m.App));

// A part that is gone was replaced by a newer build: open the new one, at most once a minute.
window.addEventListener('vite:preloadError', (event) => {
  const KEY = 'burrow-part-reload';
  if (Date.now() - Number(window.sessionStorage.getItem(KEY) ?? 0) < 60_000) return;
  event.preventDefault();
  window.sessionStorage.setItem(KEY, String(Date.now()));
  window.location.reload();
});

void load().then((Root) => root.render(
  <StrictMode>
    <Root />
  </StrictMode>,
));
