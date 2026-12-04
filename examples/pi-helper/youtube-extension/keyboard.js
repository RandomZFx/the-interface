// A touch keyboard for the YouTube window: it comes up when a finger goes into a text box and
// types there. It keeps and sends nothing. Same keys as any phone; "?123" turns to the signs.
(() => {
  const LETTERS = ['1234567890', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
  const SIGNS = ['1234567890', '@#$%&*()-_', '+=/\\:;!?"', "'.,~[]{}"];
  const TYPES = new Set(['text', 'search', 'email', 'password', 'tel', 'url', 'number', '']);
  const host = document.createElement('div');
  const root = host.attachShadow({ mode: 'closed' });
  root.innerHTML = `<style>
    section { position: fixed; left: 0; right: 0; bottom: 0; z-index: 2147483647; display: none; flex-direction: column; gap: 8px; padding: 14px 160px 16px;
      background: #14171f; border-top: 1px solid #363c4a; font-family: Inter, Roboto, sans-serif; touch-action: none; user-select: none; }
    section.up { display: flex; }
    div { display: flex; gap: 8px; justify-content: center; }
    button { flex: 1 1 0; max-width: 130px; height: 66px; margin: 0; padding: 0; border: 0; border-radius: 12px; background: #2b303c; color: #f3f4f6; font: 600 26px Inter, Roboto, sans-serif; touch-action: none; }
    button:active, button.on { background: #4b5263; }
    .wide { flex: 1.6 1 0; max-width: 190px; font-size: 21px; } .space { flex: 5 1 0; max-width: none; } .go { background: #2563eb; }
  </style><section aria-label="Keyboard"></section>`;
  const board = root.querySelector('section');
  let field = null;
  let shift = false;
  let signs = false;

  const typable = (el) => el && ((el.tagName === 'INPUT' && TYPES.has(el.type)) || el.tagName === 'TEXTAREA' || el.isContentEditable) && !el.readOnly && !el.disabled;
  const search = () => field?.name === 'search_query';
  const draw = () => {
    board.replaceChildren(...(signs ? SIGNS : LETTERS).map((row, at) => {
      const line = document.createElement('div');
      if (at === 3) line.append(key(signs ? 'ABC' : '⇧', () => { if (signs) signs = false; else shift = !shift; draw(); }, `wide${shift && !signs ? ' on' : ''}`));
      for (const letter of row) line.append(key(shift ? letter.toUpperCase() : letter, (face) => { type(face); if (shift) { shift = false; draw(); } }));
      if (at === 3) line.append(key('⌫', () => document.execCommand('delete'), 'wide'));
      return line;
    }));
    const foot = document.createElement('div');
    foot.append(key(signs ? 'ABC' : '?123', () => { signs = !signs; shift = false; draw(); }, 'wide'), key('@', type), key(' ', type, 'space'), key('.', type),
      key('Hide', () => field?.blur(), 'wide'), key(search() ? 'Search' : 'Enter', enter, 'wide go'));
    board.append(foot);
  };
  const key = (face, press, kind = '') => {
    const button = document.createElement('button');
    button.type = 'button'; button.className = kind; button.textContent = face;
    button.setAttribute('aria-label', face === ' ' ? 'Space' : face === '⌫' ? 'Backspace' : face === '⇧' ? 'Shift' : face);
    // On touch, not on release, and without taking the finger's focus from the text box.
    button.addEventListener('pointerdown', (event) => { event.preventDefault(); press(face); });
    return button;
  };
  const type = (face) => { document.execCommand('insertText', false, face); };
  const enter = () => {
    const el = field;
    if (!el) return;
    if (search()) {
      const words = el.value.trim();
      if (words) location.assign(`https://www.youtube.com/results?search_query=${encodeURIComponent(words)}`);
      return;
    }
    if (el.tagName === 'TEXTAREA' || el.isContentEditable) { document.execCommand('insertLineBreak'); return; }
    for (const name of ['keydown', 'keyup']) el.dispatchEvent(new KeyboardEvent(name, { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true, composed: true, cancelable: true }));
    el.form?.requestSubmit?.();
  };
  for (const name of ['mousedown', 'touchstart']) board.addEventListener(name, (event) => event.preventDefault(), { passive: false });

  const look = () => {
    let el = document.activeElement;
    while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
    const next = typable(el) ? el : null;
    if (next === field) return;
    field = next;
    board.classList.toggle('up', Boolean(field));
    if (!field) return;
    shift = signs = false;
    draw();
    document.documentElement.append(host);
    if (field.getBoundingClientRect().bottom > innerHeight - 400) field.scrollIntoView({ block: 'center' });
  };
  // A page may focus its box by itself as it loads: the keyboard waits for a finger.
  let finger = false;
  addEventListener('pointerdown', () => { finger = true; setTimeout(look, 0); }, true);
  document.addEventListener('focusin', () => { if (finger) look(); });
  document.addEventListener('focusout', () => setTimeout(look, 0));
})();
