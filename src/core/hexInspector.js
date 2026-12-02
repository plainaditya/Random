(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.NullTrace = root.NullTrace || {};
    Object.assign(root.NullTrace, factory());
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /**
   * Formats a slice of binary bytes into 16-byte rows with hex, printable ASCII, and byte-map kind tags.
   * @param {Uint8Array} bytes
   * @param {number} [startOffset=0]
   * @param {number} [byteCount=512]
   * @param {Array<{start: number, end: number, kind: string, label: string}>} [byteMap=[]]
   */
  function formatHexDump(bytes, startOffset = 0, byteCount = 512, byteMap = []) {
    if (!bytes || bytes.length === 0) return [];
    const safeStart = Math.max(0, Math.min(bytes.length - 1, Math.floor(startOffset / 16) * 16));
    const safeEnd = Math.min(bytes.length, safeStart + Math.max(16, byteCount));
    const rows = [];

    function segmentAt(pos) {
      for (const seg of byteMap) {
        if (pos >= seg.start && pos < seg.end) return seg;
      }
      return null;
    }

    for (let pos = safeStart; pos < safeEnd; pos += 16) {
      const hexBytes = [];
      let ascii = '';
      let rowKind = 'safe';
      let rowLabel = '';

      for (let i = 0; i < 16; i++) {
        const idx = pos + i;
        if (idx < safeEnd) {
          const b = bytes[idx];
          hexBytes.push(b.toString(16).padStart(2, '0').toUpperCase());
          ascii += b >= 32 && b <= 126 ? String.fromCharCode(b) : '.';
          const seg = segmentAt(idx);
          if (seg) {
            if (seg.kind === 'privacy') rowKind = 'privacy';
            else if (rowKind !== 'privacy' && seg.kind === 'image') rowKind = 'image';
            if (!rowLabel) rowLabel = seg.label;
          }
        } else {
          hexBytes.push('  ');
          ascii += ' ';
        }
      }

      rows.push({
        offset: pos,
        offsetHex: `0x${pos.toString(16).padStart(6, '0').toUpperCase()}`,
        hexBytes,
        ascii,
        rowKind,
        rowLabel
      });
    }

    return rows;
  }

  /**
   * Searches binary buffer for either an ASCII string or space-separated hex bytes (e.g. "FF E1" or "Exif").
   */
  function searchBinaryPattern(bytes, query, maxMatches = 20) {
    if (!bytes || !query || !query.trim()) return [];
    const trimmed = query.trim();
    const hexCandidate = trimmed.replace(/\s+/g, '');
    let pattern = null;

    if (/^(?:[0-9a-fA-F]{2}\s+)+[0-9a-fA-F]{2}$/.test(trimmed) || (/^0x[0-9a-fA-F]+$/.test(trimmed) && hexCandidate.length >= 4 && hexCandidate.length % 2 === 0)) {
      const cleanHex = trimmed.startsWith('0x') ? trimmed.slice(2) : hexCandidate;
      pattern = new Uint8Array(cleanHex.length / 2);
      for (let i = 0; i < pattern.length; i++) {
        pattern[i] = parseInt(cleanHex.slice(i * 2, i * 2 + 2), 16);
      }
    } else {
      pattern = new TextEncoder().encode(trimmed);
    }

    if (!pattern || pattern.length === 0 || pattern.length > bytes.length) return [];

    const offsets = [];
    const limit = bytes.length - pattern.length;
    for (let i = 0; i <= limit; i++) {
      let match = true;
      for (let j = 0; j < pattern.length; j++) {
        if (bytes[i + j] !== pattern[j]) {
          match = false;
          break;
        }
      }
      if (match) {
        offsets.push(i);
        if (offsets.length >= maxMatches) break;
      }
    }
    return offsets;
  }

  /**
   * Produces a structured summary of removed/changed segments comparing raw before-scrub vs clean after-scrub buffers.
   */
  function summarizeBinaryDiff(beforeBytes, afterBytes, reportBefore = null) {
    const beforeLen = beforeBytes ? beforeBytes.length : 0;
    const afterLen = afterBytes ? afterBytes.length : 0;
    const removedBytes = Math.max(0, beforeLen - afterLen);

    const changedOffsets = [];
    const minLen = Math.min(beforeLen, afterLen);
    let inRun = false;
    let runStart = 0;

    for (let i = 0; i < minLen; i++) {
      if (beforeBytes[i] !== afterBytes[i]) {
        if (!inRun) {
          inRun = true;
          runStart = i;
        }
      } else if (inRun) {
        changedOffsets.push({ start: runStart, end: i, bytes: i - runStart });
        inRun = false;
        if (changedOffsets.length >= 24) break;
      }
    }
    if (inRun && changedOffsets.length < 24) {
      changedOffsets.push({ start: runStart, end: minLen, bytes: minLen - runStart });
    }

    const strippedSegments = ((reportBefore && reportBefore.byteMap) || [])
      .filter((s) => s.kind === 'privacy')
      .map((s) => ({
        label: s.label,
        start: s.start,
        end: s.end,
        bytes: s.bytes
      }));

    return {
      beforeLen,
      afterLen,
      removedBytes,
      inPlaceOverwriteCount: changedOffsets.length,
      changedSpans: changedOffsets,
      strippedSegments
    };
  }

  return {
    formatHexDump,
    searchBinaryPattern,
    summarizeBinaryDiff
  };
});
