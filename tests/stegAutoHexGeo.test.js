const test = require('node:test');
const assert = require('node:assert/strict');

const {
  computeByteEntropy,
  extractLsbPlaneRgba,
  analyzeLsbSteganalysis,
  computeImageQualityMetrics
} = require('../src/core/stegAnalyzer');
const { detectQrFinderCandidates, scanTextRowCandidates } = require('../src/core/autoDetect');
const { formatHexDump, searchBinaryPattern } = require('../src/core/hexInspector');
const { haversineKm, findNearestCities, WORLD_CONTINENTS } = require('../src/core/geoGazetteer');
const { generateMarkdownReport, generateForensicHtmlReport } = require('../src/core/reportGenerator');

test('stegAnalyzer computes Shannon entropy, LSB plane RGBA, PoV verdict, and PSNR/MAE metrics', () => {
  const uniform = new Uint8Array(256);
  for (let i = 0; i < 256; i++) uniform[i] = i;
  assert.equal(computeByteEntropy(uniform), 8);
  assert.equal(computeByteEntropy(new Uint8Array(64).fill(0xaa)), 0);

  const rgba = new Uint8ClampedArray([
    101, 100, 101, 255, // bits: R=1, G=0, B=1
    100, 101, 100, 255  // bits: R=0, G=1, B=0
  ]);
  const lsbAll = extractLsbPlaneRgba(rgba, 'all');
  assert.deepEqual(Array.from(lsbAll), [255, 0, 255, 255, 0, 255, 0, 255]);
  const lsbR = extractLsbPlaneRgba(rgba, 'r');
  assert.deepEqual(Array.from(lsbR.subarray(0, 4)), [255, 255, 255, 255]);

  // EOF payload triggers payload verdict regardless of pixels
  const flatRgba = new Uint8ClampedArray(64 * 64 * 4).fill(120);
  const cleanSteg = analyzeLsbSteganalysis(flatRgba, 64, 64, 0);
  assert.equal(cleanSteg.verdict, 'clean');
  const eofSteg = analyzeLsbSteganalysis(flatRgba, 64, 64, 48);
  assert.equal(eofSteg.verdict, 'payload_detected');

  // Quality metrics
  const b = new Uint8ClampedArray(flatRgba);
  const eqMetrics = computeImageQualityMetrics(flatRgba, b);
  assert.equal(eqMetrics.changedPercent, 0);
  assert.equal(eqMetrics.mae, 0);

  for (let i = 0; i < 400; i += 4) {
    b[i] = 0;
    b[i + 1] = 0;
    b[i + 2] = 0;
  }
  const diffMetrics = computeImageQualityMetrics(flatRgba, b);
  assert.ok(diffMetrics.changedPercent > 2);
  assert.ok(diffMetrics.psnrDb > 0 && diffMetrics.psnrDb < 40);
});

test('autoDetect locates QR 1:1:3:1:1 finder matrices and high-contrast text token bands', () => {
  const w = 220;
  const h = 180;
  const rgba = new Uint8ClampedArray(w * h * 4);
  // White background
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = 248;
    rgba[i + 1] = 250;
    rgba[i + 2] = 252;
    rgba[i + 3] = 255;
  }

  function drawFinder(ox, oy, mod = 4) {
    for (let dy = 0; dy < 7; dy++) {
      for (let dx = 0; dx < 7; dx++) {
        const dark =
          dy === 0 ||
          dy === 6 ||
          dx === 0 ||
          dx === 6 ||
          (dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4);
        const val = dark ? 15 : 248;
        for (let py = 0; py < mod; py++) {
          for (let px = 0; px < mod; px++) {
            const idx = ((oy + dy * mod + py) * w + (ox + dx * mod + px)) * 4;
            rgba[idx] = val;
            rgba[idx + 1] = val;
            rgba[idx + 2] = val;
          }
        }
      }
    }
  }

  // Draw top-left, top-right, bottom-left QR finder squares
  drawFinder(20, 20, 4);
  drawFinder(72, 20, 4);
  drawFinder(20, 72, 4);

  const qrCands = detectQrFinderCandidates(rgba, w, h);
  assert.equal(qrCands.length, 1);
  assert.equal(qrCands[0].kind, 'qr');
  assert.ok(qrCands[0].x <= 35 && qrCands[0].width >= 60);

  // Add a dark text token row at y=140..158 on white background
  for (let y = 142; y <= 156; y++) {
    for (let x = 24; x <= 180; x++) {
      if ((x % 5) !== 0) {
        const idx = (y * w + x) * 4;
        rgba[idx] = 25;
        rgba[idx + 1] = 30;
        rgba[idx + 2] = 40;
      }
    }
  }
  const textCands = scanTextRowCandidates(rgba, w, h, { maxResults: 8 });
  assert.ok(Array.isArray(textCands));
  assert.ok(textCands.some((c) => c.kind === 'text' && c.y <= 150 && c.y + c.height >= 148));
});

test('hexInspector formats 16-byte tagged slices and locates ASCII and hex patterns', () => {
  const bytes = new TextEncoder().encode('HEAD----SECRET_KEY_123----TAIL');
  const byteMap = [
    { start: 0, end: 8, kind: 'safe', label: 'Header' },
    { start: 8, end: 22, kind: 'privacy', label: 'Secret' }
  ];
  const rows = formatHexDump(bytes, 0, 32, byteMap);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].offsetHex, '0x000000');
  assert.equal(rows[0].rowKind, 'privacy');
  assert.ok(rows[0].ascii.includes('SECRET'));

  assert.deepEqual(searchBinaryPattern(bytes, 'SECRET_KEY'), [8]);
  assert.deepEqual(searchBinaryPattern(bytes, '53 45 43'), [8]); // "SEC" in hex
});

test('geoGazetteer computes accurate Haversine distances and nearest offline cities', () => {
  assert.ok(WORLD_CONTINENTS.length >= 5);
  const zero = haversineKm(37.7749, -122.4194, 37.7749, -122.4194);
  assert.equal(zero, 0);

  const sfToLa = haversineKm(37.7749, -122.4194, 34.0522, -118.2437);
  assert.ok(sfToLa > 540 && sfToLa < 570);

  const nearestTokyo = findNearestCities(35.68, 139.65, 2);
  assert.equal(nearestTokyo[0].name, 'Tokyo');
  assert.ok(nearestTokyo[0].distanceKm < 10);
});

test('reportGenerator produces escaped HTML certificates and clean Markdown summaries', () => {
  const sampleData = {
    generatedAt: '2026-12-01T10:00:00Z',
    fileName: '<img src=x onerror=alert(1)>.jpg',
    format: 'jpeg',
    dimensions: '800×600 px',
    sourceSha256: 'a'.repeat(64),
    afterSha256: 'b'.repeat(64),
    sourceSize: '40 KB',
    afterSize: '32 KB',
    gpsText: '37.77490, -122.41940 (near San Francisco, US)',
    tags: [{ risk: 'high', category: 'GPS', key: 'Coordinates', value: '<script>evil()</script>' }],
    layers: [{ title: 'Solid Blackout', detail: '120×30 px' }]
  };

  const md = generateMarkdownReport(sampleData);
  assert.ok(md.includes('NullTrace Privacy & Forensic Audit Report'));
  assert.ok(md.includes('San Francisco'));

  const html = generateForensicHtmlReport(sampleData);
  assert.equal(html.includes('<script>evil()</script>'), false);
  assert.equal(html.includes('<img src=x'), false);
  assert.ok(html.includes('&lt;script&gt;evil()&lt;/script&gt;'));
  assert.ok(html.includes('VERIFIED CLEAN'));
});
