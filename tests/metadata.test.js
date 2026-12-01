const test = require('node:test');
const assert = require('node:assert/strict');

const { crc32Pair } = require('../src/core/crc32');
const {
  detectFormat,
  parseTiffExif,
  inspectImageMetadata,
  scrubImageMetadata,
  injectPngTextChunks,
  injectJpegApp1,
  sha256Hex
} = require('../src/core/metadata');
const { buildSampleExifPayload } = require('../src/core/sampleGenerator');

function concatBytes(parts) {
  let len = 0;
  for (const p of parts) len += p.length;
  const out = new Uint8Array(len);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

function makeMinimalJpeg(width = 640, height = 480) {
  const soi = new Uint8Array([0xff, 0xd8]);
  // APP0 JFIF
  const app0 = new Uint8Array([
    0xff, 0xe0, 0x00, 0x10,
    0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00
  ]);
  // SOF0
  const sof0 = new Uint8Array([
    0xff, 0xc0, 0x00, 0x0b, 0x08,
    (height >> 8) & 0xff, height & 0xff,
    (width >> 8) & 0xff, width & 0xff,
    0x01, 0x01, 0x11, 0x00
  ]);
  // SOS + dummy entropy bytes (with stuffed FF 00) + EOI
  const sos = new Uint8Array([0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0xaa, 0xff, 0x00, 0xbb]);
  const eoi = new Uint8Array([0xff, 0xd9]);
  return concatBytes([soi, app0, sof0, sos, eoi]);
}

function makePngChunk(typeStr, data) {
  const enc = new TextEncoder();
  const typeBytes = enc.encode(typeStr);
  const chunk = new Uint8Array(12 + data.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length, false);
  chunk.set(typeBytes, 4);
  chunk.set(data, 8);
  view.setUint32(8 + data.length, crc32Pair(typeBytes, data), false);
  return chunk;
}

function makeMinimalPng(width = 800, height = 600) {
  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdrData = new Uint8Array(13);
  const v = new DataView(ihdrData.buffer);
  v.setUint32(0, width, false);
  v.setUint32(4, height, false);
  ihdrData[8] = 8;
  ihdrData[9] = 2;
  const srgb = makePngChunk('sRGB', new Uint8Array([0]));
  const timeData = new Uint8Array(7);
  new DataView(timeData.buffer).setUint16(0, 2026, false);
  timeData[2] = 11;
  timeData[3] = 30;
  timeData[4] = 15;
  timeData[5] = 45;
  timeData[6] = 12;
  const tIME = makePngChunk('tIME', timeData);
  const idat = makePngChunk('IDAT', new Uint8Array([0x78, 0x9c, 0x63, 0x00, 0x00, 0x00, 0x02, 0x00, 0x01]));
  const iend = makePngChunk('IEND', new Uint8Array(0));
  return concatBytes([sig, makePngChunk('IHDR', ihdrData), srgb, tIME, idat, iend]);
}

function makeMinimalWebpWithExif(width = 320, height = 240, exifTiffBytes) {
  const enc = new TextEncoder();
  function chunk(fourCC, data) {
    const pad = data.length & 1;
    const out = new Uint8Array(8 + data.length + pad);
    out.set(enc.encode(fourCC), 0);
    new DataView(out.buffer).setUint32(4, data.length, true);
    out.set(data, 8);
    return out;
  }

  const vp8xData = new Uint8Array(10);
  vp8xData[0] = 0x08 | 0x04; // EXIF + XMP flags
  const wMinus1 = width - 1;
  const hMinus1 = height - 1;
  vp8xData[4] = wMinus1 & 0xff;
  vp8xData[5] = (wMinus1 >> 8) & 0xff;
  vp8xData[6] = (wMinus1 >> 16) & 0xff;
  vp8xData[7] = hMinus1 & 0xff;
  vp8xData[8] = (hMinus1 >> 8) & 0xff;
  vp8xData[9] = (hMinus1 >> 16) & 0xff;

  const vp8x = chunk('VP8X', vp8xData);
  const vp8 = chunk('VP8 ', new Uint8Array([0x00, 0x01, 0x02, 0x03]));
  const exif = chunk('EXIF', exifTiffBytes);
  const xmp = chunk('XMP ', enc.encode('<x:xmpmeta><dc:creator><rdf:Seq><rdf:li>TestUser</rdf:li></rdf:Seq></dc:creator></x:xmpmeta>'));

  const body = concatBytes([vp8x, vp8, exif, xmp]);
  const out = new Uint8Array(12 + body.length);
  out.set(enc.encode('RIFF'), 0);
  new DataView(out.buffer).setUint32(4, 4 + body.length, true);
  out.set(enc.encode('WEBP'), 8);
  out.set(body, 12);
  return out;
}

test('detects JPEG, PNG, and WebP formats accurately', () => {
  assert.equal(detectFormat(makeMinimalJpeg()), 'jpeg');
  assert.equal(detectFormat(makeMinimalPng()), 'png');
  assert.equal(detectFormat(makeMinimalWebpWithExif(100, 100, new Uint8Array(8))), 'webp');
  assert.equal(detectFormat(new Uint8Array([1, 2, 3, 4])), 'unknown');
});

test('extracts EXIF, GPS decimal coordinates, XMP, and JPEG comments then scrubs losslessly', () => {
  const baseJpeg = makeMinimalJpeg(1200, 800);
  const exifPayload = buildSampleExifPayload();
  let jpeg = injectJpegApp1(baseJpeg, exifPayload);

  // Also inject a JPEG COM segment + ICC APP2 segment to verify ICC preservation vs privacy removal
  const enc = new TextEncoder();
  const commentText = enc.encode('Captured on staging server');
  const comSeg = new Uint8Array(4 + commentText.length);
  comSeg[0] = 0xff;
  comSeg[1] = 0xfe;
  comSeg[2] = ((commentText.length + 2) >> 8) & 0xff;
  comSeg[3] = (commentText.length + 2) & 0xff;
  comSeg.set(commentText, 4);

  const iccPayload = enc.encode('ICC_PROFILE\0\x01\x01demo');
  const iccSeg = new Uint8Array(4 + iccPayload.length);
  iccSeg[0] = 0xff;
  iccSeg[1] = 0xe2;
  iccSeg[2] = ((iccPayload.length + 2) >> 8) & 0xff;
  iccSeg[3] = (iccPayload.length + 2) & 0xff;
  iccSeg.set(iccPayload, 4);

  jpeg = concatBytes([jpeg.subarray(0, 2), comSeg, iccSeg, jpeg.subarray(2)]);

  const report = inspectImageMetadata(jpeg);
  assert.equal(report.format, 'jpeg');
  assert.equal(report.width, 1200);
  assert.equal(report.height, 800);
  assert.equal(report.riskLevel, 'high');
  assert.ok(report.gpsCoordinates);
  assert.ok(Math.abs(report.gpsCoordinates.lat - 28.613939) < 0.0001);
  assert.ok(Math.abs(report.gpsCoordinates.lon - 77.209022) < 0.0001);
  assert.ok(report.tags.some((t) => t.key === 'Make' && t.value === 'Leica Camera AG'));
  assert.ok(report.tags.some((t) => t.key === 'JPEG Comment' && t.value === 'Captured on staging server'));

  // Scrub preserving ICC profile
  const scrubbedKeepIcc = scrubImageMetadata(jpeg, { preserveColorProfile: true });
  assert.equal(scrubbedKeepIcc.reportAfter.tags.length, 0);
  assert.equal(scrubbedKeepIcc.reportAfter.metadataByteCount, 0);
  assert.equal(scrubbedKeepIcc.reportAfter.riskLevel, 'clean');
  assert.equal(scrubbedKeepIcc.reportAfter.width, 1200);
  assert.equal(scrubbedKeepIcc.reportAfter.height, 800);
  assert.ok(scrubbedKeepIcc.bytes.length > baseJpeg.length); // ICC kept

  // Scrub removing ICC profile too -> matches original base JPEG byte-for-byte
  const scrubbedAll = scrubImageMetadata(jpeg, { preserveColorProfile: false });
  assert.deepEqual(scrubbedAll.bytes, baseJpeg);
});

test('parses little-endian TIFF EXIF blocks cleanly', () => {
  // Construct minimal 'II' little-endian TIFF with Make="Nikon"
  const buf = new Uint8Array(40);
  const view = new DataView(buf.buffer);
  buf[0] = 0x49; // 'I'
  buf[1] = 0x49; // 'I'
  view.setUint16(2, 42, true);
  view.setUint32(4, 8, true); // IFD0 at 8
  view.setUint16(8, 1, true); // 1 entry
  view.setUint16(10, 0x010f, true); // Make
  view.setUint16(12, 2, true); // ASCII
  view.setUint32(14, 6, true); // "Nikon\0"
  view.setUint32(18, 26, true); // offset 26
  buf.set(new TextEncoder().encode('Nikon\0'), 26);

  const parsed = parseTiffExif(buf);
  assert.equal(parsed.tags.length, 1);
  assert.equal(parsed.tags[0].key, 'Make');
  assert.equal(parsed.tags[0].value, 'Nikon');
});

test('inspects and losslessly scrubs PNG tEXt and tIME chunks while preserving sRGB and IDAT', () => {
  const basePng = makeMinimalPng(1024, 512);
  const taggedPng = injectPngTextChunks(basePng, [
    ['Author', 'Alice'],
    ['WorkspacePath', '/home/alice/secret']
  ]);

  const before = inspectImageMetadata(taggedPng);
  assert.equal(before.format, 'png');
  assert.equal(before.width, 1024);
  assert.equal(before.height, 512);
  assert.equal(before.riskLevel, 'high');
  assert.equal(before.tags.length, 3); // Author, WorkspacePath, tIME

  const res = scrubImageMetadata(taggedPng, { preserveColorProfile: true });
  assert.equal(res.reportAfter.tags.length, 0);
  assert.equal(res.reportAfter.riskLevel, 'clean');
  assert.equal(res.reportAfter.width, 1024);
  assert.equal(res.reportAfter.height, 512);
  assert.ok(res.strippedBytes > 40);
});

test('inspects and scrubs WebP EXIF and XMP chunks and clears VP8X feature flags', () => {
  const exifPayload = buildSampleExifPayload();
  const webp = makeMinimalWebpWithExif(320, 240, exifPayload);

  const before = inspectImageMetadata(webp);
  assert.equal(before.format, 'webp');
  assert.equal(before.width, 320);
  assert.equal(before.height, 240);
  assert.ok(before.gpsCoordinates);
  assert.ok(before.tags.some((t) => t.key === 'XMP Creator' && t.value === 'TestUser'));

  const res = scrubImageMetadata(webp, { preserveColorProfile: true });
  assert.equal(res.reportAfter.tags.length, 0);
  assert.equal(res.reportAfter.riskLevel, 'clean');
  assert.equal(res.reportAfter.width, 320);
  assert.equal(res.reportAfter.height, 240);
  // Check RIFF file size header matches actual bytes - 8
  const riffSize = new DataView(res.bytes.buffer).getUint32(4, true);
  assert.equal(riffSize, res.bytes.length - 8);
  // Check VP8X flags cleared EXIF (0x08) and XMP (0x04)
  assert.equal(res.bytes[20] & 0x0c, 0);
});

test('populates binary byteMap segments, rawXmp, and SHA-256 fingerprint', async () => {
  const basePng = makeMinimalPng(640, 480);
  const tagged = injectPngTextChunks(basePng, [['Author', 'Tester']]);
  const rep = inspectImageMetadata(tagged);
  assert.ok(Array.isArray(rep.byteMap) && rep.byteMap.length >= 4);
  assert.ok(rep.byteMap.some((s) => s.label === 'tEXt' && s.kind === 'privacy'));
  assert.ok(rep.byteMap.some((s) => s.label === 'IDAT' && s.kind === 'image'));

  const hash = await sha256Hex(tagged);
  assert.equal(hash.length, 64);
  assert.match(hash, /^[0-9a-f]{64}$/);
});

test('detects and strips trailing EOF payload bytes appended after JPEG EOI and PNG IEND', () => {
  const secretPayload = new TextEncoder().encode('HIDDEN_STEG_PAYLOAD_42_SECRET_DATA');
  const jpegWithTrailer = concatBytes([makeMinimalJpeg(640, 480), secretPayload]);
  const jBefore = inspectImageMetadata(jpegWithTrailer);
  assert.equal(jBefore.trailingBytes, secretPayload.length);
  assert.ok(jBefore.tags.some((t) => t.category === 'Hidden Payload' && t.risk === 'high'));
  assert.ok(jBefore.byteMap.some((s) => s.label === 'Trailing EOF' && s.kind === 'privacy'));

  const jScrub = scrubImageMetadata(jpegWithTrailer);
  assert.equal(jScrub.reportAfter.trailingBytes, 0);
  assert.equal(jScrub.reportAfter.tags.length, 0);
  assert.equal(jScrub.bytes.length, jpegWithTrailer.length - secretPayload.length);

  const pngWithTrailer = concatBytes([makeMinimalPng(640, 480), secretPayload]);
  const pBefore = inspectImageMetadata(pngWithTrailer);
  assert.equal(pBefore.trailingBytes, secretPayload.length);
  assert.ok(pBefore.tags.some((t) => t.category === 'Hidden Payload'));

  const pScrub = scrubImageMetadata(pngWithTrailer, { preserveColorProfile: true });
  assert.equal(pScrub.reportAfter.trailingBytes, 0);
});
