const $ = (id) => document.getElementById(id);
const send = (msg) => chrome.runtime.sendMessage(msg);

const RANGES = { '1h': 3600e3, '3h': 3 * 3600e3, '12h': 12 * 3600e3, '24h': 24 * 3600e3, '3d': 3 * 86400e3, '7d': 7 * 86400e3 };

let chats = [];
let selected = new Set();

async function loadPrefs() {
  const { prefs = {} } = await chrome.storage.local.get('prefs');
  $('model').value = prefs.model || 'claude-sonnet-5-5';
  if (!$('model').value) $('model').value = 'claude-sonnet-5-5'; // a saved model that was removed
  $('effort').value = prefs.effort || 'low';
  $('range').value = prefs.range || '24h';
  if (prefs.since) $('since').value = prefs.since;
  $('unreadMode').checked = !!prefs.unreadMode;
  $('since').hidden = $('range').value !== 'custom';
  selected = new Set(prefs.selected || []);
}

function savePrefs() {
  chrome.storage.local.set({
    prefs: { model: $('model').value, effort: $('effort').value, range: $('range').value, since: $('since').value, unreadMode: $('unreadMode').checked, selected: [...selected] },
  });
}

function renderChats() {
  const q = $('filter').value.trim().toLowerCase();
  const list = $('chatList');
  list.textContent = '';
  // Selected chats first, so a filter never hides what will be summarized.
  const shown = chats
    .filter((c) => !q || c.title.toLowerCase().includes(q) || (c.community || '').toLowerCase().includes(q) || selected.has(c.title))
    .sort((a, b) => selected.has(b.title) - selected.has(a.title));
  if (!shown.length) {
    list.innerHTML = '<p class="muted">לא נמצאו צ\'אטים</p>';
  }
  for (const c of shown) {
    const row = document.createElement('label');
    row.className = 'chat';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = selected.has(c.title);
    cb.addEventListener('change', () => {
      cb.checked ? selected.add(c.title) : selected.delete(c.title);
      savePrefs();
      updateCount();
    });
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = c.title;
    if (c.community) {
      const com = document.createElement('span');
      com.className = 'community';
      com.textContent = c.community;
      name.append(com);
    }
    row.append(cb, name);
    if (c.unread) {
      const b = document.createElement('span');
      b.className = 'badge';
      b.textContent = c.unread;
      row.append(b);
    }
    list.append(row);
  }
  updateCount();
}

function updateCount() {
  $('selCount').textContent = `${selected.size} נבחרו`;
  $('run').disabled = !selected.size;
}

async function loadChats() {
  $('chatList').innerHTML = '<p class="muted">טוען צ\'אטים…</p>';
  const res = await send({ type: 'listChats', max: 80 });
  if (!res.ok) {
    $('chatList').innerHTML = '';
    const p = document.createElement('p');
    p.className = 'error';
    p.textContent = res.error;
    $('chatList').append(p);
    return;
  }
  chats = res.chats;
  if (res.stale) {
    showStatus({ state: 'idle', text: 'טאב וואטסאפ רדום: מוצגת הרשימה מהריצה הקודמת. "סכם" יעיר אותו.' });
  }
  // Keep selected chats that scrolled out of the loaded list.
  for (const t of selected) if (!chats.some((c) => c.title === t)) chats.push({ title: t, unread: 0 });
  renderChats();
}

function showStatus(status) {
  if (!status) return;
  const el = $('status');
  el.textContent = status.text || '';
  el.className = `status ${status.state === 'error' ? 'error' : status.state === 'done' ? 'ok' : 'muted'}`;
  $('run').disabled = status.state === 'running' || !selected.size;
  $('run').textContent = status.state === 'running' ? 'רץ…' : 'סכם';
}

async function checkHost() {
  const dot = $('hostDot');
  const res = await send({ type: 'checkHost' });
  dot.className = `dot ${res.ok ? 'ok' : 'bad'}`;
  dot.title = res.ok ? `Claude Code ${res.version || ''} מחובר` : `התוכנית המקומית לא זמינה: ${res.error}`;
}

$('model').addEventListener('change', savePrefs);
$('effort').addEventListener('change', savePrefs);
$('range').addEventListener('change', () => {
  $('since').hidden = $('range').value !== 'custom';
  savePrefs();
});
$('since').addEventListener('change', savePrefs);
$('unreadMode').addEventListener('change', savePrefs);
$('filter').addEventListener('input', renderChats);
$('reload').addEventListener('click', loadChats);
$('clearSel').addEventListener('click', () => {
  selected.clear();
  savePrefs();
  renderChats();
});
$('openDash').addEventListener('click', () => send({ type: 'openDashboard' }));
$('diag').addEventListener('click', async () => {
  // With text in the search box, the diagnostics describe the matching chat rows.
  const res = await send({ type: 'diagnose', probe: $('filter').value.trim() || undefined });
  $('status').className = `status ${res.ok ? 'muted' : 'error'}`;
  $('status').textContent = res.ok ? 'האבחון נשמר בלוג המקומי' : res.error;
});
$('run').addEventListener('click', async () => {
  const range = $('range').value;
  let sinceMs;
  let rangeLabel = $('range').selectedOptions[0].textContent;
  if (range === 'custom') {
    if (!$('since').value) { showStatus({ state: 'error', text: 'בחר תאריך התחלה' }); return; }
    sinceMs = new Date($('since').value).getTime();
    rangeLabel = `מאז ${new Date(sinceMs).toLocaleString('he-IL')}`;
  } else {
    sinceMs = Date.now() - RANGES[range];
  }
  showStatus({ state: 'running', text: 'מתחיל' });
  const res = await send({ type: 'run', chats: [...selected], sinceMs, rangeLabel, model: $('model').value, effort: $('effort').value, unreadMode: $('unreadMode').checked });
  if (!res.ok) showStatus({ state: 'error', text: res.error });
});

chrome.storage.onChanged.addListener((changes) => {
  if (changes.status) showStatus(changes.status.newValue);
});

// Show unexpected errors in the popup instead of failing silently.
const showError = (e) => showStatus({ state: 'error', text: `שגיאה: ${e?.message || e}` });
window.addEventListener('error', (ev) => showError(ev.error || ev.message));
window.addEventListener('unhandledrejection', (ev) => showError(ev.reason));

(async () => {
  await loadPrefs();
  updateCount();
  const { status } = await chrome.storage.local.get('status');
  if (status && Date.now() - status.at < 10 * 60e3) showStatus(status);
  checkHost();
  loadChats();
})();
