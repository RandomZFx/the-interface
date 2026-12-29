// The window side of page.js: talks to the Pi's helper, and hides, shows or closes this YouTube window.
const HELPER = 'http://127.0.0.1:7781/youtube/report';

// The helper raises this window itself (raise_window.py). Where the desktop will not, the tab is moved,
// still playing, into a new window on top.
async function front(tab) {
  if ((await chrome.windows.get(tab.windowId)).state !== 'minimized') return;
  const made = await chrome.windows.create({ tabId: tab.id, type: 'popup', focused: true });
  await chrome.windows.update(made.id, { state: 'fullscreen' });
}
const START = 'https://www.youtube.com/';
// Starting a browser is the slow part on the Pi, so Home only hides this one. With nothing to come
// back to, it goes to the front page while hidden, ready for the next tap. The helper still closes
// it after a quarter of an hour, or sooner when memory runs short (media.py).
async function putAway(tab) {
  await chrome.windows.update(tab.windowId, { state: 'minimized' });
  const extra = (await chrome.tabs.query({})).filter((one) => one.id !== tab.id).map((one) => one.id);
  if (extra.length) await chrome.tabs.remove(extra);
  await chrome.tabs.update(tab.id, { url: START });
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  (async () => {
    const tab = sender.tab;
    if (message.go === 'home') {
      if (message.keep) await chrome.windows.update(tab.windowId, { state: 'minimized' });
      else await putAway(tab);
      return reply(null);
    }
    const shown = (await chrome.windows.get(tab.windowId)).state !== 'minimized';
    const res = await fetch(HELPER, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...message.report, shown }) });
    const { command, url } = await res.json();
    if (command === 'front') await front(tab);
    else if (command === 'hide') await chrome.windows.update(tab.windowId, { state: 'minimized' });
    else if (command === 'open') { await chrome.tabs.update(tab.id, { url }); await front(tab); }
    reply({ command });
  })().catch(() => reply(null));
  return true;
});
