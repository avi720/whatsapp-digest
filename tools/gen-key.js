// Generates a stable extension key so the extension ID (and the native host's allowed_origins) never change.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const out = path.join(__dirname, '..', 'extension-key.json');
if (fs.existsSync(out)) { console.log(fs.readFileSync(out, 'utf8')); process.exit(0); }
const { publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const der = publicKey.export({ type: 'spki', format: 'der' });
const hash = crypto.createHash('sha256').update(der).digest('hex').slice(0, 32);
const id = [...hash].map(c => String.fromCharCode('a'.charCodeAt(0) + parseInt(c, 16))).join('');
const data = { key: der.toString('base64'), id };
fs.writeFileSync(out, JSON.stringify(data, null, 2));
console.log(JSON.stringify(data, null, 2));
