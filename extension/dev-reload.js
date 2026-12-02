// Development only: when the extension is loaded unpacked, reload it as soon as one of its files changes.
// An unpacked extension reads its own files from disk, so fetching them shows the current contents.
// Loaded by background.js with importScripts; skips reloading while a run is in progress.
// Extension pages opened as tabs (popup, dashboard) close when it reloads.
(() => {
  const FILES = ['manifest.json', 'background.js', 'dev-reload.js', 'content.js', 'popup.html', 'popup.js', 'popup.css',
    'dashboard.html', 'dashboard.js', 'dashboard.css', 'common.css'];
  const ALARM = 'dev-reload';
  // Kept in session storage so a change made while the service worker slept is still noticed;
  // it is cleared by the reload itself.

  async function fingerprint() {
    const texts = await Promise.all(FILES.map((f) => fetch(chrome.runtime.getURL(f), { cache: 'no-store' }).then((r) => r.text()).catch(() => '')));
    const bytes = new TextEncoder().encode(texts.join('\u0000'));
    const hash = await crypto.subtle.digest('SHA-1', bytes);
    return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  async function check() {
    const now = await fingerprint();
    const { devFingerprint: last } = await chrome.storage.session.get('devFingerprint');
    if (!last) return chrome.storage.session.set({ devFingerprint: now });
    if (now !== last && !self.isRunBusy?.()) {
      console.log('dev-reload: files changed, reloading');
      chrome.runtime.reload();
    }
  }

  // Registered at top level so an alarm can wake the sleeping service worker.
  chrome.alarms.onAlarm.addListener((a) => a.name === ALARM && check());
  chrome.management.getSelf((me) => {
    if (me.installType !== 'development') return;
    // Alarms wake the service worker even when it is asleep (30 seconds is the shortest period);
    // the interval catches changes faster while it is awake.
    chrome.alarms.create(ALARM, { periodInMinutes: 0.5 });
    setInterval(check, 2000);
    check();
  });
})();
