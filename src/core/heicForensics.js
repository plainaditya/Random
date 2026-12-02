(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./metadata'));
  } else {
    root.NullTrace = root.NullTrace || {};
    Object.assign(root.NullTrace, factory(root.NullTrace));
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (metaMod) {
  'use strict';

  const latinDecoder = new TextDecoder('iso-8859-1');
  const utf8Decoder = new TextDecoder('utf-8', { fatal: false });
  const asciiEncoder = new TextEncoder();

  const HEIC_BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1', 'avif', 'avis']);

  function readFourCC(bytes, offset) {
    return latinDecoder.decode(bytes.subarray(offset, offset + 4));
  }

  /**
   * Detects ISO-BMFF HEIC, HEIF, or AVIF files via ftyp brand headers.
   */
  function detectHeifFamilyFormat(inputBytes) {
    if (!inputBytes || typeof inputBytes.length !== 'number' || inputBytes.length < 16) return 'unknown';
    const bytes = inputBytes instanceof Uint8Array ? inputBytes : new Uint8Array(inputBytes);
    if (readFourCC(bytes, 4) !== 'ftyp') return 'unknown';
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const boxSize = Math.min(bytes.length, view.getUint32(0, false));
    const major = readFourCC(bytes, 8);
    const brands = [major];
    for (let pos = 16; pos + 4 <= boxSize; pos += 4) {
      brands.push(readFourCC(bytes, pos));
    }
    if (brands.includes('avif') || brands.includes('avis')) return 'avif';
    if (brands.some((b) => HEIC_BRANDS.has(b))) return 'heic';
    return 'unknown';
  }

  function scanTopBoxes(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const boxes = [];
    let pos = 0;
    while (pos + 8 <= bytes.length) {
      let size = view.getUint32(pos, false);
      const type = readFourCC(bytes, pos + 4);
      let hdr = 8;
      if (size === 1 && pos + 16 <= bytes.length) {
        const hi = view.getUint32(pos + 8, false);
        const lo = view.getUint32(pos + 12, false);
        size = hi * 4294967296 + lo;
        hdr = 16;
      } else if (size === 0) {
        size = bytes.length - pos;
      }
      if (size < hdr || pos + size > bytes.length) break;
      boxes.push({ type, start: pos, dataStart: pos + hdr, end: pos + size, size });
      pos += size;
    }
    return boxes;
  }

  function findAsciiSequence(bytes, needleStr, fromOffset = 0) {
    const needle = asciiEncoder.encode(needleStr);
    const hits = [];
    const limit = bytes.length - needle.length;
    for (let i = Math.max(0, fromOffset); i <= limit; i++) {
      let ok = true;
      for (let j = 0; j < needle.length; j++) {
        if (bytes[i + j] !== needle[j]) {
          ok = false;
          break;
        }
      }
      if (ok) {
        hits.push(i);
        i += needle.length;
      }
    }
    return hits;
  }

  function estimateTiffByteLength(tiffSlice) {
    if (!tiffSlice || tiffSlice.length < 8) return 0;
    const isLE = tiffSlice[0] === 0x49 && tiffSlice[1] === 0x49 && tiffSlice[2] === 0x2a && tiffSlice[3] === 0x00;
    const isBE = tiffSlice[0] === 0x4d && tiffSlice[1] === 0x4d && tiffSlice[2] === 0x00 && tiffSlice[3] === 0x2a;
    if (!isLE && !isBE) return 0;
    const little = isLE;
    const dv = new DataView(tiffSlice.buffer, tiffSlice.byteOffset, tiffSlice.byteLength);
    const TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8 };
    const visited = new Set();
    const queue = [dv.getUint32(4, little)];
    let maxEnd = 8;
    let thumbOff = 0;
    let thumbLen = 0;

    while (queue.length > 0 && visited.size < 32) {
      const ifdOff = queue.shift();
      if (!ifdOff || visited.has(ifdOff) || ifdOff + 2 > tiffSlice.length) continue;
      visited.add(ifdOff);
      const count = dv.getUint16(ifdOff, little);
      if (count > 512) continue;
      const tableEnd = ifdOff + 2 + count * 12;
      if (tableEnd > tiffSlice.length) continue;
      const nextPtrEnd = tableEnd + 4 <= tiffSlice.length ? tableEnd + 4 : tableEnd;
      maxEnd = Math.max(maxEnd, nextPtrEnd);

      for (let i = 0; i < count; i++) {
        const entry = ifdOff + 2 + i * 12;
        const tag = dv.getUint16(entry, little);
        const type = dv.getUint16(entry + 2, little);
        const valCount = dv.getUint32(entry + 4, little);
        const elemSz = TYPE_SIZE[type] || 1;
        const byteCount = valCount * elemSz;
        const valOff = dv.getUint32(entry + 8, little);

        if (byteCount > 4 && valOff >= 8 && valOff + byteCount <= tiffSlice.length) {
          maxEnd = Math.max(maxEnd, valOff + byteCount);
        }
        if ((tag === 0x8769 || tag === 0x8825 || tag === 0xa005) && valOff >= 8 && valOff < tiffSlice.length) {
          queue.push(valOff);
        }
        if (tag === 0x0201) thumbOff = valOff;
        if (tag === 0x0202) thumbLen = valOff;
      }

      if (tableEnd + 4 <= tiffSlice.length) {
        const nextIfd = dv.getUint32(tableEnd, little);
        if (nextIfd >= 8 && nextIfd < tiffSlice.length) queue.push(nextIfd);
      }
    }

    if (thumbOff >= 8 && thumbLen > 0 && thumbOff + thumbLen <= tiffSlice.length) {
      maxEnd = Math.max(maxEnd, thumbOff + thumbLen);
    }
    return Math.min(tiffSlice.length, maxEnd);
  }

  /**
   * Inspects HEIC/HEIF/AVIF ISO-BMFF metadata (EXIF TIFF blocks & embedded XMP XML) purely in memory.
   */
  function inspectHeicMetadata(inputBytes) {
    const bytes = inputBytes instanceof Uint8Array ? inputBytes : new Uint8Array(inputBytes);
    const format = detectHeifFamilyFormat(bytes);
    if (format === 'unknown') {
      return {
        format: 'unknown',
        byteLength: bytes.length,
        metadataByteCount: 0,
        gpsCoordinates: null,
        riskLevel: 'clean',
        tags: [],
        byteMap: [],
        rawXmp: '',
        exifRanges: [],
        xmpRanges: []
      };
    }

    const boxes = scanTopBoxes(bytes);
    const tags = [];
    const byteMap = [];
    const exifRanges = [];
    const xmpRanges = [];
    let metadataByteCount = 0;
    let gpsCoordinates = null;
    let rawXmp = '';

    // Find 'Exif\0\0' TIFF header blocks (standard ISO/IEC 23008-12 Exif item layout)
    const exifHits = findAsciiSequence(bytes, 'Exif\0\0', 12);
    for (const off of exifHits) {
      const tiffStart = off + 6;
      if (tiffStart + 8 > bytes.length) continue;
      const isLE = bytes[tiffStart] === 0x49 && bytes[tiffStart + 1] === 0x49 && bytes[tiffStart + 2] === 0x2a;
      const isBE = bytes[tiffStart] === 0x4d && bytes[tiffStart + 1] === 0x4d && bytes[tiffStart + 3] === 0x2a;
      if (!isLE && !isBE) continue;

      // Bound TIFF slice to end of containing box
      const parentBox = boxes.find((b) => off >= b.start && off < b.end);
      const maxEnd = parentBox ? parentBox.end : bytes.length;
      const tiffSlice = bytes.subarray(tiffStart, maxEnd);
      const parsed = metaMod.parseTiffExif(tiffSlice);
      if (parsed.gpsCoordinates && !gpsCoordinates) gpsCoordinates = parsed.gpsCoordinates;
      parsed.tags.forEach((t) => tags.push({ ...t, source: `${format.toUpperCase()} EXIF` }));

      const tiffByteLen = estimateTiffByteLength(tiffSlice);
      const estLen = tiffByteLen > 0 ? 6 + tiffByteLen : Math.min(maxEnd - off, 65536);
      exifRanges.push({ start: off, tiffStart, end: Math.min(maxEnd, off + estLen) });
      metadataByteCount += Math.min(maxEnd, off + estLen) - off;
    }

    // Find embedded XMP packets inside meta/mdat
    const latText = latinDecoder.decode(bytes);
    const xmpRe = /<x:xmpmeta[\s\S]*?<\/x:xmpmeta>/gi;
    let xm;
    while ((xm = xmpRe.exec(latText)) !== null) {
      const start = xm.index;
      const end = start + xm[0].length;
      xmpRanges.push({ start, end });
      metadataByteCount += end - start;
      rawXmp += (rawXmp ? '\n' : '') + xm[0];
      tags.push({
        source: `${format.toUpperCase()} XMP`,
        category: 'Embedded',
        key: 'XMP Packet',
        value: `${end - start} bytes embedded XMP metadata`,
        risk: 'medium'
      });
    }

    // Build interactive byte map across ISO-BMFF boxes + located privacy spans
    for (const b of boxes) {
      const overlappingExif = exifRanges.find((r) => r.start >= b.start && r.start < b.end);
      if (b.type === 'meta' || overlappingExif) {
        byteMap.push({
          label: overlappingExif ? `${b.type}+EXIF` : b.type,
          kind: overlappingExif || b.type === 'meta' ? 'privacy' : 'safe',
          start: b.start,
          end: b.end,
          bytes: b.size
        });
      } else {
        byteMap.push({
          label: b.type,
          kind: b.type === 'mdat' ? 'image' : 'safe',
          start: b.start,
          end: b.end,
          bytes: b.size
        });
      }
    }

    const riskLevel = tags.length === 0
      ? 'clean'
      : gpsCoordinates || tags.some((t) => t.risk === 'high')
      ? 'high'
      : 'medium';

    return {
      format,
      byteLength: bytes.length,
      metadataByteCount,
      gpsCoordinates,
      riskLevel,
      tags,
      byteMap,
      rawXmp,
      exifRanges,
      xmpRanges
    };
  }

  /**
   * Losslessly zeroes EXIF IFDs & XMP packets inside HEIC/HEIF/AVIF containers in-place
   * while preserving iloc/mdat structural offsets so media pixels stay intact.
   */
  function scrubHeicMetadata(inputBytes) {
    const bytes = inputBytes instanceof Uint8Array ? inputBytes : new Uint8Array(inputBytes);
    const reportBefore = inspectHeicMetadata(bytes);
    if (reportBefore.format === 'unknown') {
      return {
        bytes: new Uint8Array(bytes),
        format: 'unknown',
        strippedBytes: 0,
        removedCount: 0,
        reportBefore,
        reportAfter: reportBefore
      };
    }

    const out = new Uint8Array(bytes);
    let wipedBytes = 0;

    // Zero all Exif\0\0 + TIFF bytes inside containing extents cleanly without shifting iloc offsets
    for (const er of reportBefore.exifRanges) {
      out.fill(0, er.start, er.end);
      wipedBytes += er.end - er.start;
    }

    // Replace XMP payloads with ASCII spaces (preserving container length)
    for (const xr of reportBefore.xmpRanges) {
      out.fill(0x20, xr.start, xr.end);
      wipedBytes += xr.end - xr.start;
    }

    const reportAfter = inspectHeicMetadata(out);
    return {
      bytes: out,
      format: reportBefore.format,
      strippedBytes: wipedBytes,
      removedCount: Math.max(0, reportBefore.tags.length - reportAfter.tags.length),
      reportBefore,
      reportAfter
    };
  }

  /**
   * Generates a valid synthetic HEIC ISO-BMFF sample with Apple-style heic/mif1 ftyp,
   * meta container, and embedded EXIF+GPS TIFF payload inside mdat.
   */
  function createDemoHeicSample(exifPayload) {
    function box(typeStr, payload) {
      const out = new Uint8Array(8 + payload.length);
      new DataView(out.buffer).setUint32(0, out.length, false);
      out.set(asciiEncoder.encode(typeStr), 4);
      out.set(payload, 8);
      return out;
    }

    const ftyp = box('ftyp', asciiEncoder.encode('heic\x00\x00\x00\x00mif1heic'));
    const hdlr = box('hdlr', new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0x70, 0x69, 0x63, 0x74, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]));
    const metaHeader = new Uint8Array(4); // version+flags
    const metaPayload = new Uint8Array(metaHeader.length + hdlr.length);
    metaPayload.set(metaHeader, 0);
    metaPayload.set(hdlr, metaHeader.length);
    const meta = box('meta', metaPayload);

    const exifPrefix = new Uint8Array([0, 0, 0, 0]); // ISO 23008-12 exif_tiff_header_offset
    const payload = exifPayload || new Uint8Array(0);
    const dummyHevcFrame = new Uint8Array(128).fill(0x55);
    const mdatPayload = new Uint8Array(exifPrefix.length + payload.length + dummyHevcFrame.length);
    mdatPayload.set(exifPrefix, 0);
    mdatPayload.set(payload, exifPrefix.length);
    mdatPayload.set(dummyHevcFrame, exifPrefix.length + payload.length);
    const mdat = box('mdat', mdatPayload);

    const out = new Uint8Array(ftyp.length + meta.length + mdat.length);
    out.set(ftyp, 0);
    out.set(meta, ftyp.length);
    out.set(mdat, ftyp.length + meta.length);

    return {
      name: 'iphone-photo-location.heic',
      mime: 'image/heic',
      bytes: out
    };
  }

  return {
    detectHeifFamilyFormat,
    inspectHeicMetadata,
    scrubHeicMetadata,
    createDemoHeicSample
  };
});
