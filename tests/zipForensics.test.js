const test = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');

const { crc32 } = require('../src/core/crc32');
const { inflateRaw } = require('../src/core/inflate');
const {
  isZipBytes,
  parseZipEntries,
  inspectZipOrOffice,
  scrubZipOrOffice,
  createDemoDocxSample
} = require('../src/core/zipForensics');
const { buildSampleExifPayload } = require('../src/core/sampleGenerator');

function buildDeflateZipFixture(entries) {
  const enc = new TextEncoder();
  const localParts = [];
  const cdParts = [];
  let offset = 0;

  for (const e of entries) {
    const nameBytes = enc.encode(e.name);
    const raw = typeof e.data === 'string' ? enc.encode(e.data) : e.data;
    const comp = zlib.deflateRawSync(raw);
    const crc = crc32(raw) >>> 0;

    const lfh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lfh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 8, true); // DEFLATE
    lv.setUint32(14, crc, true);
    lv.setUint32(18, comp.length, true);
    lv.setUint32(22, raw.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lfh.set(nameBytes, 30);

    const cdh = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cdh.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 8, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, comp.length, true);
    cv.setUint32(24, raw.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    cdh.set(nameBytes, 46);

    localParts.push(lfh, comp);
    cdParts.push(cdh);
    offset += lfh.length + comp.length;
  }

  const cdSize = cdParts.reduce((a, b) => a + b.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);

  const all = [...localParts, ...cdParts, eocd];
  const out = new Uint8Array(all.reduce((a, b) => a + b.length, 0));
  let pos = 0;
  all.forEach((p) => {
    out.set(p, pos);
    pos += p.length;
  });
  return out;
}

test('inflateRaw decompresses dynamic and fixed Huffman streams produced by zlib cleanly', () => {
  const repetitive = new TextEncoder().encode(
    Array.from({ length: 120 }, (_, i) => `Row-${i}: confidential internal telemetry record alpha-beta-gamma\n`).join('')
  );
  const compressed = new Uint8Array(zlib.deflateRawSync(repetitive));
  const roundTrip = inflateRaw(compressed, { expectedSize: repetitive.length });
  assert.deepEqual(Array.from(roundTrip), Array.from(repetitive));

  // Uncompressed/incompressible high-entropy buffer (triggers stored or dense dynamic Huffman)
  const rngBytes = new Uint8Array(640);
  for (let i = 0; i < rngBytes.length; i++) rngBytes[i] = (i * 137 + 43) & 0xff;
  const compRng = new Uint8Array(zlib.deflateRawSync(rngBytes));
  const decRng = inflateRaw(compRng);
  assert.deepEqual(Array.from(decRng), Array.from(rngBytes));
});

test('parseZipEntries parses compressed (DEFLATE) ZIP archives and verifies CRC-32', () => {
  const archive = buildDeflateZipFixture([
    { name: 'notes/secret.txt', data: 'Hidden API token notes inside deflated zip entry.' },
    { name: 'docProps/core.xml', data: '<cp:coreProperties xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:creator>DeflateUser</dc:creator></cp:coreProperties>' }
  ]);
  assert.equal(isZipBytes(archive), true);

  const parsed = parseZipEntries(archive);
  assert.equal(parsed.entries.length, 2);
  assert.equal(parsed.entries[0].method, 8);
  assert.equal(parsed.entries[0].crcValid, true);
  assert.ok(new TextDecoder().decode(parsed.entries[0].data).includes('Hidden API token'));

  const inspected = inspectZipOrOffice(archive);
  assert.ok(inspected.tags.some((t) => t.value === 'DeflateUser'));
});

test('inspects and scrubs confidential .docx OOXML metadata, comments, .rels tracker, and nested EXIF GPS photo cleanly', () => {
  const sample = createDemoDocxSample(buildSampleExifPayload());
  assert.equal(isZipBytes(sample.bytes), true);

  const before = inspectZipOrOffice(sample.bytes);
  assert.equal(before.format, 'docx');
  assert.equal(before.riskLevel, 'high');
  assert.ok(before.gpsCoordinates);
  assert.ok(before.tags.some((t) => t.key === 'Creator / Author' && t.value.includes('Aditya Singh')));
  assert.ok(before.tags.some((t) => t.key === 'Company Organization' && t.value.includes('Apex Internal')));
  assert.ok(before.tags.some((t) => t.category === 'Comments'));
  assert.ok(before.tags.some((t) => t.category === 'External Beacon'));
  assert.ok(before.tags.some((t) => t.category === 'Tracked Changes'));
  assert.ok(before.nestedFindingsCount > 0);

  const scrub = scrubZipOrOffice(sample.bytes);
  assert.equal(scrub.format, 'docx');
  assert.ok(scrub.removedCount >= 10);
  assert.equal(scrub.reportAfter.tags.length, 0);
  assert.equal(scrub.reportAfter.riskLevel, 'clean');
  assert.equal(scrub.reportAfter.gpsCoordinates, null);
  assert.equal(scrub.reportAfter.entries.some((e) => e.name.includes('comments.xml')), false);
});
