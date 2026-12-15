// Runs inside web.whatsapp.com. It only reads the page: it never types or sends anything.
// Opening a chat to read it does mark that chat as read (WhatsApp sends the read receipt).
(() => {
  // A copy left over from before the extension was reloaded loses chrome.runtime and
  // reports itself dead, so the fresh copy takes over.
  if (window.__waDigestAlive?.()) return;
  window.__waDigestAlive = () => !!chrome.runtime?.id;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // Human pace: every wait is random within a range, never a fixed beat.
  const rand = (min, max) => min + Math.random() * (max - min);
  const pause = (min, max) => sleep(rand(min, max));
  const MAX_HISTORY_ROUNDS = 25;  // history loads per chat
  const BIDI = /[‎‏‪-‮⁦-⁩]/g;

  // ---------- chat list ----------

  const chatPane = () => document.querySelector('#pane-side');

  function chatRows() {
    const pane = chatPane();
    if (!pane) return [];
    for (const sel of ['[role="listitem"]', '[role="row"]']) {
      const rows = [...pane.querySelectorAll(sel)].filter((r) => r.querySelector('span[title]'));
      if (rows.length) return rows;
    }
    return [];
  }

  // A row's name is its largest span[title]. Inside a community the row also shows the community
  // name in a smaller line above it, and the last message below it.
  function rowInfo(row) {
    const spans = [...row.querySelectorAll('span[title]')];
    if (!spans.length) return { title: '', community: '' };
    const size = (e) => parseFloat(getComputedStyle(e).fontSize) || 0;
    const name = spans.reduce((best, e) => (size(e) > size(best) ? e : best), spans[0]);
    const clean = (e) => (e?.getAttribute('title') || '').replace(BIDI, '').trim();
    const above = spans.find((e) => e !== name && size(e) < size(name) &&
      e.getBoundingClientRect().top < name.getBoundingClientRect().top);
    return { title: clean(name), community: clean(above) };
  }
  const rowTitle = (row) => rowInfo(row).title;
  const findRow = (title) => chatRows().find((r) => rowTitle(r) === title) || chatRows().find((r) => norm(rowTitle(r)) === norm(title));

  function rowUnread(row) {
    for (const s of row.querySelectorAll('span[aria-label]')) {
      const t = s.textContent.trim();
      if (/^\d+$/.test(t)) return Number(t);
    }
    return 0;
  }

  function scrollStep(el, dir) {
    const before = el.scrollTop;
    el.scrollTop = before + dir * Math.max(200, el.clientHeight * rand(0.5, 0.85));
    return el.scrollTop !== before;
  }

  // Without scan: only the rows already on screen (works while the tab is in the background).
  // With scan: scrolls the whole list, which needs the tab to be visible.
  async function listChats({ max = 150, scan = false } = {}) {
    const pane = chatPane();
    if (!pane) throw new Error('רשימת השיחות לא נמצאה. האם וואטסאפ ווב פתוח ומחובר?');
    const seen = new Map();
    if (!scan) {
      for (const row of chatRows()) {
        const { title, community } = rowInfo(row);
        if (title && !seen.has(title)) seen.set(title, { title, community, unread: rowUnread(row) });
      }
      return [...seen.values()];
    }
    pane.scrollTop = 0;
    await pause(400, 900);
    for (let i = 0; i < 25 && seen.size < max; i++) {
      for (const row of chatRows()) {
        const { title, community } = rowInfo(row);
        if (title && !seen.has(title)) seen.set(title, { title, community, unread: rowUnread(row) });
      }
      if (!scrollStep(pane, 1)) break;
      await pause(700, 1600);
    }
    pane.scrollTop = 0;
    return [...seen.values()].slice(0, max);
  }

  // Click where a person would: the element under the middle of the row's name.
  function clickRow(row) {
    const nameEl = row.querySelector('span[title]') || row;
    const r = nameEl.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    const target = document.elementFromPoint(x, y) || nameEl;
    const base = { bubbles: true, cancelable: true, composed: true, view: window, clientX: x, clientY: y, button: 0 };
    target.dispatchEvent(new PointerEvent('pointerdown', { ...base, pointerType: 'mouse', isPrimary: true, buttons: 1 }));
    target.dispatchEvent(new MouseEvent('mousedown', { ...base, buttons: 1 }));
    target.dispatchEvent(new PointerEvent('pointerup', { ...base, pointerType: 'mouse', isPrimary: true }));
    target.dispatchEvent(new MouseEvent('mouseup', base));
    target.dispatchEvent(new MouseEvent('click', base));
  }

  // Letters and digits only: the list keeps emoji as characters, the header draws them as images.
  const norm = (s) => (s || '').normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, '').toLowerCase();

  function openChatTitle() {
    const header = document.querySelector('#main header');
    if (!header) return '';
    // In a group the header also holds a span[title] with every participant: skip it.
    const el = header.querySelector('span[dir="auto"]:not([title])') || header.querySelector('span[dir="auto"]') || header.querySelector('span[title]');
    return el ? (el.getAttribute('title') || textOf(el)) : textOf(header);
  }

  function openChatIsGroup() {
    // A group header lists its participants, comma-separated, in a span[title].
    return [...document.querySelectorAll('#main header span[title]')].some((s) => s.getAttribute('title').includes(','));
  }

  function isOpen(title) {
    const want = norm(title);
    const have = norm(openChatTitle());
    if (!have || !want) return false;
    return have === want || (Math.min(have.length, want.length) >= 4 && (have.includes(want) || want.includes(have)));
  }

  // Returns the chat's unread count as its row showed it just before opening (opening clears it).
  async function openChat(title) {
    if (isOpen(title)) return 0;
    const pane = chatPane();
    if (!pane) throw new Error('רשימת השיחות לא נמצאה');
    // Rows already rendered first; only if the chat is further down, scroll there at a reading pace.
    let row = findRow(title);
    if (!row && pane.scrollTop > 0) {
      pane.scrollTop = 0;
      await pause(600, 1200);
    }
    for (let i = 0; i < 30; i++) {
      row = row || findRow(title);
      if (row) {
        const r = row.getBoundingClientRect(), p = pane.getBoundingClientRect();
        if (r.top < p.top || r.bottom > p.bottom) {
          row.scrollIntoView({ block: 'nearest' });
          await pause(300, 700);
        }
        await pause(400, 1100); // the moment a person spends finding the row
        const unread = rowUnread(row);
        clickRow(row);
        for (let t = 0; t < 40; t++) {
          await sleep(200);
          if (isOpen(title) && messageNodes().length) return unread;
        }
        if (isOpen(title)) return unread; // empty chat
        const why = { main: !!document.querySelector('#main'), header: !!openChatTitle(), msgs: messageNodes().length };
        throw new Error(`לא הצלחתי לפתוח את "${title}" (${JSON.stringify(why)})`);
      }
      if (!scrollStep(pane, 1)) break;
      await pause(700, 1600);
    }
    throw new Error(`השיחה "${title}" לא נמצאה ברשימה`);
  }

  // ---------- messages ----------

  // Each message (and each system notice or date divider) is a row of the conversation grid.
  function messageNodes() {
    const main = document.querySelector('#main');
    if (!main) return [];
    return [...main.querySelectorAll('[role="row"]')].filter((r) => r.querySelector('[data-id]') || r.hasAttribute('data-id'));
  }

  const OUT_ICON = '[data-icon*="dblcheck"], [data-icon*="msg-check"], [data-icon="msg-time"], [data-icon*="status-check"]';
  const OUT_LABEL = /^(read|delivered|sent|pending|נקרא|נקראה|נמסר|נמסרה|נשלח|נשלחה|ממתין)/i;

  function isOutgoing(row) {
    const id = (row.getAttribute('data-id') || row.querySelector('[data-id]')?.getAttribute('data-id') || '');
    if (id.startsWith('true_')) return true;
    if (id.startsWith('false_')) return false;
    if (row.querySelector('.message-out')) return true;
    if (row.querySelector('.message-in')) return false;
    if (row.querySelector(OUT_ICON)) return true;
    return [...row.querySelectorAll('[aria-label]')].some((e) => OUT_LABEL.test(e.getAttribute('aria-label').replace(BIDI, '').trim()));
  }

  function timeLabel(row) {
    for (const e of row.querySelectorAll('span, div')) {
      if (e.children.length) continue;
      const t = e.textContent.replace(BIDI, '').trim();
      const m = t.match(/^(\d{1,2}):(\d{2})\s*([AaPp]\.?[Mm]\.?)?$/);
      if (m) {
        let h = +m[1];
        const ap = m[3]?.replace(/\./g, '').toLowerCase();
        if (ap === 'pm' && h < 12) h += 12;
        if (ap === 'am' && h === 12) h = 0;
        return { h, m: +m[2] };
      }
    }
    return null;
  }

  const hasMedia = (row) => !!row.querySelector('audio, video, img[src^="blob:"], [data-icon*="audio"], [data-icon*="ptt"], [data-icon*="document"], [data-icon*="video"]');

  function textOf(node) {
    let out = '';
    const walk = (n) => {
      if (n.nodeType === Node.TEXT_NODE) out += n.nodeValue;
      else if (n.nodeName === 'IMG') out += n.getAttribute('alt') || '';
      else if (n.nodeName === 'BR') out += '\n';
      else n.childNodes.forEach(walk);
    };
    walk(node);
    return out.replace(BIDI, '').trim();
  }

  function parseStamp(raw) {
    const s = raw.replace(BIDI, '');
    const m = s.match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*([AaPp]\.?[Mm]\.?)?\s*,\s*(\d{1,4})([./-])(\d{1,2})\5(\d{1,4})/);
    if (!m) return null;
    let hh = +m[1];
    const mm = +m[2];
    const ap = m[3] ? m[3].replace(/\./g, '').toLowerCase() : null;
    if (ap === 'pm' && hh < 12) hh += 12;
    if (ap === 'am' && hh === 12) hh = 0;
    const a = +m[4], b = +m[6], c = +m[7];
    let y, mo, d;
    if (a > 31) { y = a; mo = b; d = c; }
    else {
      y = c < 100 ? 2000 + c : c;
      let dayFirst = m[5] === '.' || !/^en-US/i.test(document.documentElement.lang || navigator.language);
      if (a > 12) dayFirst = true;
      else if (b > 12) dayFirst = false;
      d = dayFirst ? a : b;
      mo = dayFirst ? b : a;
    }
    return new Date(y, mo - 1, d, hh, mm).getTime();
  }

  function describeMedia(el) {
    if (el.querySelector('audio, [data-icon*="audio"], [data-icon*="ptt"], [data-icon*="mic"]')) return '[הודעה קולית]';
    if (el.querySelector('video, [data-icon*="video"]')) return '[וידאו]';
    if (el.querySelector('[data-icon*="document"], [data-icon*="doc"]')) return '[מסמך]';
    if (el.querySelector('img[src^="blob:"], img[src^="data:"]')) return '[תמונה או מדבקה]';
    const t = textOf(el);
    return t ? `[ללא טקסט רגיל] ${t.slice(0, 200)}` : '[מדיה]';
  }

  // Returns null for system notices (joined, left, date dividers, encryption notice).
  function parseMsg(row) {
    const outgoing = isOutgoing(row);
    const ct = row.querySelector('[data-pre-plain-text]');
    let time = null, sender = null, text, label = null;
    if (ct) {
      const meta = ct.getAttribute('data-pre-plain-text').replace(BIDI, '');
      const mm = meta.match(/^\s*\[([^\]]+)\]\s*(.*?):\s*$/);
      if (mm) { time = parseStamp(mm[1]); sender = mm[2].trim(); }
      text = textOf(ct.querySelector('.selectable-text') || ct);
    } else if (hasMedia(row)) {
      text = describeMedia(row);
      label = timeLabel(row);
    } else {
      return null;
    }
    const { links, preview } = linksOf(row, text);
    return { outgoing, sender: outgoing ? 'אני' : sender, time, label, text, links, preview };
  }

  // Links in a message, plus the text of WhatsApp's link preview card (site title and description),
  // so the summary can say what each link is about without opening it.
  function linksOf(row, text) {
    const links = [...new Set([...row.querySelectorAll('a[href^="http"]')].map((a) => a.href)
      .filter((u) => !/^https:\/\/(web\.)?whatsapp\.com\//.test(u)))].slice(0, 5);
    if (!links.length) return { links, preview: '' };
    let rest = textOf(row);
    if (text) rest = rest.replace(text, ' ');
    rest = rest.replace(/\d{1,2}:\d{2}\s*([AaPp]\.?[Mm]\.?)?/g, ' ').replace(/\s+/g, ' ').trim();
    return { links, preview: rest.slice(0, 300) };
  }

  // Media has no full timestamp, only "13:29" in the bubble: take the date of the message before it.
  function parseAll() {
    const out = [];
    let last = null;
    for (const row of messageNodes()) {
      const m = parseMsg(row);
      if (!m) continue;
      if (!m.time && last) {
        if (m.label) {
          const d = new Date(last);
          d.setHours(m.label.h, m.label.m, 0, 0);
          m.time = Math.max(d.getTime(), last);
        } else {
          m.time = last;
        }
      }
      if (m.time) last = m.time;
      m.id = row.getAttribute('data-id') || row.querySelector('[data-id]')?.getAttribute('data-id') || '';
      out.push(m);
    }
    return out;
  }

  function messageScroller() {
    let el = messageNodes()[0]?.parentElement;
    while (el && el !== document.body) {
      const st = getComputedStyle(el);
      if (/(auto|scroll)/.test(st.overflowY) && el.scrollHeight > el.clientHeight) return el;
      el = el.parentElement;
    }
    return null;
  }

  // WhatsApp renders a message's content only while it is near the screen, and empties rows that scroll away.
  // So messages are read at every scroll step and kept by id, instead of once at the end.
  function harvest(seen) {
    for (const m of parseAll()) if (m.id && m.text && m.time) seen.set(m.id, m);
  }
  const oldestSeen = (seen) => Math.min(...[...seen.values()].map((m) => m.time), Infinity);

  const nodeId = (n) => n?.getAttribute('data-id') || n?.querySelector('[data-id]')?.getAttribute('data-id') || '';

  // A chat opened with unread messages shows an "N unread messages" divider above the first of them. That is a
  // better boundary than the badge number, which also counts things that are not one readable row each
  // (deleted messages, every photo of an album), so counting up to it reads too far back.
  const UNREAD_DIVIDER = /^(\d+\s*)?(unread messages?|(הודעה|הודעות)( אחת)? שלא נקרא(ה|ו))$/i;

  // Returns the id of the first unread message and the ids of the loaded messages above it, or null.
  function unreadBoundary() {
    const divider = [...document.querySelectorAll('#main span, #main div')].find((e) => !e.children.length &&
      !e.closest('header, footer, .copyable-text, .selectable-text, [data-pre-plain-text]') &&
      UNREAD_DIVIDER.test(e.textContent.replace(BIDI, '').trim()));
    if (!divider) return null;
    const nodes = messageNodes();
    const first = nodes.findIndex((n) => n.contains(divider) || divider.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING);
    if (first < 0) return null;
    return { firstId: nodeId(nodes[first]), before: new Set(nodes.slice(0, first).map(nodeId)) };
  }

  // Jumps to the bottom until no newer message shows up: a chat with many unread messages opens in its
  // middle, and the newest ones are only loaded as the bottom is reached.
  async function scrollToNewest() {
    let last = null;
    for (let i = 0; i < 20; i++) {
      const sc = messageScroller();
      if (sc) sc.scrollTop = sc.scrollHeight;
      await pause(800, 1500); // let the newest messages render before reading them
      const id = nodeId(messageNodes().at(-1));
      if (id === last) return;
      last = id;
    }
  }

  // Scrolls up in partial steps, like reading back, until older messages load; pauses randomly after each batch.
  // "Loaded" means the first message row changed (WhatsApp may also drop rows at the bottom, so counts can stay flat).
  // Stops once enough() says the messages read so far reach far enough back.
  async function loadBack(enough, report, seen) {
    const firstRow = () => messageNodes()[0] || null;
    for (let round = 0; round < MAX_HISTORY_ROUNDS; round++) {
      harvest(seen);
      if (enough()) return 'reached';
      const sc = messageScroller();
      if (!sc) return 'no-scroller';
      const before = firstRow();
      const loaded = () => firstRow() !== before;
      let grown = false;
      for (let step = 0; step < 200 && !grown; step++) {
        if (sc.scrollTop <= 0) {
          // At the top: WhatsApp either fetches older messages now or there are none.
          for (let t = 0; t < 24 && !grown; t++) { await sleep(250); grown = loaded(); }
          if (!grown) return 'start-of-history';
          break;
        }
        sc.scrollTop = Math.max(0, sc.scrollTop - sc.clientHeight * rand(0.6, 0.95));
        for (let t = 0; t < 6 && !grown; t++) { await sleep(150); grown = loaded(); }
        harvest(seen);
        if (enough()) return 'reached';
        if (!grown) await pause(200, 600);
      }
      if (!grown) return 'start-of-history';
      report?.(`טוען היסטוריה (נקראו ${seen.size} הודעות, עד ${new Date(oldestSeen(seen)).toLocaleDateString('he-IL')})`);
      await pause(1500, 4000);
    }
    return 'max-rounds';
  }

  // unreadMode: a chat with unread messages is read from its first unread message instead of from sinceMs.
  async function collectChat(title, sinceMs, report, unreadMode = false) {
    report?.(`פותח את "${title}"`);
    const badge = await openChat(title);
    const unread = unreadMode ? badge : 0;
    // Look for the unread divider now, while the chat is still where WhatsApp opened it.
    let boundary = null;
    if (unread) {
      await pause(600, 1200);
      boundary = unreadBoundary();
    }
    // The chat may be opened at its first unread message, or left scrolled up from an earlier run: start from
    // the newest, as a person does with WhatsApp's scroll-down button.
    await scrollToNewest();
    const seen = new Map();
    harvest(seen);
    const passedDivider = () => seen.has(boundary.firstId) || [...boundary.before].some((id) => seen.has(id));
    const enough = boundary ? passedDivider : unread ? () => seen.size >= unread : () => oldestSeen(seen) < sinceMs;
    const how = await loadBack(enough, (t) => report?.(`"${title}": ${t}`), seen);
    harvest(seen);
    const sorted = [...seen.values()].sort((a, b) => a.time - b.time);
    let wanted;
    if (boundary) {
      // The time of the first unread message; if it has no readable content, that of the last read one.
      const from = seen.get(boundary.firstId)?.time ??
        Math.max(0, ...sorted.filter((m) => boundary.before.has(m.id)).map((m) => m.time));
      wanted = sorted.filter((m) => m.time >= from && !boundary.before.has(m.id));
    } else {
      wanted = unread ? sorted.slice(-unread) : sorted.filter((m) => m.time >= sinceMs);
    }
    const messages = wanted
      .slice(-1500)
      .map(({ outgoing, sender, time, text, links, preview }) => ({ outgoing, sender, time, text: text.slice(0, 4000), links, preview }));
    const row = findRow(title);
    return { title, community: row ? rowInfo(row).community : '', isGroup: openChatIsGroup(), loaded: how, unread, divider: !!boundary, messages };
  }

  // ---------- diagnostics (structure only, never names or message text) ----------

  // Structure of chat rows whose name contains `probe` (letters masked), plus icon names.
  function probeRows(probe) {
    const mask = (s) => (s || '').replace(BIDI, '').replace(/\p{L}/gu, 'a').replace(/\d/g, 'd');
    const want = norm(probe);
    return chatRows().filter((r) => norm(r.textContent).includes(want)).slice(0, 6).map((r) => ({
      titles: [...r.querySelectorAll('[title]')].map((e) => ({ tag: e.tagName, m: mask(e.getAttribute('title')).slice(0, 40), isProbe: norm(e.getAttribute('title')).includes(want), inPreview: !!e.closest('[class*="secondary"], [role="gridcell"] > div:last-child'), fontPx: getComputedStyle(e).fontSize, weight: getComputedStyle(e).fontWeight, top: Math.round(e.getBoundingClientRect().top - r.getBoundingClientRect().top) })),
      leaves: [...r.querySelectorAll('span, div')].filter((e) => !e.children.length && e.textContent.trim())
        .map((e) => ({ m: mask(e.textContent.trim()).slice(0, 30), isProbe: norm(e.textContent).includes(want) })).slice(0, 10),
      icons: [...r.querySelectorAll('[data-icon]')].map((e) => e.getAttribute('data-icon')),
    }));
  }

  function diagnose(probe) {
    if (probe) return { probe: probeRows(probe) };
    const metas = [...document.querySelectorAll('#main [data-pre-plain-text]')].slice(0, 3)
      .map((e) => (e.getAttribute('data-pre-plain-text').match(/^\s*\[[^\]]*\]/) || [''])[0].replace(BIDI, '').replace(/\d/g, 'd'));
    return {
      url: location.pathname,
      lang: document.documentElement.lang || navigator.language,
      paneSide: !!chatPane(),
      rowsListitem: chatPane()?.querySelectorAll('[role="listitem"]').length ?? 0,
      rowsRow: chatPane()?.querySelectorAll('[role="row"]').length ?? 0,
      rowsWithTitle: chatRows().length,
      unreadBadges: chatRows().filter((r) => rowUnread(r) > 0).length,
      mainOpen: !!document.querySelector('#main'),
      headerTitleFound: !!openChatTitle(),
      messageNodes: messageNodes().length,
      prePlainText: document.querySelectorAll('#main [data-pre-plain-text]').length,
      stampFormats: metas,
      stampsParsed: parseAll().filter((m) => m.time).length,
      parsedMessages: parseAll().length,
      outgoingDetected: parseAll().filter((m) => m.outgoing).length,
      isGroup: openChatIsGroup(),
      scrollerFound: !!messageScroller(),
      // Shape of the open chat, with every letter and digit masked.
      headerSpans: [...(document.querySelectorAll('#main header span[title], #main header span[dir="auto"]'))].slice(0, 6)
        .map((s) => ({ title: s.hasAttribute('title'), dir: s.getAttribute('dir'), len: norm(s.getAttribute('title') || textOf(s)).length })),
      mainDataIds: [...document.querySelectorAll('#main [data-id]')].slice(0, 4)
        .map((e) => e.getAttribute('data-id').replace(/[A-Za-z0-9]/g, 'x').replace(/x{3,}/g, 'x+')),
      mainDataIdCount: document.querySelectorAll('#main [data-id]').length,
      mainRoleRow: document.querySelectorAll('#main [role="row"]').length,
      mainCopyable: document.querySelectorAll('#main .copyable-text').length,
      mainSelectable: document.querySelectorAll('#main .selectable-text').length,
      mainRoleApplication: document.querySelectorAll('#main [role="application"]').length,
      rows: [...document.querySelectorAll('#main [role="row"]')].slice(-12).map((r) => {
        const cls = [...r.querySelectorAll('[class]')].flatMap((e) => [...e.classList]).filter((c) => /message-(in|out)|focusable-list-item/.test(c));
        const shortTexts = [...r.querySelectorAll('span, div')].filter((e) => !e.children.length).map((e) => e.textContent.trim()).filter((t) => t && t.length <= 12);
        return {
          dataIdOn: r.hasAttribute('data-id') ? 'row' : r.querySelector('[data-id]') ? 'child' : 'none',
          inOut: [...new Set(cls)],
          pre: !!r.querySelector('[data-pre-plain-text]'),
          copyable: r.querySelectorAll('.copyable-text').length,
          selectable: r.querySelectorAll('.selectable-text').length,
          imgs: r.querySelectorAll('img').length,
          textLen: textOf(r).length,
          timeLike: shortTexts.filter((t) => /^\d{1,2}:\d{2}(\s?[AaPp][Mm])?$/.test(t.replace(BIDI, ''))).length,
          shortMasked: shortTexts.slice(0, 4).map((t) => t.replace(BIDI, '').replace(/\p{L}/gu, 'a').replace(/\d/g, 'd')),
          ariaLabelMasked: (r.querySelector('[aria-label]')?.getAttribute('aria-label') || '').replace(/\p{L}+/gu, 'a').replace(/\d/g, 'd').slice(0, 40),
        };
      }),
    };
  }

  // ---------- messaging ----------

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    const report = (text) => chrome.runtime.sendMessage({ type: 'progress', text }).catch(() => {});
    (async () => {
      switch (msg.type) {
        case 'ping': return { ok: true };
        case 'listChats': return { ok: true, chats: await listChats({ max: msg.max, scan: msg.scan }) };
        case 'diagnose': return { ok: true, diagnostics: diagnose(msg.probe) };
        case 'collect': {
          const chats = [];
          for (const [i, title] of msg.chats.entries()) {
            if (i || msg.pauseFirst) {
              report(`הפסקה קצרה לפני "${title}"`);
              await pause(5000, 15000);
            }
            chats.push(await collectChat(title, msg.sinceMs, report, msg.unreadMode));
          }
          return { ok: true, chats };
        }
        default: return { ok: false, error: `unknown message ${msg.type}` };
      }
    })().then(sendResponse, (e) => sendResponse({ ok: false, error: e.message }));
    return true;
  });
})();
