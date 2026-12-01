(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.NullTrace = root.NullTrace || {};
    Object.assign(root.NullTrace, factory());
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const utf8Decoder = new TextDecoder('utf-8', { fatal: false });
  const utf8Encoder = new TextEncoder();

  function isSvgBytes(bytes) {
    if (!bytes || typeof bytes.length !== 'number' || bytes.length < 10) return false;
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const head = utf8Decoder.decode(u8.subarray(0, Math.min(512, u8.length))).trimStart();
    return /^<\?xml[\s\S]*<svg[\s>]|^<!--[\s\S]*<svg[\s>]|^<svg[\s>]/i.test(head);
  }

  function inspectSvgText(svgText) {
    const findings = [];
    const privacySpans = [];
    let metadataByteCount = 0;

    function addSpan(charStart, charEnd, label) {
      const start = utf8Encoder.encode(svgText.slice(0, charStart)).length;
      const end = utf8Encoder.encode(svgText.slice(0, charEnd)).length;
      if (end > start) privacySpans.push({ start, end, label });
    }

    function collectMatches(regex, onMatch) {
      regex.lastIndex = 0;
      let m;
      while ((m = regex.exec(svgText)) !== null) {
        onMatch(m);
      }
    }

    // 1. <script> blocks (XSS)
    collectMatches(/<script\b[^>]*>[\s\S]*?<\/script>|<script\b[^>]*\/>/gi, (m) => {
      metadataByteCount += m[0].length;
      addSpan(m.index, m.index + m[0].length, '<script>');
      findings.push({
        source: 'SVG XSS',
        category: 'Script Threat',
        key: '<script> Element',
        value: `${m[0].length} chars active script removed on scrub`,
        risk: 'high'
      });
    });

    // 2. Inline on* event handlers & javascript: URIs
    collectMatches(/\bon[a-z]+\s*=\s*(?:"[^"]*"|'[^']*')/gi, (m) => {
      metadataByteCount += m[0].length;
      addSpan(m.index, m.index + m[0].length, m[0].split('=')[0].trim());
      findings.push({
        source: 'SVG XSS',
        category: 'Event Handler',
        key: m[0].split('=')[0].trim(),
        value: m[0].slice(0, 80),
        risk: 'high'
      });
    });

    collectMatches(/(?:href|xlink:href)\s*=\s*(?:"\s*javascript:[^"]*"|'\s*javascript:[^']*')/gi, (m) => {
      metadataByteCount += m[0].length;
      addSpan(m.index, m.index + m[0].length, 'javascript: URI');
      findings.push({
        source: 'SVG XSS',
        category: 'Script URI',
        key: 'javascript: URI',
        value: m[0].slice(0, 80),
        risk: 'high'
      });
    });

    // 3. External tracking URLs inside href / xlink:href
    collectMatches(/(?:href|xlink:href)\s*=\s*(?:"https?:\/\/[^"]*"|'https?:\/\/[^']*')/gi, (m) => {
      metadataByteCount += m[0].length;
      addSpan(m.index, m.index + m[0].length, 'External URL');
      findings.push({
        source: 'SVG Tracker',
        category: 'External Beacon',
        key: 'External URL Reference',
        value: m[0].slice(0, 120),
        risk: 'high'
      });
    });

    // 4. <metadata>, <rdf:RDF>, <sodipodi:namedview>, <foreignObject> blocks
    collectMatches(/<(metadata|rdf:RDF|sodipodi:namedview|foreignObject)\b[^>]*>[\s\S]*?<\/\1>/gi, (m) => {
      const blk = m[0];
      metadataByteCount += blk.length;
      const tagName = m[1] || 'metadata';
      addSpan(m.index, m.index + blk.length, `<${tagName}>`);
      findings.push({
        source: 'SVG Metadata',
        category: tagName === 'foreignObject' ? 'Embedded HTML' : 'Metadata Block',
        key: `<${tagName}>`,
        value: `${blk.length} chars embedded block`,
        risk: tagName === 'foreignObject' ? 'high' : 'medium'
      });
    });

    // 5. XML Comments
    collectMatches(/<!--[\s\S]*?-->/g, (m) => {
      metadataByteCount += m[0].length;
      addSpan(m.index, m.index + m[0].length, 'XML Comment');
      findings.push({
        source: 'SVG Comment',
        category: 'Software',
        key: 'XML Comment',
        value: m[0].slice(4, -3).trim().slice(0, 100) || '(empty comment)',
        risk: 'medium'
      });
    });

    // 6. Editor namespace attributes (inkscape:, sodipodi:, sketch:, illustrator:)
    const editorAttrs = svgText.match(/\b(?:inkscape|sodipodi|sketch|illustrator):[a-zA-Z0-9_-]+\s*=\s*(?:"[^"]*"|'[^']*')/gi) || [];
    if (editorAttrs.length > 0) {
      const totalChars = editorAttrs.reduce((acc, s) => acc + s.length, 0);
      metadataByteCount += totalChars;
      findings.push({
        source: 'SVG Editor',
        category: 'Software',
        key: 'Editor Attributes',
        value: `${editorAttrs.length} Inkscape/Sketch/Illustrator attributes`,
        risk: 'low'
      });
    }

    const riskLevel = findings.length === 0
      ? 'clean'
      : findings.some((f) => f.risk === 'high')
      ? 'high'
      : 'medium';

    const byteLength = utf8Encoder.encode(svgText).length;
    const byteMap = [];
    privacySpans.sort((a, b) => a.start - b.start);
    let cursor = 0;
    for (const span of privacySpans) {
      if (span.start < cursor) continue;
      if (span.start > cursor) {
        byteMap.push({ label: 'SVG Vector XML', kind: 'image', start: cursor, end: span.start, bytes: span.start - cursor });
      }
      byteMap.push({ label: span.label, kind: 'privacy', start: span.start, end: span.end, bytes: span.end - span.start });
      cursor = span.end;
    }
    if (cursor < byteLength) {
      byteMap.push({ label: 'SVG Vector XML', kind: 'image', start: cursor, end: byteLength, bytes: byteLength - cursor });
    }

    return {
      format: 'svg',
      byteLength,
      metadataByteCount,
      riskLevel,
      tags: findings,
      byteMap
    };
  }

  function sanitizeSvgText(svgText, options = {}) {
    const stripExternalUrls = options.stripExternalUrls !== false;
    let cleaned = String(svgText || '');

    // Remove <script>, <metadata>, <rdf:RDF>, <sodipodi:namedview>, <foreignObject>
    cleaned = cleaned.replace(/<script\b[^>]*>[\s\S]*?<\/script>|<script\b[^>]*\/>/gi, '');
    cleaned = cleaned.replace(/<(metadata|rdf:RDF|sodipodi:namedview|foreignObject)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
    cleaned = cleaned.replace(/<(metadata|rdf:RDF|sodipodi:namedview|foreignObject)\b[^>]*\/>/gi, '');

    // Remove XML comments
    cleaned = cleaned.replace(/<!--[\s\S]*?-->/g, '');

    // Remove inline on* handlers and javascript: URIs
    cleaned = cleaned.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*')/gi, '');
    cleaned = cleaned.replace(/\s+(?:xlink:)?href\s*=\s*(?:"\s*javascript:[^"]*"|'\s*javascript:[^']*')/gi, '');

    // Remove external tracking HTTP/HTTPS hrefs
    if (stripExternalUrls) {
      cleaned = cleaned.replace(/\s+(?:xlink:)?href\s*=\s*(?:"https?:\/\/[^"]*"|'https?:\/\/[^']*')/gi, '');
    }

    // Remove editor attributes and namespace declarations
    cleaned = cleaned.replace(/\s+(?:xmlns:)?(?:inkscape|sodipodi|sketch|illustrator)(?::[a-zA-Z0-9_-]+)?\s*=\s*(?:"[^"]*"|'[^']*')/gi, '');

    // Collapse excessive blank lines left by removed blocks
    cleaned = cleaned.replace(/\n{3,}/g, '\n\n').trim() + '\n';
    return cleaned;
  }

  function inspectSvgMetadata(inputBytes) {
    const bytes = inputBytes instanceof Uint8Array ? inputBytes : new Uint8Array(inputBytes);
    if (!isSvgBytes(bytes)) {
      return { format: 'unknown', byteLength: bytes.length, metadataByteCount: 0, riskLevel: 'clean', tags: [] };
    }
    return inspectSvgText(utf8Decoder.decode(bytes));
  }

  function scrubSvgMetadata(inputBytes, options = {}) {
    const bytes = inputBytes instanceof Uint8Array ? inputBytes : new Uint8Array(inputBytes);
    const rawText = utf8Decoder.decode(bytes);
    const reportBefore = inspectSvgText(rawText);
    const cleanedText = sanitizeSvgText(rawText, options);
    const outBytes = utf8Encoder.encode(cleanedText);
    const reportAfter = inspectSvgText(cleanedText);
    return {
      bytes: outBytes,
      cleanedText,
      format: 'svg',
      strippedBytes: Math.max(0, bytes.length - outBytes.length),
      removedCount: Math.max(0, reportBefore.tags.length - reportAfter.tags.length),
      reportBefore,
      reportAfter
    };
  }

  return {
    isSvgBytes,
    inspectSvgText,
    sanitizeSvgText,
    inspectSvgMetadata,
    scrubSvgMetadata
  };
});
