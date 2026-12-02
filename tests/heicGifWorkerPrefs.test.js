const test = require('node:test');
const assert = require('node:assert/strict');

const {
  detectFormat,
  inspectImageMetadata,
  scrubImageMetadata
} = require('../src/core/metadata');
const { buildSampleExifPayload } = require('../src/core/sampleGenerator');
const {
  detectHeifFamilyFormat,
  inspectHeicMetadata,
  scrubHeicMetadata,
  createDemoHeicSample
} = require('../src/core/heicForensics');
const { DEFAULT_PREFS, loadPrefs, savePrefs, resolveTheme } = require('../src/core/prefs');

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

test('detects HEIC/HEIF/AVIF, extracts GPS/EXIF, and scrubs EXIF in-place without corrupting pixel payload', () => {
  const sample = createDemoHeicSample(buildSampleExifPayload());
  assert.equal(detectHeifFamilyFormat(sample.bytes), 'heic');

  const before = inspectHeicMetadata(sample.bytes);
  assert.equal(before.format, 'heic');
  assert.equal(before.riskLevel, 'high');
  assert.ok(before.gpsCoordinates);
  assert.ok(before.tags.some((t) => t.value.includes('Leica')));

  const scrub = scrubHeicMetadata(sample.bytes);
  assert.equal(scrub.bytes.length, sample.bytes.length);
  assert.equal(scrub.reportAfter.tags.length, 0);
  assert.equal(scrub.reportAfter.gpsCoordinates, null);
  assert.equal(scrub.reportAfter.riskLevel, 'clean');

  // Verify the Exif\0\0 segment is zeroed while trailing 128-byte HEVC mdat payload remains untouched
  const textAfter = new TextDecoder('latin1').decode(scrub.bytes);
  assert.equal(textAfter.includes('Leica'), false);
  assert.equal(textAfter.includes('Exif\x00\x00'), false);
  const pixelTail = scrub.bytes.subarray(scrub.bytes.length - 128);
  assert.ok(pixelTail.every((b) => b === 0x55));

  // Verify AVIF ftyp brand detection + embedded XMP scrub
  const enc = new TextEncoder();
  function isoBox(type, payload) {
    const out = new Uint8Array(8 + payload.length);
    new DataView(out.buffer).setUint32(0, out.length, false);
    out.set(enc.encode(type), 4);
    out.set(payload, 8);
    return out;
  }
  const avifFtyp = isoBox('ftyp', enc.encode('avif\x00\x00\x00\x00avifmif1'));
  const xmpXml = '<x:xmpmeta><rdf:RDF>Creator=SecretCam</rdf:RDF></x:xmpmeta>';
  const avifMeta = isoBox('meta', enc.encode(`\x00\x00\x00\x00${xmpXml}`));
  const avif = concatBytes([avifFtyp, avifMeta]);

  assert.equal(detectHeifFamilyFormat(avif), 'avif');
  const avifBefore = inspectHeicMetadata(avif);
  assert.ok(avifBefore.tags.some((t) => t.source === 'AVIF XMP'));
  const avifScrub = scrubHeicMetadata(avif);
  assert.equal(avifScrub.reportAfter.tags.length, 0);
  assert.equal(new TextDecoder('latin1').decode(avifScrub.bytes).includes('SecretCam'), false);
});

test('inspects animated GIF89a Comment & XMP blocks and strips them losslessly while keeping frames', () => {
  const enc = new TextEncoder();
  const header = enc.encode('GIF89a');
  const lsd = new Uint8Array([0x04, 0x00, 0x04, 0x00, 0x80, 0x00, 0x00]); // 4x4, 2-color GCT
  const gct = new Uint8Array([0, 0, 0, 255, 255, 255]);

  const commentText = enc.encode('Shot on InternalBuild-77');
  const commentExt = concatBytes([
    new Uint8Array([0x21, 0xfe, commentText.length]),
    commentText,
    new Uint8Array([0x00])
  ]);

  const appId = enc.encode('XMP DataXMP');
  const xmpPayload = enc.encode('<x:xmpmeta><xmp:CreatorTool>InternalBuild-Creator</xmp:CreatorTool></x:xmpmeta>');
  const xmpExt = concatBytes([
    new Uint8Array([0x21, 0xff, appId.length]),
    appId,
    new Uint8Array([xmpPayload.length]),
    xmpPayload,
    new Uint8Array([0x00])
  ]);

  const frameDesc = () =>
    new Uint8Array([0x2c, 0, 0, 0, 0, 4, 0, 4, 0, 0x00, 0x02, 0x02, 0x44, 0x01, 0x00]);
  const gif = concatBytes([header, lsd, gct, commentExt, xmpExt, frameDesc(), frameDesc(), new Uint8Array([0x3b])]);

  assert.equal(detectFormat(gif), 'gif');
  const before = inspectImageMetadata(gif);
  assert.equal(before.format, 'gif');
  assert.equal(before.animated, true);
  assert.equal(before.width, 4);
  assert.equal(before.height, 4);
  assert.ok(before.tags.some((t) => t.key === 'GIF Comment Extension' && t.value.includes('InternalBuild-77')));
  assert.ok(before.tags.some((t) => t.value.includes('InternalBuild-Creator') || t.key.includes('XMP')));

  const scrub = scrubImageMetadata(gif);
  assert.equal(scrub.reportAfter.tags.length, 0);
  assert.equal(scrub.reportAfter.animated, true);
  assert.equal(scrub.reportAfter.riskLevel, 'clean');
  assert.ok(scrub.bytes.length < gif.length);
  assert.equal(new TextDecoder('latin1').decode(scrub.bytes).includes('InternalBuild-77'), false);
});

test('inspects standalone TIFF headers and BMP signatures safely', () => {
  const payload = buildSampleExifPayload();
  const tiffOnly = payload.subarray(6); // strip 'Exif\0\0' prefix -> pure TIFF
  assert.equal(detectFormat(tiffOnly), 'tiff');
  const rep = inspectImageMetadata(tiffOnly);
  assert.equal(rep.format, 'tiff');
  assert.ok(rep.gpsCoordinates);
  assert.ok(rep.tags.some((t) => t.value.includes('Leica')));

  const bmp = new Uint8Array(26);
  bmp[0] = 0x42; // B
  bmp[1] = 0x4d; // M
  new DataView(bmp.buffer).setInt32(18, 128, true);
  new DataView(bmp.buffer).setInt32(22, 64, true);
  assert.equal(detectFormat(bmp), 'bmp');
  const bmpRep = inspectImageMetadata(bmp);
  assert.equal(bmpRep.width, 128);
  assert.equal(bmpRep.height, 64);
});

test('prefs gracefully fallback in Node without localStorage and support theme resolution', () => {
  assert.deepEqual(loadPrefs(), DEFAULT_PREFS);
  const updated = savePrefs({ theme: 'light', exportMime: 'image/webp' });
  assert.equal(updated.theme, 'light');
  assert.equal(updated.exportMime, 'image/webp');
  assert.equal(resolveTheme('light'), 'light');
  assert.equal(resolveTheme('dark'), 'dark');
  assert.equal(resolveTheme('auto'), 'dark');
});
