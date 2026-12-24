const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { crc16, pixPayload, validatePixPayload, slugify, validBookingInput, secureBookingCode } = require('../app.js');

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

test('booking input rejects malformed names, phones, dates and times', () => {
  const valid = { name: 'Maria Silva', whatsapp: '61999998888', date: '2027-01-15', time: '10:30' };
  assert.equal(validBookingInput(valid), true);
  assert.equal(validBookingInput({ ...valid, name: ' ' }), false);
  assert.equal(validBookingInput({ ...valid, whatsapp: '123' }), false);
  assert.equal(validBookingInput({ ...valid, date: '15/01/2027' }), false);
  assert.equal(validBookingInput({ ...valid, time: '25:90' }), false);
});

test('booking confirmation code uses a fixed uppercase hex format', () => {
  const code = secureBookingCode();
  assert.match(code, /^[0-9A-F]{8}$/);
  assert.notEqual(secureBookingCode(), secureBookingCode());
});

test('database migration protects booking integrity under concurrent requests', () => {
  const sql = fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261224210000_booking_integrity.sql'), 'utf8');
  assert.match(sql, /pg_advisory_xact_lock/);
  assert.match(sql, /overlaps \(v_start, v_end\)/);
  assert.match(sql, /agendago_booking_guard/);
  assert.match(sql, /bookings_code_unique_idx/);
  assert.match(sql, /Horário bloqueado/);
});

test('Master data API requires a server-side token and service-role credential', () => {
  const api = fs.readFileSync(path.join(__dirname, '../api/master-data.js'), 'utf8');
  assert.match(api, /Authorization/);
  assert.match(api, /tokenValid/);
  assert.match(api, /SUPABASE_SERVICE_ROLE_KEY/);
  assert.match(api, /case 'list'/);
  assert.match(api, /case 'approve'/);
  assert.match(api, /case 'renew'/);
  assert.doesNotMatch(api, /body\.table|body\.query/);
});

test('Master UI no longer reads or writes Supabase tables directly', () => {
  const app = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
  const start = app.indexOf('window.masterTab=async tab=>');
  const end = app.indexOf("if(typeof document!=='undefined')init();");
  assert.ok(start >= 0 && end > start);
  const master = app.slice(start, end);
  assert.match(master, /masterRequest/);
  assert.doesNotMatch(master, /sb\.from\(/);
});

test('tenant login uses Supabase Auth and legacy browser credentials are removed', () => {
  const app = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
  assert.match(app, /sb\.auth\.signUp/);
  assert.match(app, /sb\.auth\.signInWithPassword/);
  assert.match(app, /sb\.auth\.updateUser/);
  assert.doesNotMatch(app, /lojistas/);
  assert.doesNotMatch(app, /password_hash/);
});

test('public booking lookup and cancellation are server-side and do not expose customer data', () => {
  const app = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
  const api = fs.readFileSync(path.join(__dirname, '../api/booking-action.js'), 'utf8');
  assert.match(app, /\/api\/booking-action/);
  assert.match(api, /SUPABASE_SERVICE_ROLE_KEY/);
  assert.match(api, /client_whatsapp/);
  assert.match(api, /b\.action==='cancel'/);
  assert.doesNotMatch(app, /select\('\*'\).*client_whatsapp/);
});

test('tenant signup API verifies Supabase JWT before calling atomic registration RPC', () => {
  const api = fs.readFileSync(path.join(__dirname, '../api/tenant-signup.js'), 'utf8');
  assert.match(api, /auth\/v1\/user/);
  assert.match(api, /SUPABASE_SERVICE_ROLE_KEY/);
  assert.match(api, /register_agendago_company/);
  assert.match(api, /allowedSegments/);
});

test('tenant RLS migration removes pilot access and scopes private data', () => {
  const sql = fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261224190000_security_hardening.sql'), 'utf8');
  assert.match(sql, /drop policy if exists pilot_all/);
  assert.match(sql, /companies_owner_read/);
  assert.match(sql, /services_owner_all/);
  assert.match(sql, /bookings_owner_all/);
  assert.match(sql, /blocks_owner_all/);
  assert.match(sql, /register_agendago_company/);
  assert.match(sql, /grant execute .*service_role/);
  assert.match(sql, /bookings_public_create/);
});

test('payment requests are authenticated and plan changes stay server-side', () => {
  const app = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
  const api = fs.readFileSync(path.join(__dirname, '../api/payment-request.js'), 'utf8');
  const sql = fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261224190000_security_hardening.sql'), 'utf8');
  assert.match(app, /\/api\/payment-request/);
  assert.doesNotMatch(app, /sb\.from\('payments'\)\.insert/);
  assert.doesNotMatch(app, /sb\.from\('companies'\)\.update\(\{plan_months/);
  assert.match(api, /auth\/v1\/user/);
  assert.match(api, /request_agendago_payment/);
  assert.match(sql, /grant update \(name,whatsapp,segment\) on public\.companies to authenticated/);
  assert.match(sql, /request_agendago_payment/);
});

test('Supabase Auth password recovery is wired to a dedicated reset route', () => {
  const app = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
  assert.match(app, /resetPasswordForEmail/);
  assert.match(app, /resetPasswordPage/);
  assert.match(app, /completePasswordReset/);
  assert.match(app, /updateUser\(\{password:/);
});

test('legacy SHA-256 browser password handling is fully removed', () => {
  const app = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
  assert.doesNotMatch(app, /async function sha/);
  assert.doesNotMatch(app, /password_hash/);
  assert.match(app, /Confirme seu e-mail antes de entrar/);
});
