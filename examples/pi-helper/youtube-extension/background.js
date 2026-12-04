// The window side of page.js: talks to the Pi's helper, and hides, shows or closes this YouTube window.
const HELPER = 'http://127.0.0.1:7781/youtube/report';

// The helper raises this window itself (raise_window.py). Where the desktop will not, the tab is moved,
// still playing, into a new window on top.
async function front(tab) {
  if ((await chrome.windows.get(tab.windowId)).state !== 'minimized') return;
  const made = await chrome.windows.create({ tabId: tab.id, type: 'popup', focused: true });
  await chrome.windows.update(made.id, { state: 'fullscreen' });
}
async function closeAll() {
  for (const one of await chrome.windows.getAll()) await chrome.windows.remove(one.id);
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  (async () => {
    const tab = sender.tab;
    if (message.go === 'home') {
      if (message.keep) await chrome.windows.update(tab.windowId, { state: 'minimized' });
      else await closeAll();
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
