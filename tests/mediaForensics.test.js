const test = require('node:test');
const assert = require('node:assert/strict');

const {
  detectMediaFormat,
  parseIso6709,
  inspectMediaMetadata,
  scrubMediaMetadata
} = require('../src/core/mediaForensics');
const { createDemoMp4Sample, createDemoWavSample } = require('../src/core/sampleGenerator');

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

function encodeSynchsafe(len) {
  return new Uint8Array([
    (len >> 21) & 0x7f,
    (len >> 14) & 0x7f,
    (len >> 7) & 0x7f,
    len & 0x7f
  ]);
}

function makeId3v2TextFrame(frameId, text) {
  const enc = new TextEncoder();
  const strBytes = enc.encode(text);
  const payload = concatBytes([new Uint8Array([3]), strBytes]); // UTF-8 encoding byte = 3
  const header = new Uint8Array(10);
  header.set(enc.encode(frameId), 0);
  new DataView(header.buffer).setUint32(4, payload.length, false);
  return concatBytes([header, payload]);
}

test('parses ISO-6709 GPS strings cleanly', () => {
  assert.deepEqual(parseIso6709('+37.7749-122.4194+012.0/'), { lat: 37.7749, lon: -122.4194 });
  assert.deepEqual(parseIso6709('-33.8688+151.2093/'), { lat: -33.8688, lon: 151.2093 });
  assert.equal(parseIso6709('+95.0+0.0'), null);
  assert.equal(parseIso6709('not-a-coord'), null);
});

test('inspects and scrubs MP4 udta GPS box and Mac timestamps without altering offset stability', () => {
  const sample = createDemoMp4Sample();
  assert.equal(detectMediaFormat(sample.bytes), 'mp4');

  const before = inspectMediaMetadata(sample.bytes);
  assert.equal(before.format, 'mp4');
  assert.equal(before.riskLevel, 'high');
  assert.ok(before.gpsCoordinates);
  assert.ok(Math.abs(before.gpsCoordinates.lat - 28.6139) < 0.001);
  assert.ok(Math.abs(before.gpsCoordinates.lon - 77.209) < 0.001);
  assert.ok(before.tags.some((t) => t.key.includes('GPS') || t.key === 'udta'));
  assert.ok(before.tags.some((t) => t.key.includes('Creation')));

  const scrub = scrubMediaMetadata(sample.bytes);
  assert.equal(scrub.bytes.length, sample.bytes.length); // in-place free box replacement keeps stco offsets intact
  assert.equal(scrub.reportAfter.riskLevel, 'clean');
  assert.equal(scrub.reportAfter.gpsCoordinates, null);
  assert.equal(scrub.reportAfter.tags.length, 0);
  assert.ok(scrub.strippedBytes > 0);
  assert.ok(scrub.reportAfter.byteMap.some((s) => s.label === 'free' || s.label === 'mdat'));
});

test('inspects and strips RIFF WAV LIST/INFO metadata while preserving RIFF size and audio data', () => {
  const sample = createDemoWavSample();
  assert.equal(detectMediaFormat(sample.bytes), 'wav');

  const before = inspectMediaMetadata(sample.bytes);
  assert.equal(before.format, 'wav');
  assert.ok(before.tags.some((t) => t.key === 'Artist' || t.key === 'LIST'));
  assert.ok(before.tags.length >= 2);

  const scrub = scrubMediaMetadata(sample.bytes);
  assert.equal(scrub.reportAfter.tags.length, 0);
  assert.equal(scrub.reportAfter.riskLevel, 'clean');
  assert.ok(scrub.bytes.length < sample.bytes.length);
  const riffSize = new DataView(scrub.bytes.buffer).getUint32(4, true);
  assert.equal(riffSize, scrub.bytes.length - 8);
});

test('inspects and strips ID3v2 and ID3v1 tags from MP3 bytes while preserving MPEG frames', () => {
  const frames = concatBytes([
    makeId3v2TextFrame('TIT2', 'Confidential Recording'),
    makeId3v2TextFrame('TPE1', 'FieldAgent-09')
  ]);
  const id3Header = new Uint8Array(10);
  id3Header.set(new TextEncoder().encode('ID3'), 0);
  id3Header[3] = 3; // ID3v2.3
  id3Header.set(encodeSynchsafe(frames.length), 6);

  const mpegAudio = new Uint8Array(256);
  mpegAudio[0] = 0xff;
  mpegAudio[1] = 0xfb;
  mpegAudio[2] = 0x90;
  for (let i = 3; i < mpegAudio.length; i++) mpegAudio[i] = i & 0xff;

  const id3v1 = new Uint8Array(128);
  id3v1.set(new TextEncoder().encode('TAG'), 0);
  id3v1.set(new TextEncoder().encode('Legacy Title'), 3);
  id3v1.set(new TextEncoder().encode('Legacy Artist'), 33);

  const mp3 = concatBytes([id3Header, frames, mpegAudio, id3v1]);
  assert.equal(detectMediaFormat(mp3), 'mp3');

  const before = inspectMediaMetadata(mp3);
  assert.equal(before.format, 'mp3');
  assert.ok(before.tags.some((t) => t.key === 'TIT2' && t.value.includes('Confidential')));
  assert.ok(before.tags.some((t) => t.key === 'TPE1' && t.value.includes('FieldAgent')));
  assert.ok(before.tags.some((t) => t.source === 'ID3v1' && t.key === 'Artist'));

  const scrub = scrubMediaMetadata(mp3);
  assert.equal(scrub.bytes.length, mpegAudio.length);
  assert.deepEqual(Array.from(scrub.bytes), Array.from(mpegAudio));
  assert.equal(scrub.reportAfter.tags.length, 0);
  assert.equal(scrub.reportAfter.riskLevel, 'clean');
});

test('zeroes MP4 root-level meta/udta boxes and payload bytes cleanly (no cleartext remnants)', () => {
  const enc = new TextEncoder();
  function box(type, payload) {
    const out = new Uint8Array(8 + payload.length);
    new DataView(out.buffer).setUint32(0, out.length, false);
    out.set(enc.encode(type), 4);
    out.set(payload, 8);
    return out;
  }

  const ftyp = box('ftyp', enc.encode('isom\x00\x00\x02\x00isom'));
  const mdat = box('mdat', new Uint8Array(32).fill(0xaa));
  const secretStr = 'SECRET_CAMERA_SERIAL_9981';
  const rootMeta = box('meta', enc.encode(`\x00\x00\x00\x00${secretStr}`));
  const sample = concatBytes([ftyp, mdat, rootMeta]);

  const scrubbed = scrubMediaMetadata(sample);
  assert.equal(scrubbed.bytes.length, sample.length);
  const metaStart = ftyp.length + mdat.length;
  // Box header converts to 'free' and payload becomes 0x00 filled
  assert.equal(new TextDecoder().decode(scrubbed.bytes.subarray(metaStart + 4, metaStart + 8)), 'free');
  const clearedPayload = scrubbed.bytes.subarray(metaStart + 8, sample.length);
  assert.ok(clearedPayload.every((b) => b === 0));
  assert.equal(new TextDecoder('latin1').decode(scrubbed.bytes).includes(secretStr), false);
});
