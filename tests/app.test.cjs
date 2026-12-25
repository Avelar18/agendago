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
  assert.match(csp, /https:\/\/hjlbknwyeaipiaxrcqka\.supabase\.co/);
  assert.match(csp, /https:\/\/cdn\.jsdelivr\.net/);
  assert.doesNotMatch(csp, /qrserver/);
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

const { normalizeWhatsapp, waLink, extractSlug, statusLabel, validBookingInput } = require('../app.js');
test('whatsapp com 55 não duplica e valida', () => {
  assert.equal(normalizeWhatsapp('+55 (61) 99999-9999'), '61999999999');
  assert.equal(waLink('5561999999999'), 'https://wa.me/5561999999999');
  assert.equal(waLink('(61) 99999-9999'), 'https://wa.me/5561999999999');
  assert.equal(validBookingInput({name:'Ana',whatsapp:'5561999999999',date:'2027-01-10',time:'10:00'}), true);
  assert.equal(validBookingInput({name:'Ana',whatsapp:'123',date:'2027-01-10',time:'10:00'}), false);
});
test('cliente pode colar link completo ou nome', () => {
  assert.equal(extractSlug('https://agendago.example/supervaidosa?x=1'), 'supervaidosa');
  assert.equal(extractSlug(' supervaidosa '), 'supervaidosa');
  assert.equal(extractSlug('   '), '');
});
test('status em português para o público', () => {
  assert.equal(statusLabel('confirmed'), 'confirmado');
  assert.equal(statusLabel('cancelled'), 'cancelado');
});
test('sem serviços fictícios e cadastro pendente sobrevive à confirmação de e-mail', () => {
  const app = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
  assert.doesNotMatch(app, /bk\.services=theme\(c\.segment\)\.services\.map/);
  assert.match(app, /localStorage\.setItem\('pendingCompanySignup'/);
  assert.match(app, /keepClient\(\)/);
});

test('agenda da lojista: calendário agrupa por dia ordenado por horário', () => {
  const { groupBookingsByDay } = require('../app.js');
  const g = groupBookingsByDay([
    { booking_date: '2026-12-24', booking_time: '10:00', client_name: 'Maria' },
    { booking_date: '2026-12-24', booking_time: '09:00', client_name: 'Ana' },
    { booking_date: '2026-12-25', booking_time: '11:00', client_name: 'Bia' },
    null, {},
  ]);
  assert.deepEqual(g['2026-12-24'].map(b => b.client_name), ['Ana', 'Maria']);
  assert.equal(g['2026-12-25'].length, 1);
  const app = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
  assert.match(app, /lojAgendaHTML/);
  assert.match(app, /lojCalPick/);
});

test('trialInfo: 5 dias grátis, último dia, vencido e conta paga', () => {
  const { trialInfo } = require('../app.js');
  const c = { created_at: '2026-12-25T15:00:00Z', paid_until: '2026-12-30' };
  assert.equal(trialInfo(c, new Date(2026, 11, 25, 12)).daysLeft, 5);
  assert.equal(trialInfo(c, new Date(2026, 11, 30, 12)).daysLeft, 0);
  assert.equal(trialInfo(c, new Date(2026, 11, 30, 12)).expired, false);
  assert.equal(trialInfo(c, new Date(2026, 11, 31, 12)).expired, true);
  // pagou: paid_until salta meses -> não é mais trial
  assert.equal(trialInfo({ created_at: c.created_at, paid_until: '2027-01-30' }, new Date(2026, 11, 26)), null);
  assert.equal(trialInfo(null), null);
  assert.equal(trialInfo({ paid_until: '2026-12-30' }), null);
});

test('sinal 50%: cálculo, restante e inválidos', () => {
  const app = require('../app.js');
  assert.deepEqual(app.depositCalc(150, 50), { total: 150, percent: 50, amount: 75, remaining: 75 });
  assert.deepEqual(app.depositCalc(99.9, 50), { total: 99.9, percent: 50, amount: 49.95, remaining: 49.95 });
  assert.equal(app.depositCalc(0, 50), null);
  assert.equal(app.depositCalc(100, 0), null);
  assert.equal(app.depositCalc(100, 101), null);
  assert.equal(app.statusLabel('awaiting_deposit'), 'aguardando sinal');
});
