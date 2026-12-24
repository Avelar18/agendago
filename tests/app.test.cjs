const test = require('node:test');
const assert = require('node:assert/strict');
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
