(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.NullTrace = root.NullTrace || {};
    Object.assign(root.NullTrace, factory());
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const latinDecoder = new TextDecoder('iso-8859-1');
  const utf8Decoder = new TextDecoder('utf-8', { fatal: false });

  const PDF_INFO_KEYS = [
    { key: 'Author', category: 'Identity', risk: 'high' },
    { key: 'Creator', category: 'Software', risk: 'medium' },
    { key: 'Producer', category: 'Software', risk: 'low' },
    { key: 'Title', category: 'Identity', risk: 'medium' },
    { key: 'Subject', category: 'Identity', risk: 'medium' },
    { key: 'Keywords', category: 'Identity', risk: 'medium' },
    { key: 'CreationDate', category: 'Timestamp', risk: 'medium' },
    { key: 'ModDate', category: 'Timestamp', risk: 'medium' },
    { key: 'Company', category: 'Identity', risk: 'high' }
  ];

  function isPdfBytes(bytes) {
    if (!bytes || typeof bytes.length !== 'number' || bytes.length < 8) return false;
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const head = latinDecoder.decode(u8.subarray(0, 8));
    return head.startsWith('%PDF-');
  }

  function decodePdfLiteralBytes(rawSlice) {
    const out = [];
    for (let i = 0; i < rawSlice.length; i++) {
      const b = rawSlice[i];
      if (b === 0x5c && i + 1 < rawSlice.length) {
        const next = rawSlice[++i];
        if (next === 0x6e) out.push(0x0a);
        else if (next === 0x72) out.push(0x0d);
        else if (next === 0x74) out.push(0x09);
        else out.push(next);
      } else {
        out.push(b);
      }
    }
    const decodedBytes = new Uint8Array(out);
    if (decodedBytes.length >= 2 && decodedBytes[0] === 0xfe && decodedBytes[1] === 0xff) {
      let str = '';
      for (let i = 2; i + 1 < decodedBytes.length; i += 2) {
        str += String.fromCharCode((decodedBytes[i] << 8) | decodedBytes[i + 1]);
      }
      return str.replace(/\0+/g, '').trim();
    }
    return utf8Decoder.decode(decodedBytes).replace(/\0+/g, '').trim();
  }

  function decodePdfHexString(hex) {
    const clean = hex.replace(/[^0-9a-fA-F]/g, '');
    if (clean.length < 2) return '';
    const bytes = new Uint8Array(Math.floor(clean.length / 2));
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    }
    if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
      // UTF-16BE BOM
      let str = '';
      for (let i = 2; i + 1 < bytes.length; i += 2) {
        str += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
      }
      return str.replace(/\0+/g, '').trim();
    }
    return utf8Decoder.decode(bytes).replace(/\0+/g, '').trim();
  }

  function findInfoMatches(text, bytes) {
    const matches = [];
    for (const meta of PDF_INFO_KEYS) {
      // Matches /Key (literal string with escaped parens) OR /Key <hex string>
      const literalRegex = new RegExp(`/${meta.key}\\s*\\(((?:\\\\.|[^\\\\)])*)\\)`, 'g');
      let m;
      while ((m = literalRegex.exec(text)) !== null) {
        const valStart = m.index + m[0].indexOf('(') + 1;
        const valEnd = valStart + m[1].length;
        const decoded = decodePdfLiteralBytes(bytes.subarray(valStart, valEnd));
        if (decoded) {
          matches.push({ ...meta, encoding: 'literal', value: decoded, start: valStart, end: valEnd });
        }
      }

      const hexRegex = new RegExp(`/${meta.key}\\s*<([0-9a-fA-F\\s]+)>`, 'g');
      while ((m = hexRegex.exec(text)) !== null) {
        const valStart = m.index + m[0].indexOf('<') + 1;
        const valEnd = valStart + m[1].length;
        const decoded = decodePdfHexString(m[1]);
        if (decoded) {
          matches.push({ ...meta, encoding: 'hex', value: decoded, start: valStart, end: valEnd });
        }
      }
    }
    return matches;
  }

  function findXmpRanges(text) {
    const ranges = [];
    const regex = /<x:xmpmeta[\s\S]*?<\/x:xmpmeta>/gi;
    let m;
    while ((m = regex.exec(text)) !== null) {
      ranges.push({
        start: m.index,
        end: m.index + m[0].length,
        raw: m[0]
      });
    }
    return ranges;
  }

  function inspectPdfMetadata(inputBytes) {
    const bytes = inputBytes instanceof Uint8Array ? inputBytes : new Uint8Array(inputBytes);
    if (!isPdfBytes(bytes)) {
      return {
        format: 'unknown',
        byteLength: bytes.length,
        version: null,
        encrypted: false,
        hasObjectStreams: false,
        metadataByteCount: 0,
        riskLevel: 'clean',
        tags: [],
        byteMap: [],
        rawXmp: ''
      };
    }

    const text = latinDecoder.decode(bytes);
    const verMatch = text.slice(0, 16).match(/%PDF-(\d\.\d)/);
    const version = verMatch ? verMatch[1] : '1.x';
    const encrypted = /\/Encrypt\b/.test(text);
    const hasObjectStreams = /\/Type\s*\/ObjStm\b/.test(text);

    const infoMatches = findInfoMatches(text, bytes);
    const xmpRanges = findXmpRanges(text);
    const tags = [];
    const byteMap = [];
    let metadataByteCount = 0;

    for (const m of infoMatches) {
      const len = m.end - m.start;
      metadataByteCount += len;
      tags.push({
        source: 'PDF /Info',
        category: m.category,
        key: `/${m.key}`,
        value: m.value,
        risk: m.risk
      });
    }

    let rawXmp = '';
    for (const xr of xmpRanges) {
      const len = xr.end - xr.start;
      metadataByteCount += len;
      rawXmp += (rawXmp ? '\n' : '') + xr.raw;
      tags.push({
        source: 'PDF XMP',
        category: 'Embedded',
        key: 'XMP Stream',
        value: `${len} bytes embedded XML metadata`,
        risk: 'medium'
      });
    }

    if (encrypted) {
      tags.push({
        source: 'PDF Security',
        category: 'Notice',
        key: '/Encrypt',
        value: 'PDF is encrypted — encrypted /Info dictionaries cannot be modified without decryption.',
        risk: 'low'
      });
    }

    // Build byte map showing safe body vs privacy segments
    const privacySpans = [
      ...infoMatches.map((m) => ({ start: m.start, end: m.end, label: `/${m.key}` })),
      ...xmpRanges.map((x) => ({ start: x.start, end: x.end, label: 'XMP' }))
    ].sort((a, b) => a.start - b.start);

    let cursor = 0;
    for (const span of privacySpans) {
      if (span.start > cursor) {
        byteMap.push({ label: 'PDF Body', kind: 'image', start: cursor, end: span.start, bytes: span.start - cursor });
      }
      byteMap.push({ label: span.label, kind: 'privacy', start: span.start, end: span.end, bytes: span.end - span.start });
      cursor = Math.max(cursor, span.end);
    }
    if (cursor < bytes.length) {
      byteMap.push({ label: 'PDF Body', kind: 'image', start: cursor, end: bytes.length, bytes: bytes.length - cursor });
    }

    const riskLevel = tags.length === 0
      ? 'clean'
      : tags.some((t) => t.risk === 'high')
      ? 'high'
      : 'medium';

    return {
      format: 'pdf',
      byteLength: bytes.length,
      version,
      encrypted,
      hasObjectStreams,
      metadataByteCount,
      riskLevel,
      tags,
      byteMap,
      rawXmp
    };
  }

  /**
   * Scrubs PDF /Info fields and XMP metadata in-place by overwriting contents with ASCII spaces (0x20)
   * or zero-padded hex ('20'). Preserving exact byte offsets guarantees all xref tables remain 100% valid.
   */
  function scrubPdfMetadata(inputBytes) {
    const bytes = inputBytes instanceof Uint8Array ? inputBytes : new Uint8Array(inputBytes);
    const reportBefore = inspectPdfMetadata(bytes);
    if (reportBefore.format !== 'pdf' || reportBefore.encrypted) {
      return {
        bytes: new Uint8Array(bytes),
        format: reportBefore.format,
        strippedBytes: 0,
        removedCount: 0,
        reportBefore,
        reportAfter: reportBefore
      };
    }

    const out = new Uint8Array(bytes);
    const text = latinDecoder.decode(out);
    const infoMatches = findInfoMatches(text, bytes);
    const xmpRanges = findXmpRanges(text);
    let scrubbedBytes = 0;

    for (const m of infoMatches) {
      if (m.encoding === 'literal') {
        out.fill(0x20, m.start, m.end); // ASCII space inside (...)
      } else {
        // Fill hex string with ASCII '0' (0x30) — empty/NUL bytes cleanly neutralizes hex strings
        for (let i = m.start; i < m.end; i++) {
          if (out[i] !== 0x20 && out[i] !== 0x0a && out[i] !== 0x0d) {
            out[i] = 0x30;
          }
        }
      }
      scrubbedBytes += m.end - m.start;
    }

    for (const xr of xmpRanges) {
      // Preserve outer <x:xmpmeta>...</x:xmpmeta> minimal skeleton or replace entire XMP payload with spaces
      out.fill(0x20, xr.start, xr.end);
      scrubbedBytes += xr.end - xr.start;
    }

    const reportAfter = inspectPdfMetadata(out);
    return {
      bytes: out,
      format: 'pdf',
      strippedBytes: scrubbedBytes,
      removedCount: Math.max(0, reportBefore.tags.length - reportAfter.tags.length),
      reportBefore,
      reportAfter
    };
  }

  return {
    isPdfBytes,
    inspectPdfMetadata,
    scrubPdfMetadata
  };
});
