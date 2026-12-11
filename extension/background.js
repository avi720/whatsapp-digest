// Owns a run from start to finish, so closing the popup does not stop it.
const HOST = 'com.whatsapp_digest.host';
const MAX_RUNS = 30;
let running = false;
self.isRunBusy = () => running;
importScripts('dev-reload.js');

async function setStatus(status) {
  await chrome.storage.local.set({ status: { ...status, at: Date.now() } });
}

async function whatsappTab() {
  // A tab in a normal window or WhatsApp installed as an app (its own window). With several,
  // use one that is not asleep (discarded), the most recently used first.
  const tabs = await chrome.tabs.query({ url: 'https://web.whatsapp.com/*' });
  tabs.sort((a, b) => (a.discarded - b.discarded) || ((b.lastAccessed || 0) - (a.lastAccessed || 0)));
  const [tab] = tabs;
  if (!tab) throw new Error('פתח את web.whatsapp.com בטאב ב-Edge ונסה שוב');
  return tab;
}

async function toContent(msg) {
  const tab = await whatsappTab();
  let res;
  try {
    res = await chrome.tabs.sendMessage(tab.id, msg);
  } catch {
    // The tab was open before the extension loaded: inject the script now.
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
    res = await chrome.tabs.sendMessage(tab.id, msg);
  }
  if (!res?.ok) throw new Error(res?.error || 'אין תשובה מדף וואטסאפ');
  return res;
}

function callHost(msg, onProgress) {
  return new Promise((resolve, reject) => {
    let port;
    try {
      port = chrome.runtime.connectNative(HOST);
    } catch (e) {
      reject(e);
      return;
    }
    let done = false;
    port.onMessage.addListener((m) => {
      if (m.type === 'progress') { onProgress?.(m.text); return; }
      done = true;
      port.disconnect();
      if (m.ok) resolve(m);
      else reject(new Error(m.error || 'שגיאה בתוכנית המקומית'));
    });
    port.onDisconnect.addListener(() => {
      if (!done) reject(new Error(chrome.runtime.lastError?.message || 'התוכנית המקומית נסגרה'));
    });
    port.postMessage(msg);
  });
}

async function openDashboard() {
  const url = chrome.runtime.getURL('dashboard.html');
  const [tab] = await chrome.tabs.query({ url });
  if (tab) {
    await chrome.tabs.update(tab.id, { active: true });
    await chrome.windows.update(tab.windowId, { focused: true });
  } else {
    await chrome.tabs.create({ url });
  }
}

// Chats seen on earlier runs, so the popup can offer more than the rows on screen.
async function rememberChats(list) {
  const { knownChats2: knownChats = [] } = await chrome.storage.local.get('knownChats2');
  const now = Date.now();
  const map = new Map(knownChats.map((c) => [c.title, c]));
  for (const c of list) map.set(c.title, { title: c.title, community: c.community || map.get(c.title)?.community || '', lastSeen: now });
  const merged = [...map.values()].sort((a, b) => b.lastSeen - a.lastSeen).slice(0, 300);
  await chrome.storage.local.set({ knownChats2: merged });
}

// A background tab does not render: WhatsApp loads older messages and scrolls its lists only
// while its tab is visible. Show it for the collection, then go back to where the user was.
async function withWhatsappVisible(fn) {
  const tab = await whatsappTab();
  const [prev] = await chrome.tabs.query({ active: true, windowId: tab.windowId });
  const prevWindow = await chrome.windows.getLastFocused().catch(() => null);
  const win = await chrome.windows.get(tab.windowId);
  await chrome.tabs.update(tab.id, { active: true });
  // An app window (WhatsApp installed from Edge) may be minimized; a minimized window does not render.
  await chrome.windows.update(tab.windowId, win.state === 'minimized' ? { state: 'normal', focused: true } : { focused: true });
  await new Promise((r) => setTimeout(r, 800));
  try {
    return await fn();
  } finally {
    if (prev && prev.id !== tab.id) await chrome.tabs.update(prev.id, { active: true }).catch(() => {});
    if (win.state === 'minimized') await chrome.windows.update(tab.windowId, { state: 'minimized' }).catch(() => {});
    if (prevWindow && prevWindow.id !== tab.windowId) await chrome.windows.update(prevWindow.id, { focused: true }).catch(() => {});
  }
}

