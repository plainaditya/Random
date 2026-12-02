const test = require('node:test');
const assert = require('node:assert/strict');

const {
  extractBitPlaneRgba,
  computeErrorLevelRgba,
  computeRgbHistogram,
  applyLsbWashRgba,
  computeForensicThreatScore
} = require('../src/core/pixelForensics');
const { computeImageQualityMetrics } = require('../src/core/stegAnalyzer');
const { parseWavPcm, computeWaveformPeaks, redactWavTimeRanges } = require('../src/core/audioForensics');
const { inspectMediaMetadata } = require('../src/core/mediaForensics');
const {
  encryptToEnvelope,
  decryptFromEnvelope,
  buildSelfDecryptingHtmlEnvelope
} = require('../src/core/cryptoVault');
const { sha256Hex } = require('../src/core/metadata');
const { detectBarcodeCandidates } = require('../src/core/autoDetect');
const { summarizeBinaryDiff } = require('../src/core/hexInspector');
const { auditRedactionCoverage } = require('../src/core/redactor');
const { createDemoWavSample } = require('../src/core/sampleGenerator');

test('pixelForensics extracts bits 0..7, computes ELA edge map, histogram, LSB wash (>45 dB PSNR), and threat score', () => {
  const rgba = new Uint8ClampedArray(32 * 32 * 4);
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const i = (y * 32 + x) * 4;
      rgba[i] = x >= 16 ? 220 : 20;
      rgba[i + 1] = 101;
      rgba[i + 2] = 64;
      rgba[i + 3] = 255;
    }
  }

  const bit0 = extractBitPlaneRgba(rgba, 0, 'g');
  assert.equal(bit0[0], 255); // 101 & 1 === 1

  const ela = computeErrorLevelRgba(rgba, 32, 32, 10);
  // Splice boundary x=16 has high Laplacian delta; uniform center x=4 has 0
  assert.equal(ela[(16 * 32 + 4) * 4], 0);
  assert.ok(ela[(16 * 32 + 16) * 4] > 200);

  const hist = computeRgbHistogram(rgba);
  assert.equal(hist.totalPixels, 32 * 32);
  assert.ok(hist.r[220] > 0 && hist.r[20] > 0);

  const washed = applyLsbWashRgba(rgba, 1);
  const metrics = computeImageQualityMetrics(rgba, washed);
  assert.ok(metrics.psnrDb > 45);

  const posture = computeForensicThreatScore(
    {
      gpsCoordinates: { lat: 28.6, lon: 77.2 },
      tags: [{ category: 'Identity', risk: 'high' }, { category: 'XSS', risk: 'high' }]
    },
    { stegReport: { verdict: 'payload_detected' }, unicodeCount: 2 }
  );
  assert.ok(posture.score >= 50);
  assert.equal(posture.grade, 'F CRITICAL');
});

test('audioForensics parses WAV PCM peaks and redacts time intervals with silence or 1 kHz beep while stripping RIFF metadata', () => {
  const demoWav = createDemoWavSample();
  assert.ok(inspectMediaMetadata(demoWav.bytes).tags.length >= 2);

  const pcm = parseWavPcm(demoWav.bytes);
  assert.equal(pcm.fmt.sampleRate, 8000);
  assert.ok(pcm.durationSec > 1.4 && pcm.durationSec < 1.6);

  const peaks = computeWaveformPeaks(pcm.monoSamples, 60);
  assert.equal(peaks.length, 60);

  const silenced = redactWavTimeRanges(demoWav.bytes, [{ startSec: 0.2, endSec: 0.5 }], { mode: 'silence' });
  assert.ok(silenced.redactedSeconds >= 0.29);
  assert.equal(inspectMediaMetadata(silenced.bytes).tags.length, 0);

  const pcmAfter = parseWavPcm(silenced.bytes);
  // Midpoint sample at t = 0.35s (frame 2800) must be exact silence 0
  assert.equal(pcmAfter.monoSamples[2800], 0);

  const beeped = redactWavTimeRanges(demoWav.bytes, [{ startSec: 0.2, endSec: 0.5 }], { mode: 'beep' });
  const pcmBeep = parseWavPcm(beeped.bytes);
  assert.ok(Math.abs(pcmBeep.monoSamples[2803]) > 0.01);
});

test('cryptoVault performs PBKDF2-SHA256 + AES-256-GCM encryption/decryption and builds standalone offline HTML unlock package', async () => {
  const secretBytes = new TextEncoder().encode('TOP_SECRET_SANITIZED_PAYLOAD_2026');
  const enc = await encryptToEnvelope(secretBytes, 'NullTrace-Strong-Pass!', {
    fileName: 'clean-doc.txt',
    mime: 'text/plain',
    iterations: 10000 // fast iterations for unit test; UI uses 250,000
  });
  assert.equal(enc.envelope.format, 'nulltrace-aes256gcm');

  const dec = await decryptFromEnvelope(enc.jsonStr, 'NullTrace-Strong-Pass!');
  assert.equal(dec.fileName, 'clean-doc.txt');
  assert.deepEqual(Array.from(dec.bytes), Array.from(secretBytes));

  await assert.rejects(() => decryptFromEnvelope(enc.envelope, 'wrong-password'), /Decryption failed/);

  const html = buildSelfDecryptingHtmlEnvelope(enc.envelope, '<script>xss</script>');
  assert.equal(html.includes('<script>xss</script>'), false);
  assert.ok(html.includes('NullTrace AES-256-GCM Package'));
  assert.ok(html.includes('PBKDF2-SHA256'));
});

test('detects 1D barcodes, summarizes binary diffs, checks pure-JS SHA-256 vector, and audits pixel redaction coverage', async () => {
  // Known NIST SHA-256 check vector ("abc")
  const abcHash = await sha256Hex(new TextEncoder().encode('abc'));
  assert.equal(abcHash, 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');

  // Synthetic 1D barcode strip (dense black/white alternating vertical bars)
  const w = 220;
  const h = 100;
  const rgba = new Uint8ClampedArray(w * h * 4).fill(250);
  for (let y = 30; y <= 65; y++) {
    for (let x = 40; x <= 170; x++) {
      const dark = Math.floor((x - 40) / 3) % 2 === 0;
      const v = dark ? 15 : 248;
      const i = (y * w + x) * 4;
      rgba[i] = v;
      rgba[i + 1] = v;
      rgba[i + 2] = v;
    }
  }
  const barcodes = detectBarcodeCandidates(rgba, w, h);
  assert.ok(barcodes.some((b) => b.kind === 'barcode' && b.x <= 50 && b.width >= 80));

  const before = new Uint8Array([1, 2, 3, 4, 5, 6]);
  const after = new Uint8Array([1, 9, 9, 4]);
  const diff = summarizeBinaryDiff(before, after, null);
  assert.equal(diff.removedBytes, 2);
  assert.equal(diff.inPlaceOverwriteCount, 1);
  assert.equal(diff.changedSpans[0].start, 1);

  const clean = new Uint8ClampedArray(rgba);
  for (let y = 30; y <= 65; y++) {
    for (let x = 40; x <= 170; x++) {
      const i = (y * w + x) * 4;
      clean[i] = 0;
      clean[i + 1] = 0;
      clean[i + 2] = 0;
    }
  }
  const cov = auditRedactionCoverage(rgba, clean, w, h, [{ id: 1, type: 'solid', x: 40, y: 30, width: 130, height: 35 }]);
  assert.equal(cov.length, 1);
  assert.ok(cov[0].alteredRatio > 0.9);
});
