const test = require('node:test');
const assert = require('node:assert/strict');

const { isPdfBytes, inspectPdfMetadata, scrubPdfMetadata } = require('../src/core/pdfForensics');
const { isSvgBytes, inspectSvgText, sanitizeSvgText, inspectSvgMetadata, scrubSvgMetadata } = require('../src/core/svgSanitizer');
const { createDemoPdfSample, createDemoSvgSample } = require('../src/core/sampleGenerator');

test('inspects PDF /Info literal and hex strings, XMP metadata, and scrubs without shifting xref byte offsets', () => {
  const sample = createDemoPdfSample();
  assert.equal(isPdfBytes(sample.bytes), true);

  const beforeText = new TextDecoder('iso-8859-1').decode(sample.bytes);
  const xrefIdxBefore = beforeText.indexOf('\nxref\n');
  assert.ok(xrefIdxBefore > 100);

  const before = inspectPdfMetadata(sample.bytes);
  assert.equal(before.format, 'pdf');
  assert.ok(before.version.startsWith('1.'));
  assert.equal(before.riskLevel, 'high');
  assert.ok(before.tags.some((t) => t.key === '/Author' && t.value.includes('Aditya Singh — Internal HR')));
  assert.ok(before.tags.some((t) => t.key === '/Title'));
  assert.ok(before.rawXmp && before.rawXmp.includes('<x:xmpmeta'));

  const res = scrubPdfMetadata(sample.bytes);
  assert.equal(res.bytes.length, sample.bytes.length); // offset-preserving overwrite
  const afterText = new TextDecoder('iso-8859-1').decode(res.bytes);
  assert.equal(afterText.indexOf('\nxref\n'), xrefIdxBefore);
  assert.equal(afterText.includes('Aditya'), false);
  assert.equal(res.reportAfter.tags.length, 0);
  assert.equal(res.reportAfter.riskLevel, 'clean');
});

test('detects UTF-16BE hex strings, scrubs unencrypted hex strings, and guards encrypted /ObjStm PDFs', () => {
  const unencryptedHexPdf =
    '%PDF-1.6\n' +
    '1 0 obj\n<< /Author <FEFF0042006F0062> /Type /ObjStm >>\nendobj\n%%EOF\n';
  const bytes = new TextEncoder().encode(unencryptedHexPdf);
  const rep = inspectPdfMetadata(bytes);
  assert.equal(rep.encrypted, false);
  assert.ok(rep.hasObjectStreams);
  assert.ok(rep.tags.some((t) => t.key === '/Author' && t.value === 'Bob'));

  const scrub = scrubPdfMetadata(bytes);
  assert.equal(scrub.bytes.length, bytes.length);
  assert.ok(scrub.strippedBytes > 0);
  const afterRep = inspectPdfMetadata(scrub.bytes);
  assert.equal(afterRep.tags.some((t) => t.key === '/Author'), false);

  const encryptedPdf = new TextEncoder().encode('%PDF-1.6\n1 0 obj\n<< /Author (Hidden) /Encrypt 2 0 R >>\nendobj\n');
  const encRep = inspectPdfMetadata(encryptedPdf);
  assert.equal(encRep.encrypted, true);
  const encScrub = scrubPdfMetadata(encryptedPdf);
  assert.equal(encScrub.strippedBytes, 0);
});

test('inspects and sanitizes SVG XSS vectors, external tracking URIs, metadata RDF, and XML comments', () => {
  const sample = createDemoSvgSample();
  assert.equal(isSvgBytes(sample.bytes), true);

  const before = inspectSvgMetadata(sample.bytes);
  assert.equal(before.format, 'svg');
  assert.equal(before.riskLevel, 'high');
  assert.ok(before.tags.some((t) => t.category === 'Script Threat'));
  assert.ok(before.tags.some((t) => t.category === 'Event Handler'));
  assert.ok(before.tags.some((t) => t.category === 'External Beacon'));
  assert.ok(before.tags.some((t) => t.category === 'Metadata Block'));
  assert.ok(before.tags.some((t) => t.key === 'XML Comment'));
  assert.ok(Array.isArray(before.byteMap) && before.byteMap.some((s) => s.kind === 'privacy' && s.label === '<script>'));

  const scrub = scrubSvgMetadata(sample.bytes);
  assert.equal(scrub.reportAfter.tags.length, 0);
  assert.equal(scrub.reportAfter.riskLevel, 'clean');
  assert.equal(/<script/i.test(scrub.cleanedText), false);
  assert.equal(/onload\s*=/i.test(scrub.cleanedText), false);
  assert.equal(/tracker\.example/i.test(scrub.cleanedText), false);
  assert.equal(/<!--/.test(scrub.cleanedText), false);
  assert.ok(scrub.cleanedText.includes('<rect')); // actual drawing geometry remains intact
});

test('sanitizes javascript: href attributes inside SVG cleanly', () => {
  const dirty = '<svg xmlns="http://www.w3.org/2000/svg"><a href="javascript:alert(1)"><circle r="10"/></a></svg>';
  const rep = inspectSvgText(dirty);
  assert.equal(rep.riskLevel, 'high');
  const cleaned = sanitizeSvgText(dirty);
  assert.equal(/javascript:/i.test(cleaned), false);
  assert.equal(inspectSvgText(cleaned).tags.length, 0);
});