async function run({ chats, sinceMs, rangeLabel, model, effort = 'low', unreadMode = false }) {
  if (running) throw new Error('כבר יש ריצה פעילה');
  running = true;
  const startedAt = Date.now();
  try {
    // Check the local helper first, so a broken setup fails before any chat is opened (and marked read).
    await setStatus({ state: 'running', text: 'בודק את התוכנית המקומית' });
    await callHost({ type: 'check' }).catch((e) => {
      throw new Error(/not found/i.test(e.message)
        ? 'הדפדפן לא מוצא את התוכנית המקומית. סגור את Edge לגמרי (כולל מהמגש) ופתח מחדש; אם זה לא עוזר, הרץ שוב את install.ps1.'
        : `התוכנית המקומית לא זמינה: ${e.message}`);
    });
    await setStatus({ state: 'running', text: 'אוסף הודעות מוואטסאפ ווב' });
    const collected = await withWhatsappVisible(async () => {
      // One call per chat: Chrome stops a service worker whose single call runs past 5 minutes,
      // and a slow, human-paced run over many chats can take longer than that.
      const res = { chats: [] };
      for (const [i, title] of chats.entries()) {
        const one = await toContent({ type: 'collect', chats: [title], sinceMs, unreadMode, pauseFirst: i > 0 });
        res.chats.push(...one.chats);
      }
      // Remember only the rows already on screen: scrolling the whole list just to refresh it looks robotic.
      const list = await toContent({ type: 'listChats' }).catch(() => null);
      if (list) await rememberChats(list.chats);
      return res.chats;
    });
    const total = collected.reduce((n, c) => n + c.messages.length, 0);
    if (!total) {
      await setStatus({ state: 'error', text: 'לא נמצאו הודעות בטווח הזמן שנבחר' });
      return;
    }
    await setStatus({ state: 'running', text: `${total} הודעות נאספו. Claude מסכם (${model}, מאמץ ${effort})` });
    const res = await callHost(
      { type: 'summarize', model, effort, now: Date.now(), sinceMs, rangeLabel, unreadMode, chats: collected },
      (text) => setStatus({ state: 'running', text })
    );
    const entry = {
      id: `run-${startedAt}`,
      at: Date.now(),
      model,
      effort,
      rangeLabel,
      sinceMs,
      chats: collected.map((c) => ({ title: c.title, community: c.community, isGroup: c.isGroup, count: c.messages.length, loaded: c.loaded, unread: c.unread })),
      durationMs: Date.now() - startedAt,
      result: res.result,
    };
    const { runs = [] } = await chrome.storage.local.get('runs');
    await chrome.storage.local.set({ runs: [entry, ...runs].slice(0, MAX_RUNS), selectedRun: entry.id });
    await setStatus({ state: 'done', text: `הסתיים: ${total} הודעות מ-${collected.length} שיחות` });
    await openDashboard();
  } catch (e) {
    await setStatus({ state: 'error', text: e.message });
  } finally {
    running = false;
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // Progress lines come from the content script while it collects.
  if (msg.type === 'progress' && sender.tab) {
    setStatus({ state: 'running', text: msg.text });
    return;
  }
  (async () => {
    switch (msg.type) {
      case 'run':
        run(msg); // runs in the background; status goes to storage
        return { ok: true };
      case 'listChats': {
        // Edge freezes a WhatsApp tab that sat in the background, and a frozen tab never answers.
        const live = await Promise.race([
          toContent({ type: 'listChats' }),
          new Promise((r) => setTimeout(() => r(null), 3000)),
        ]);
        if (!live) {
          const { knownChats2: knownChats = [] } = await chrome.storage.local.get('knownChats2');
          return { ok: true, stale: true, chats: knownChats.map((k) => ({ title: k.title, community: k.community, unread: 0 })) };
        }
        const onScreen = live.chats;
        await rememberChats(onScreen);
        const { knownChats2: knownChats = [] } = await chrome.storage.local.get('knownChats2');
        const extra = knownChats.filter((k) => !onScreen.some((c) => c.title === k.title)).map((k) => ({ title: k.title, community: k.community, unread: 0 }));
        return { ok: true, chats: [...onScreen, ...extra] };
      }
      case 'diagnose': {
        const { diagnostics } = await toContent({ type: 'diagnose', probe: msg.probe });
        await chrome.storage.local.set({ diagnostics });
        await callHost({ type: 'log', data: { diagnostics } }).catch(() => {});
        return { ok: true, diagnostics };
      }
      case 'checkHost':
        return { ok: true, ...(await callHost({ type: 'check' })) };
      case 'openDashboard':
        await openDashboard();
        return { ok: true };
      default:
        return { ok: false, error: `unknown message ${msg.type}` };
    }
  })().then(sendResponse, (e) => sendResponse({ ok: false, error: e.message }));
  return true;
});
