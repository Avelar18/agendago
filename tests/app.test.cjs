const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { crc16, pixPayload, validatePixPayload, slugify, esc } = require('../app.js');

test('slugify removes accents and separators', () => {
  assert.equal(slugify('Clínica São José'), 'clinicasaojose');
});

test('CRC16 follows the EMV QR Code example checksum', () => {
  assert.equal(crc16('000201'), '89B9');
});

test('Pix payload is generated and validates against its amount', () => {
  const payload = pixPayload('chave-teste@example.com', 'AgendaGo', 15);
  assert.ok(payload.length > 20);
  assert.equal(validatePixPayload(payload, 15), true);
  assert.equal(validatePixPayload(payload, 16), false);
  assert.equal(validatePixPayload(payload + 'x', 15), false);
});

test('invalid Pix input is rejected', () => {
  assert.equal(pixPayload('', 'AgendaGo', 15), '');
  assert.equal(pixPayload('chave', '', 15), '');
  assert.equal(pixPayload('chave', 'AgendaGo', 0), '');
});

test('esc neutralizes XSS incl. single quote',()=>{assert.equal(esc(`<a href='x' onclick="y">&`),"&lt;a href=&#39;x&#39; onclick=&quot;y&quot;&gt;&amp;")});

test('v2 release disables the legacy custom-auth API route', () => {
  const legacy = fs.readFileSync(path.join(__dirname, '../api/data.js'), 'utf8');
  assert.match(legacy, /status\(410\)/);
  assert.doesNotMatch(legacy, /SUPABASE_SERVICE_ROLE_KEY|password_hash|verifyToken/);
});
test('v2 page loads the Supabase client before the application', () => {
  const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  assert.ok(html.indexOf('@supabase/supabase-js@2') < html.indexOf('src="app.js"'));
});
test('Vercel CSP allows only the configured Supabase project and required static assets', () => {
  const config = JSON.parse(fs.readFileSync(path.join(__dirname, '../vercel.json'), 'utf8'));
  const csp = config.headers[0].headers.find(h => h.key === 'Content-Security-Policy').value;
  assert.match(csp, /https:\/\/yfqcpornbgdreryuzjor\.supabase\.co/);
  assert.match(csp, /https:\/\/cdn\.jsdelivr\.net/);
  assert.match(csp, /https:\/\/api\.qrserver\.com/);
  assert.match(csp, /frame-ancestors 'none'/);
});
test('release package is versioned as 2.0.0', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '../package.json'), 'utf8'));
  assert.equal(pkg.version, '2.0.0');
});

test('release runbook documents the ordered migration and safe deploy boundary', () => {
  const readme = fs.readFileSync(path.join(__dirname, '../README.md'), 'utf8');
  assert.match(readme, /AgendaGo Web v2\.0\.0/);
  assert.ok(readme.indexOf('0001_agendago.sql') < readme.indexOf('20261224190000_security_hardening.sql'));
  assert.ok(readme.indexOf('20261224190000_security_hardening.sql') < readme.indexOf('20261224210000_booking_integrity.sql'));
  assert.match(readme, /Não aplique as migrações até decidir iniciar o deploy/);
});
