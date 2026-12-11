// Everything the model wrote is rendered with textContent: chat content is untrusted.
const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};

const MODEL_NAMES = {
  'claude-haiku-5-5': 'Haiku 5.5',
  'claude-sonnet-5-5': 'Sonnet 5.5',
  'claude-opus-5-5': 'Opus 5.5',
};
const EFFORT_NAMES = { low: 'נמוך', medium: 'בינוני', high: 'גבוה', xhigh: 'גבוה מאוד', max: 'מקסימלי' };
const fmt = (ms) => new Date(ms).toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' });
const taskKey = (t) => `${t.chat}|${t.title}`;

let runs = [];
let done = {};

function runLabel(r) {
  const effort = r.effort ? ` (מאמץ ${EFFORT_NAMES[r.effort] || r.effort})` : '';
  return `${fmt(r.at)} · ${MODEL_NAMES[r.model] || r.model}${effort} · ${r.chats.length} צ'אטים`;
}

function renderSelect(selectedId) {
  const sel = $('runSelect');
  sel.textContent = '';
  for (const r of runs) {
    const o = el('option', null, runLabel(r));
    o.value = r.id;
    sel.append(o);
  }
  if (selectedId) sel.value = selectedId;
}

function taskCard(t) {
  const key = taskKey(t);
  const card = el('div', `task${done[key] ? ' done' : ''}`);
  const cb = el('input');
  cb.type = 'checkbox';
  cb.checked = !!done[key];
  cb.title = 'סמן כבוצע';
  cb.addEventListener('change', async () => {
    if (cb.checked) done[key] = Date.now();
    else delete done[key];
    await chrome.storage.local.set({ doneTasks: done });
    render();
  });
  const body = el('div');
  body.append(el('div', 'title', t.title));
  const meta = [t.chat, t.from, t.dueText].filter(Boolean).join(' · ');
  if (meta) body.append(el('div', 'meta', meta));
  if (t.details) body.append(el('div', 'details', t.details));
  card.append(cb, body);
  return card;
}

function waitingCard(w) {
  const card = el('div', 'card waiting');
  const head = el('div', 'head');
  head.append(el('span', 'chat', w.from && w.from !== w.chat ? `${w.chat} · ${w.from}` : w.chat));
  if (w.urgent) head.append(el('span', 'tag', 'דחוף'));
  card.append(head);
  if (w.lastMessageAt) card.append(el('div', 'meta', w.lastMessageAt));
  card.append(el('p', 'request', w.request));
  card.append(el('div', 'draft-label', 'טיוטת תשובה'));
  const ta = el('textarea');
  ta.value = w.draftReply || '';
  card.append(ta);
  const actions = el('div', 'actions');
  const copy = el('button', 'ghost', 'העתק');
  copy.addEventListener('click', async () => {
    await navigator.clipboard.writeText(ta.value);
    copy.textContent = 'הועתק';
    setTimeout(() => (copy.textContent = 'העתק'), 1500);
  });
  actions.append(copy);
  card.append(actions);
  return card;
}

function chatCard(c, stats) {
  const card = el('div', 'card chat-sum');
  const h = el('h3');
  h.append(el('span', null, c.chat));
  const tags = [stats?.community ? `קהילת ${stats.community}` : null, c.isGroup ? 'קבוצה' : null, stats ? `${stats.count} הודעות${stats.unread ? ' שלא נקראו' : ''}` : null].filter(Boolean).join(' · ');
  if (tags) h.append(el('span', 'meta', tags));
  card.append(h, el('p', null, c.summary));
  if (c.highlights?.length) {
    const ul = el('ul');
    for (const x of c.highlights) ul.append(el('li', null, x));
    card.append(ul);
  }
  if (c.sideTopics?.length) {
    card.append(el('div', 'sub-label', 'נושאים נוספים'));
    const ul = el('ul');
    for (const x of c.sideTopics) ul.append(el('li', null, x));
    card.append(ul);
  }
  if (c.links?.length) {
    card.append(el('div', 'sub-label', 'קישורים'));
    const ul = el('ul', 'links');
    for (const l of c.links) {
      const li = el('li');
      // Only plain web links become clickable; everything the model wrote is shown as text.
      if (/^https?:\/\//i.test(l.url)) {
        const a = el('a', null, l.url.replace(/^https?:\/\/(www\.)?/i, '').slice(0, 60));
        a.href = l.url;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.title = l.url;
        li.append(a);
      } else {
        li.append(el('span', null, l.url));
      }
      li.append(el('span', 'meta', ` · ${[l.from, l.about].filter(Boolean).join(' · ')}`));
      ul.append(li);
    }
    card.append(ul);
  }
  return card;
}

function render() {
  const run = runs.find((r) => r.id === $('runSelect').value) || runs[0];
  $('empty').hidden = !!run;
  for (const id of ['overviewSec', 'boardSec', 'waitingSec', 'chatsSec']) $(id).hidden = !run;
  if (!run) { $('runMeta').textContent = ''; return; }

  const r = run.result || {};
  const loadNote = run.chats.some((c) => c.loaded === 'start-of-history') ? ' · בחלק מהצ\'אטים כל ההיסטוריה הזמינה נטענה' : '';
  $('runMeta').textContent = `${run.rangeLabel} · ${run.chats.reduce((n, c) => n + c.count, 0)} הודעות · ${Math.round(run.durationMs / 1000)} שניות${loadNote}`;
  $('overview').textContent = r.overview || '';

  const cols = { today: [], week: [], none: [], done: [] };
  for (const t of r.tasks || []) (done[taskKey(t)] ? cols.done : cols[t.due] || cols.none).push(t);
  for (const [name, list] of Object.entries(cols)) {
    const col = document.querySelector(`.col[data-col="${name}"]`);
    col.querySelector('.count').textContent = list.length;
    const box = col.querySelector('.cards');
    box.textContent = '';
    if (!list.length) box.append(el('div', 'empty-col', 'אין'));
    for (const t of list) box.append(taskCard(t));
  }

  const waiting = r.awaitingReply || [];
  $('waitingCount').textContent = waiting.length;
  $('waiting').textContent = '';
  if (!waiting.length) $('waiting').append(el('p', 'muted', 'אף אחד לא מחכה לתשובה ממך בטווח הזה.'));
  for (const w of waiting) $('waiting').append(waitingCard(w));

  $('chatSummaries').textContent = '';
  for (const c of r.chats || []) {
    $('chatSummaries').append(chatCard(c, run.chats.find((x) => x.title === c.chat)));
  }
}

function showStatus(s) {
  const line = $('status');
  if (!s || s.state === 'done' || Date.now() - s.at > 10 * 60e3) { line.hidden = true; return; }
  line.hidden = false;
  line.className = `status-line${s.state === 'error' ? ' error' : ''}`;
  line.textContent = s.state === 'running' ? `רץ: ${s.text}` : s.text;
}

async function load() {
  const data = await chrome.storage.local.get(['runs', 'doneTasks', 'selectedRun', 'status']);
  runs = data.runs || [];
  done = data.doneTasks || {};
  renderSelect(data.selectedRun);
  render();
  showStatus(data.status);
}

$('runSelect').addEventListener('change', () => {
  chrome.storage.local.set({ selectedRun: $('runSelect').value });
  render();
});
chrome.storage.onChanged.addListener((changes) => {
  if (changes.runs || changes.selectedRun) load();
  if (changes.status) showStatus(changes.status.newValue);
});
load();
