const test = require('node:test');
const assert = require('node:assert/strict');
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
