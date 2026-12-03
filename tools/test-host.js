// Talks to the native host the way Edge does, with made-up messages.
const { spawn } = require('child_process');
const path = require('path');
const msgType = process.argv[2] || 'check';
const model = process.argv[3] || 'claude-haiku-5-5';
const now = Date.now();
const fake = {
  type: 'summarize', model, effort: 'low', now, sinceMs: now - 86400e3, rangeLabel: '24 שעות',
  chats: [
    { title: 'דנה (לקוחה)', isGroup: false, messages: [
      { outgoing: false, sender: 'דנה', time: now - 3 * 3600e3, text: 'היי, אפשר לקבל את הצעת המחיר המעודכנת עד מחר בבוקר?' } ] },
    { title: 'ועד הבית', isGroup: true, messages: [
      { outgoing: false, sender: 'יוסי', time: now - 5 * 3600e3, text: 'ניתוק מים ביום שלישי בין 9:00 ל-12:00' },
      { outgoing: false, sender: 'רינה', time: now - 4 * 3600e3, text: 'מי שעוד לא שילם 50 ש"ח לגינון, עד יום חמישי בבקשה' },
      { outgoing: false, sender: 'משה', time: now - 2 * 3600e3, text: 'מישהו מכיר אינסטלטור טוב באזור?' },
      { outgoing: false, sender: 'יוסי', time: now - 1 * 3600e3, text: 'הודעת החברה: https://example.com/water-notice',
        links: ['https://example.com/water-notice'], preview: 'הודעה על עבודות תחזוקה בצנרת המים בשכונה' } ] },
  ],
};
const child = spawn('cmd.exe', ['/c', path.join(__dirname, '..', 'host', 'run-host.bat'), 'chrome-extension://test/']);
let buf = Buffer.alloc(0);
child.stdout.on('data', (d) => {
  buf = Buffer.concat([buf, d]);
  while (buf.length >= 4 && buf.length >= 4 + buf.readUInt32LE(0)) {
    const len = buf.readUInt32LE(0);
    const m = JSON.parse(buf.subarray(4, 4 + len).toString('utf8'));
    buf = buf.subarray(4 + len);
    console.log(JSON.stringify(m, null, 1).slice(0, 3000));
    if (m.type !== 'progress') { child.stdin.end(); }
  }
});
child.stderr.on('data', (d) => process.stderr.write(d));
const body = Buffer.from(JSON.stringify(msgType === 'check' ? { type: 'check' } : fake));
const head = Buffer.alloc(4); head.writeUInt32LE(body.length);
child.stdin.write(Buffer.concat([head, body]));
