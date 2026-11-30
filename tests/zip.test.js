const test = require('node:test');
const assert = require('node:assert/strict');

const { crc32 } = require('../src/core/crc32');
const { createZipArchive } = require('../src/core/zip');

test('computes standard IEEE 802.3 CRC-32 check vector', () => {
  const sample = new TextEncoder().encode('123456789');
  assert.equal(crc32(sample), 0xcbf43926);
});

test('creates valid STORE ZIP archive with duplicate name deduplication', () => {
  const enc = new TextEncoder();
  const f1 = enc.encode('hello world');
  const f2 = enc.encode('second payload');

  const zip = createZipArchive([
    { name: 'photo.jpg', data: f1 },
    { name: 'photo.jpg', data: f2 }
  ]);

  const view = new DataView(zip.buffer);
  // First local header signature PK\x03\x04
  assert.equal(view.getUint32(0, true), 0x04034b50);

  // Locate EOCD at tail
  const eocdOffset = zip.length - 22;
  assert.equal(view.getUint32(eocdOffset, true), 0x06054b50);
  assert.equal(view.getUint16(eocdOffset + 8, true), 2);
  assert.equal(view.getUint16(eocdOffset + 10, true), 2);

  // Verify central directory contains deduplicated 'photo (2).jpg'
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const cdText = new TextDecoder().decode(zip.subarray(cdOffset, eocdOffset));
  assert.ok(cdText.includes('photo.jpg'));
  assert.ok(cdText.includes('photo (2).jpg'));
});
