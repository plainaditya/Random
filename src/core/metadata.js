(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./crc32'));
  } else {
    root.NullTrace = root.NullTrace || {};
    Object.assign(root.NullTrace, factory(root.NullTrace));
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (deps) {
  'use strict';

  const { crc32Pair } = deps;
  const utf8Decoder = new TextDecoder('utf-8', { fatal: false });
  const latinDecoder = new TextDecoder('iso-8859-1');

  const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

  const TYPE_SIZES = {
    1: 1, // BYTE
    2: 1, // ASCII
    3: 2, // SHORT
    4: 4, // LONG
    5: 8, // RATIONAL
    6: 1, // SBYTE
    7: 1, // UNDEFINED
    8: 2, // SSHORT
    9: 4, // SLONG
    10: 8, // SRATIONAL
    11: 4, // FLOAT
    12: 8 // DOUBLE
  };

  const IFD_TAG_META = {
    0x010e: { name: 'ImageDescription', category: 'Identity', risk: 'medium' },
    0x010f: { name: 'Make', category: 'Device', risk: 'medium' },
    0x0110: { name: 'Model', category: 'Device', risk: 'medium' },
    0x0112: { name: 'Orientation', category: 'Technical', risk: 'low' },
    0x0131: { name: 'Software', category: 'Software', risk: 'low' },
    0x0132: { name: 'DateTime', category: 'Timestamp', risk: 'medium' },
    0x013b: { name: 'Artist', category: 'Identity', risk: 'high' },
    0x013c: { name: 'HostComputer', category: 'Device', risk: 'medium' },
    0x8298: { name: 'Copyright', category: 'Identity', risk: 'medium' },
    0x9003: { name: 'DateTimeOriginal', category: 'Timestamp', risk: 'medium' },
    0x9004: { name: 'DateTimeDigitized', category: 'Timestamp', risk: 'medium' },
    0x9286: { name: 'UserComment', category: 'Identity', risk: 'high' },
    0x9291: { name: 'SubSecTimeOriginal', category: 'Timestamp', risk: 'low' },
    0x829a: { name: 'ExposureTime', category: 'Camera', risk: 'low' },
    0x829d: { name: 'FNumber', category: 'Camera', risk: 'low' },
    0x8827: { name: 'ISOSpeedRatings', category: 'Camera', risk: 'low' },
    0x920a: { name: 'FocalLength', category: 'Camera', risk: 'low' },
    0xa420: { name: 'ImageUniqueID', category: 'Device', risk: 'high' },
    0xa430: { name: 'CameraOwnerName', category: 'Identity', risk: 'high' },
    0xa431: { name: 'BodySerialNumber', category: 'Device', risk: 'high' },
    0xa432: { name: 'LensSpecification', category: 'Device', risk: 'low' },
    0xa433: { name: 'LensMake', category: 'Device', risk: 'low' },
    0xa434: { name: 'LensModel', category: 'Device', risk: 'medium' },
    0xa435: { name: 'LensSerialNumber', category: 'Device', risk: 'high' }
  };

  const GPS_TAG_META = {
    0x0001: { name: 'GPSLatitudeRef', category: 'GPS', risk: 'high' },
    0x0002: { name: 'GPSLatitude', category: 'GPS', risk: 'high' },
    0x0003: { name: 'GPSLongitudeRef', category: 'GPS', risk: 'high' },
    0x0004: { name: 'GPSLongitude', category: 'GPS', risk: 'high' },
    0x0005: { name: 'GPSAltitudeRef', category: 'GPS', risk: 'high' },
    0x0006: { name: 'GPSAltitude', category: 'GPS', risk: 'high' },
    0x0007: { name: 'GPSTimeStamp', category: 'GPS', risk: 'high' },
    0x001d: { name: 'GPSDateStamp', category: 'GPS', risk: 'high' },
    0x001b: { name: 'GPSProcessingMethod', category: 'GPS', risk: 'medium' }
  };

  const ORIENTATION_LABELS = {
    1: '1 (Normal)',
    2: '2 (Flip Horizontal)',
    3: '3 (Rotate 180°)',
    4: '4 (Flip Vertical)',
    5: '5 (Transpose)',
    6: '6 (Rotate 90° CW)',
    7: '7 (Transverse)',
    8: '8 (Rotate 90° CCW)'
  };

  function readAscii(bytes, start, length) {
    let end = start;
    const limit = Math.min(bytes.length, start + length);
    while (end < limit && bytes[end] !== 0) {
      end += 1;
    }
    return utf8Decoder.decode(bytes.subarray(start, end)).trim();
  }

  function matchPrefix(bytes, offset, prefix) {
    if (offset + prefix.length > bytes.length) return false;
    for (let i = 0; i < prefix.length; i++) {
      if (bytes[offset + i] !== prefix.charCodeAt(i)) return false;
    }
    return true;
  }

  function detectFormat(bytes) {
    if (!bytes || typeof bytes.length !== 'number' || bytes.length < 12) return 'unknown';
    if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'jpeg';
    let isPng = true;
    for (let i = 0; i < PNG_SIG.length; i++) {
      if (bytes[i] !== PNG_SIG[i]) {
        isPng = false;
        break;
      }
    }
    if (isPng) return 'png';
    if (matchPrefix(bytes, 0, 'RIFF') && matchPrefix(bytes, 8, 'WEBP')) return 'webp';
    if (matchPrefix(bytes, 0, 'GIF87a') || matchPrefix(bytes, 0, 'GIF89a')) return 'gif';
    if (bytes[0] === 0x42 && bytes[1] === 0x4d && bytes.length >= 26) return 'bmp';
    if (
      (bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 0x2a && bytes[3] === 0x00) ||
      (bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0x00 && bytes[3] === 0x2a)
    ) {
      return 'tiff';
    }
    return 'unknown';
  }

  function dmsToDecimal(dmsArray, ref) {
    if (!Array.isArray(dmsArray) || dmsArray.length < 3) return null;
    const deg = Number(dmsArray[0]);
    const min = Number(dmsArray[1]);
    const sec = Number(dmsArray[2]);
    if (![deg, min, sec].every(Number.isFinite)) return null;
    let decimal = deg + min / 60 + sec / 3600;
    if (ref === 'S' || ref === 'W') decimal = -decimal;
    return decimal;
  }

  function readTagValue(view, tiffBytes, baseOffset, entryOffset, littleEndian) {
    const type = view.getUint16(entryOffset + 2, littleEndian);
    const count = view.getUint32(entryOffset + 4, littleEndian);
    const unitSize = TYPE_SIZES[type];
    if (!unitSize || count === 0 || count > 65536) return null;

    const byteLen = unitSize * count;
    let valueOffset = entryOffset + 8;
    if (byteLen > 4) {
      const relOffset = view.getUint32(entryOffset + 8, littleEndian);
      valueOffset = baseOffset + relOffset;
    }
    if (valueOffset < baseOffset || valueOffset + byteLen > tiffBytes.length) {
      return null;
    }

    if (type === 2) {
      return readAscii(tiffBytes, valueOffset, count);
    }

    if (type === 7) {
      // UNDEFINED (e.g., UserComment starts with 8-byte encoding prefix)
      const slice = tiffBytes.subarray(valueOffset, valueOffset + byteLen);
      if (byteLen > 8 && matchPrefix(slice, 0, 'ASCII')) {
        return readAscii(slice, 8, slice.length - 8);
      }
      return utf8Decoder.decode(slice).replace(/\0+/g, '').trim();
    }

    const values = [];
    for (let i = 0; i < count; i++) {
      const pos = valueOffset + i * unitSize;
      if (type === 1 || type === 6) {
        values.push(type === 1 ? tiffBytes[pos] : view.getInt8(pos));
      } else if (type === 3 || type === 8) {
        values.push(type === 3 ? view.getUint16(pos, littleEndian) : view.getInt16(pos, littleEndian));
      } else if (type === 4 || type === 9) {
        values.push(type === 4 ? view.getUint32(pos, littleEndian) : view.getInt32(pos, littleEndian));
      } else if (type === 5 || type === 10) {
        const num = type === 5 ? view.getUint32(pos, littleEndian) : view.getInt32(pos, littleEndian);
        const den = type === 5 ? view.getUint32(pos + 4, littleEndian) : view.getInt32(pos + 4, littleEndian);
        values.push(den === 0 ? 0 : num / den);
      }
    }
    return count === 1 ? values[0] : values;
  }

  function formatExifScalar(tagId, value) {
    if (value === null || value === undefined || value === '') return '';
    if (tagId === 0x0112) return ORIENTATION_LABELS[value] || String(value);
    if (tagId === 0x829a && typeof value === 'number' && value > 0 && value < 1) {
      return `1/${Math.round(1 / value)}s`;
    }
    if (tagId === 0x829d && typeof value === 'number') {
      return `f/${Number(value.toFixed(1))}`;
    }
    if (tagId === 0x920a && typeof value === 'number') {
      return `${Number(value.toFixed(1))}mm`;
    }
    if (Array.isArray(value)) {
      return value.map((v) => (typeof v === 'number' ? Number(v.toFixed(4)) : String(v))).join(', ');
    }
    return String(value);
  }

  /**
   * Parses TIFF-formatted EXIF bytes (starting with 'II' or 'MM').
   * @param {Uint8Array} tiffBytes
   */
  function parseTiffExif(tiffBytes) {
    const tags = [];
    let orientation = 1;
    let hasThumbnail = false;
    const gpsRaw = {};

    if (!tiffBytes || tiffBytes.length < 8) {
      return { tags, orientation, hasThumbnail, gpsCoordinates: null };
    }

    const byteOrder = String.fromCharCode(tiffBytes[0], tiffBytes[1]);
    if (byteOrder !== 'II' && byteOrder !== 'MM') {
      return { tags, orientation, hasThumbnail, gpsCoordinates: null };
    }
    const littleEndian = byteOrder === 'II';
    const view = new DataView(tiffBytes.buffer, tiffBytes.byteOffset, tiffBytes.byteLength);
    if (view.getUint16(2, littleEndian) !== 0x002a) {
      return { tags, orientation, hasThumbnail, gpsCoordinates: null };
    }

    const ifd0Offset = view.getUint32(4, littleEndian);
    const visited = new Set();

    function walkIfd(ifdOffset, table, isGps) {
      if (!ifdOffset || ifdOffset + 2 > tiffBytes.length || visited.has(ifdOffset)) {
        return 0;
      }
      visited.add(ifdOffset);
      const count = view.getUint16(ifdOffset, littleEndian);
      if (count > 512) return 0;

      for (let i = 0; i < count; i++) {
        const entryOffset = ifdOffset + 2 + i * 12;
        if (entryOffset + 12 > tiffBytes.length) break;

        const tagId = view.getUint16(entryOffset, littleEndian);
        if (tagId === 0x8769) {
          const exifPtr = view.getUint32(entryOffset + 8, littleEndian);
          walkIfd(exifPtr, IFD_TAG_META, false);
          continue;
        }
        if (tagId === 0x8825) {
          const gpsPtr = view.getUint32(entryOffset + 8, littleEndian);
          walkIfd(gpsPtr, GPS_TAG_META, true);
          continue;
        }

        const val = readTagValue(view, tiffBytes, 0, entryOffset, littleEndian);
        if (val === null || val === '') continue;

        if (!isGps && tagId === 0x0112 && typeof val === 'number') {
          orientation = val;
        }
        if (isGps) {
          gpsRaw[tagId] = val;
        }

        const meta = table[tagId] || {
          name: `${isGps ? 'GPSTag' : 'EXIF'}_0x${tagId.toString(16).padStart(4, '0')}`,
          category: isGps ? 'GPS' : 'Technical',
          risk: isGps ? 'high' : 'low'
        };

        const formatted = formatExifScalar(tagId, val);
        if (formatted) {
          tags.push({
            source: 'EXIF',
            category: meta.category,
            key: meta.name,
            value: formatted,
            risk: meta.risk
          });
        }
      }

      const nextPtrOffset = ifdOffset + 2 + count * 12;
      if (nextPtrOffset + 4 <= tiffBytes.length) {
        return view.getUint32(nextPtrOffset, littleEndian);
      }
      return 0;
    }

    const ifd1Offset = walkIfd(ifd0Offset, IFD_TAG_META, false);
    if (ifd1Offset > 0 && ifd1Offset < tiffBytes.length) {
      hasThumbnail = true;
      tags.push({
        source: 'EXIF',
        category: 'Embedded',
        key: 'IFD1 Thumbnail',
        value: 'Embedded preview thumbnail present (may contain uncropped original)',
        risk: 'medium'
      });
    }

    let gpsCoordinates = null;
    const lat = dmsToDecimal(gpsRaw[0x0002], gpsRaw[0x0001] || 'N');
    const lon = dmsToDecimal(gpsRaw[0x0004], gpsRaw[0x0003] || 'E');
    if (lat !== null && lon !== null) {
      gpsCoordinates = {
        lat: Number(lat.toFixed(6)),
        lon: Number(lon.toFixed(6))
      };
      tags.unshift({
        source: 'EXIF',
        category: 'GPS',
        key: 'Decoded Coordinates',
        value: `${Math.abs(gpsCoordinates.lat).toFixed(6)}° ${gpsCoordinates.lat >= 0 ? 'N' : 'S'}, ${Math.abs(gpsCoordinates.lon).toFixed(6)}° ${gpsCoordinates.lon >= 0 ? 'E' : 'W'}`,
        risk: 'high'
      });
    }

    return { tags, orientation, hasThumbnail, gpsCoordinates };
  }

  function parseXmpTags(xmlText) {
    const tags = [];
    const patterns = [
      { key: 'XMP CreatorTool', category: 'Software', risk: 'low', regex: /<xmp:CreatorTool>([^<]+)<\/xmp:CreatorTool>|xmp:CreatorTool="([^"]+)"/i },
      { key: 'XMP Creator', category: 'Identity', risk: 'high', regex: /<dc:creator>[\s\S]*?<rdf:li[^>]*>([^<]+)<\/rdf:li>/i },
      { key: 'XMP CreateDate', category: 'Timestamp', risk: 'medium', regex: /<xmp:CreateDate>([^<]+)<\/xmp:CreateDate>|xmp:CreateDate="([^"]+)"/i },
      { key: 'XMP Author', category: 'Identity', risk: 'high', regex: /<pdf:Author>([^<]+)<\/pdf:Author>|tiff:Artist="([^"]+)"/i },
      { key: 'XMP GPSLatitude', category: 'GPS', risk: 'high', regex: /exif:GPSLatitude="([^"]+)"|<exif:GPSLatitude>([^<]+)<\/exif:GPSLatitude>/i },
      { key: 'XMP GPSLongitude', category: 'GPS', risk: 'high', regex: /exif:GPSLongitude="([^"]+)"|<exif:GPSLongitude>([^<]+)<\/exif:GPSLongitude>/i }
    ];

    for (const p of patterns) {
      const m = xmlText.match(p.regex);
      if (m) {
        const val = (m[1] || m[2] || '').trim();
        if (val) {
          tags.push({ source: 'XMP', category: p.category, key: p.key, value: val, risk: p.risk });
        }
      }
    }

    if (tags.length === 0 && xmlText.trim().length > 0) {
      tags.push({
        source: 'XMP',
        category: 'Embedded',
        key: 'XMP Packet',
        value: `${xmlText.length} chars embedded XML metadata`,
        risk: 'medium'
      });
    }
    return tags;
  }

  function parseJpegDimensions(bytes, pos, len) {
    if (pos + 9 <= bytes.length && len >= 7) {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const height = view.getUint16(pos + 5, false);
      const width = view.getUint16(pos + 7, false);
      return { width, height };
    }
    return null;
  }

  function scanJpegSegments(bytes) {
    const segments = [];
    let pos = 2; // skip SOI (FF D8)

    while (pos < bytes.length) {
      if (bytes[pos] !== 0xff) {
        pos += 1;
        continue;
      }
      while (pos + 1 < bytes.length && bytes[pos + 1] === 0xff) {
        pos += 1;
      }
      if (pos + 1 >= bytes.length) break;

      const marker = bytes[pos + 1];
      if (marker === 0x00) {
        pos += 2;
        continue;
      }

      // Standalone markers without length
      if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        segments.push({ marker, start: pos, end: pos + 2, dataStart: pos + 2, dataEnd: pos + 2 });
        pos += 2;
        if (marker === 0xd9) break;
        continue;
      }

      if (pos + 4 > bytes.length) break;
      const segLen = (bytes[pos + 2] << 8) | bytes[pos + 3];
      if (segLen < 2 || pos + 2 + segLen > bytes.length) {
        // Malformed tail; preserve remaining bytes as raw tail
        segments.push({ marker, start: pos, end: bytes.length, dataStart: pos + 2, dataEnd: bytes.length, raw: true });
        break;
      }

      const segEnd = pos + 2 + segLen;
      if (marker === 0xda) {
        // SOS: header followed by entropy-coded data until next non-stuffed, non-RST marker
        let scanPos = segEnd;
        while (scanPos < bytes.length - 1) {
          if (bytes[scanPos] === 0xff) {
            const next = bytes[scanPos + 1];
            if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) {
              scanPos += 2;
              continue;
            }
            if (next === 0xff) {
              scanPos += 1;
              continue;
            }
            break;
          }
          scanPos += 1;
        }
        if (scanPos >= bytes.length - 1) {
          scanPos = bytes.length;
        }
        segments.push({
          marker,
          start: pos,
          end: scanPos,
          dataStart: pos + 4,
          dataEnd: segEnd
        });
        pos = scanPos;
        continue;
      }

      segments.push({
        marker,
        start: pos,
        end: segEnd,
        dataStart: pos + 4,
        dataEnd: segEnd
      });
      pos = segEnd;
    }

    return segments;
  }

  function inspectJpeg(bytes) {
    const segments = scanJpegSegments(bytes);
    const tags = [];
    const foundSegments = [];
    const byteMap = [{ label: 'SOI', kind: 'safe', start: 0, end: 2, bytes: 2 }];
    let rawXmp = '';
    let width = 0;
    let height = 0;
    let orientation = 1;
    let gpsCoordinates = null;
    let metadataByteCount = 0;

    for (const seg of segments) {
      const m = seg.marker;
      const segSize = seg.end - seg.start;
      const payload = bytes.subarray(seg.dataStart, seg.dataEnd);

      // SOF0..SOF3, SOF5..SOF7, SOF9..SOF11
      if ((m >= 0xc0 && m <= 0xc3) || (m >= 0xc5 && m <= 0xc7) || (m >= 0xc9 && m <= 0xcb)) {
        const dims = parseJpegDimensions(bytes, seg.start, segSize);
        if (dims) {
          width = dims.width;
          height = dims.height;
        }
        byteMap.push({ label: `SOF${m - 0xc0}`, kind: 'safe', start: seg.start, end: seg.end, bytes: segSize });
        continue;
      }

      if (m === 0xe1) {
        metadataByteCount += segSize;
        if (payload.length >= 6 && matchPrefix(payload, 0, 'Exif') && payload[4] === 0 && payload[5] === 0) {
          foundSegments.push({ type: 'APP1 (EXIF)', bytes: segSize });
          byteMap.push({ label: 'APP1 EXIF', kind: 'privacy', start: seg.start, end: seg.end, bytes: segSize });
          const parsed = parseTiffExif(payload.subarray(6));
          tags.push(...parsed.tags);
          if (parsed.orientation) orientation = parsed.orientation;
          if (parsed.gpsCoordinates) gpsCoordinates = parsed.gpsCoordinates;
        } else if (matchPrefix(payload, 0, 'http://ns.adobe.com/xap/1.0/')) {
          foundSegments.push({ type: 'APP1 (XMP)', bytes: segSize });
          byteMap.push({ label: 'APP1 XMP', kind: 'privacy', start: seg.start, end: seg.end, bytes: segSize });
          const xml = utf8Decoder.decode(payload.subarray(29));
          rawXmp += (rawXmp ? '\n' : '') + xml.trim();
          tags.push(...parseXmpTags(xml));
        } else {
          foundSegments.push({ type: 'APP1', bytes: segSize });
          byteMap.push({ label: 'APP1', kind: 'privacy', start: seg.start, end: seg.end, bytes: segSize });
          tags.push({
            source: 'APP1',
            category: 'Embedded',
            key: 'APP1 Segment',
            value: `${payload.length} bytes application metadata`,
            risk: 'medium'
          });
        }
      } else if (m === 0xed) {
        metadataByteCount += segSize;
        foundSegments.push({ type: 'APP13 (IPTC/Photoshop)', bytes: segSize });
        byteMap.push({ label: 'APP13 IPTC', kind: 'privacy', start: seg.start, end: seg.end, bytes: segSize });
        tags.push({
          source: 'IPTC',
          category: 'Identity',
          key: 'APP13 IPTC / Photoshop',
          value: `${payload.length} bytes editorial/caption block`,
          risk: 'medium'
        });
      } else if (m === 0xfe) {
        metadataByteCount += segSize;
        foundSegments.push({ type: 'COM (Comment)', bytes: segSize });
        byteMap.push({ label: 'COM', kind: 'privacy', start: seg.start, end: seg.end, bytes: segSize });
        const text = utf8Decoder.decode(payload).replace(/\0+/g, '').trim();
        tags.push({
          source: 'COM',
          category: 'Comment',
          key: 'JPEG Comment',
          value: text || `${payload.length} bytes`,
          risk: 'medium'
        });
      } else if ((m >= 0xe3 && m <= 0xec) || m === 0xef) {
        metadataByteCount += segSize;
        foundSegments.push({ type: `APP${m - 0xe0}`, bytes: segSize });
        byteMap.push({ label: `APP${m - 0xe0}`, kind: 'privacy', start: seg.start, end: seg.end, bytes: segSize });
        tags.push({
          source: `APP${m - 0xe0}`,
          category: 'Embedded',
          key: `APP${m - 0xe0} Metadata`,
          value: `${payload.length} bytes vendor block`,
          risk: 'low'
        });
      } else if (m === 0xe2 && !matchPrefix(payload, 0, 'ICC_PROFILE')) {
        metadataByteCount += segSize;
        foundSegments.push({ type: 'APP2', bytes: segSize });
        byteMap.push({ label: 'APP2', kind: 'privacy', start: seg.start, end: seg.end, bytes: segSize });
        tags.push({
          source: 'APP2',
          category: 'Embedded',
          key: 'APP2 Extended Metadata',
          value: `${payload.length} bytes`,
          risk: 'low'
        });
      } else if (m === 0xda) {
        byteMap.push({ label: 'SOS Image Data', kind: 'image', start: seg.start, end: seg.end, bytes: segSize });
      } else if (m === 0xd9) {
        byteMap.push({ label: 'EOI', kind: 'safe', start: seg.start, end: seg.end, bytes: segSize });
      } else {
        const name = m === 0xe0 ? 'APP0 JFIF' : m === 0xe2 ? 'APP2 ICC' : m === 0xdb ? 'DQT' : m === 0xc4 ? 'DHT' : `0x${m.toString(16).toUpperCase()}`;
        byteMap.push({ label: name, kind: 'safe', start: seg.start, end: seg.end, bytes: segSize });
      }
    }

    const lastSeg = segments[segments.length - 1];
    const trailingBytes = lastSeg && lastSeg.marker === 0xd9 ? Math.max(0, bytes.length - lastSeg.end) : 0;
    if (trailingBytes > 0) {
      metadataByteCount += trailingBytes;
      foundSegments.push({ type: 'Trailing EOF Payload', bytes: trailingBytes });
      byteMap.push({ label: 'Trailing EOF', kind: 'privacy', start: lastSeg.end, end: bytes.length, bytes: trailingBytes });
      tags.push({
        source: 'EOF',
        category: 'Hidden Payload',
        key: 'Trailing Data After EOI',
        value: `${trailingBytes} suspicious bytes appended after JPEG EOI (0xFFD9)`,
        risk: 'high'
      });
    }

    return { width, height, orientation, gpsCoordinates, metadataByteCount, tags, segments: foundSegments, byteMap, rawXmp, trailingBytes, rawSegments: segments };
  }

  function scanPngChunks(bytes) {
    const chunks = [];
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let pos = 8;

    while (pos + 12 <= bytes.length) {
      const length = view.getUint32(pos, false);
      if (pos + 12 + length > bytes.length) break;
      const type = String.fromCharCode(bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]);
      chunks.push({
        type,
        start: pos,
        end: pos + 12 + length,
        dataStart: pos + 8,
        dataEnd: pos + 8 + length
      });
      pos += 12 + length;
      if (type === 'IEND') break;
    }

    return chunks;
  }

  function inspectPng(bytes) {
    const chunks = scanPngChunks(bytes);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const tags = [];
    const foundSegments = [];
    const byteMap = [{ label: 'PNG Sig', kind: 'safe', start: 0, end: 8, bytes: 8 }];
    let rawXmp = '';
    let width = 0;
    let height = 0;
    let orientation = 1;
    let gpsCoordinates = null;
    let metadataByteCount = 0;

    for (const chunk of chunks) {
      const chunkLen = chunk.end - chunk.start;
      const data = bytes.subarray(chunk.dataStart, chunk.dataEnd);
      if (chunk.type === 'IHDR' && data.length >= 8) {
        width = view.getUint32(chunk.dataStart, false);
        height = view.getUint32(chunk.dataStart + 4, false);
        byteMap.push({ label: 'IHDR', kind: 'safe', start: chunk.start, end: chunk.end, bytes: chunkLen });
      } else if (chunk.type === 'tEXt') {
        metadataByteCount += chunkLen;
        foundSegments.push({ type: 'tEXt', bytes: chunkLen });
        byteMap.push({ label: 'tEXt', kind: 'privacy', start: chunk.start, end: chunk.end, bytes: chunkLen });
        const nul = data.indexOf(0);
        const key = nul >= 0 ? latinDecoder.decode(data.subarray(0, nul)) : 'Text';
        const val = nul >= 0 ? latinDecoder.decode(data.subarray(nul + 1)) : latinDecoder.decode(data);
        const risk = /author|email|path|user|gps|location|secret|owner|device/i.test(key) ? 'high' : 'medium';
        tags.push({ source: 'PNG tEXt', category: 'Text Chunk', key, value: val, risk });
      } else if (chunk.type === 'iTXt') {
        metadataByteCount += chunkLen;
        foundSegments.push({ type: 'iTXt', bytes: chunkLen });
        byteMap.push({ label: 'iTXt', kind: 'privacy', start: chunk.start, end: chunk.end, bytes: chunkLen });
        const nul1 = data.indexOf(0);
        const key = nul1 >= 0 ? utf8Decoder.decode(data.subarray(0, nul1)) : 'iTXt';
        let cursor = nul1 >= 0 ? nul1 + 3 : 0;
        const nulLang = cursor < data.length ? data.indexOf(0, cursor) : -1;
        if (nulLang >= 0) cursor = nulLang + 1;
        const nulTrans = cursor < data.length ? data.indexOf(0, cursor) : -1;
        if (nulTrans >= 0) cursor = nulTrans + 1;
        const text = utf8Decoder.decode(data.subarray(cursor));
        if (/<\?xpacket|<x:xmpmeta/i.test(text)) {
          rawXmp += (rawXmp ? '\n' : '') + text.trim();
          tags.push(...parseXmpTags(text));
        } else {
          tags.push({
            source: 'PNG iTXt',
            category: 'Text Chunk',
            key,
            value: text.slice(0, 220),
            risk: 'medium'
          });
        }
      } else if (chunk.type === 'zTXt') {
        metadataByteCount += chunkLen;
        foundSegments.push({ type: 'zTXt', bytes: chunkLen });
        byteMap.push({ label: 'zTXt', kind: 'privacy', start: chunk.start, end: chunk.end, bytes: chunkLen });
        const nul = data.indexOf(0);
        const key = nul >= 0 ? latinDecoder.decode(data.subarray(0, nul)) : 'zTXt';
        tags.push({
          source: 'PNG zTXt',
          category: 'Text Chunk',
          key,
          value: `Compressed text payload (${data.length} bytes)`,
          risk: 'medium'
        });
      } else if (chunk.type === 'eXIf') {
        metadataByteCount += chunkLen;
        foundSegments.push({ type: 'eXIf', bytes: chunkLen });
        byteMap.push({ label: 'eXIf', kind: 'privacy', start: chunk.start, end: chunk.end, bytes: chunkLen });
        const tiff = matchPrefix(data, 0, 'Exif') && data.length > 6 ? data.subarray(6) : data;
        const parsed = parseTiffExif(tiff);
        tags.push(...parsed.tags);
        if (parsed.orientation) orientation = parsed.orientation;
        if (parsed.gpsCoordinates) gpsCoordinates = parsed.gpsCoordinates;
      } else if (chunk.type === 'tIME' && data.length >= 7) {
        metadataByteCount += chunkLen;
        foundSegments.push({ type: 'tIME', bytes: chunkLen });
        byteMap.push({ label: 'tIME', kind: 'privacy', start: chunk.start, end: chunk.end, bytes: chunkLen });
        const year = (data[0] << 8) | data[1];
        const iso = `${year}-${String(data[2]).padStart(2, '0')}-${String(data[3]).padStart(2, '0')} ${String(data[4]).padStart(2, '0')}:${String(data[5]).padStart(2, '0')}:${String(data[6]).padStart(2, '0')} UTC`;
        tags.push({ source: 'PNG tIME', category: 'Timestamp', key: 'ModificationTime', value: iso, risk: 'medium' });
      } else {
        byteMap.push({
          label: chunk.type,
          kind: chunk.type === 'IDAT' ? 'image' : 'safe',
          start: chunk.start,
          end: chunk.end,
          bytes: chunkLen
        });
      }
    }

    const lastChunk = chunks[chunks.length - 1];
    const trailingBytes = lastChunk && lastChunk.type === 'IEND' ? Math.max(0, bytes.length - lastChunk.end) : 0;
    if (trailingBytes > 0) {
      metadataByteCount += trailingBytes;
      foundSegments.push({ type: 'Trailing EOF Payload', bytes: trailingBytes });
      byteMap.push({ label: 'Trailing EOF', kind: 'privacy', start: lastChunk.end, end: bytes.length, bytes: trailingBytes });
      tags.push({
        source: 'EOF',
        category: 'Hidden Payload',
        key: 'Trailing Data After IEND',
        value: `${trailingBytes} suspicious bytes appended after PNG IEND chunk`,
        risk: 'high'
      });
    }

    return { width, height, orientation, gpsCoordinates, metadataByteCount, tags, segments: foundSegments, byteMap, rawXmp, trailingBytes, rawChunks: chunks };
  }

  function scanWebpChunks(bytes) {
    const chunks = [];
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let pos = 12;

    while (pos + 8 <= bytes.length) {
      const type = String.fromCharCode(bytes[pos], bytes[pos + 1], bytes[pos + 2], bytes[pos + 3]);
      const size = view.getUint32(pos + 4, true);
      const paddedSize = size + (size & 1);
      const end = Math.min(bytes.length, pos + 8 + paddedSize);
      chunks.push({
        type,
        start: pos,
        end,
        dataStart: pos + 8,
        dataEnd: Math.min(bytes.length, pos + 8 + size)
      });
      pos = end;
    }
    return chunks;
  }

  function inspectWebp(bytes) {
    const chunks = scanWebpChunks(bytes);
    const tags = [];
    const foundSegments = [];
    const byteMap = [{ label: 'RIFF WEBP', kind: 'safe', start: 0, end: 12, bytes: 12 }];
    let rawXmp = '';
    let width = 0;
    let height = 0;
    let orientation = 1;
    let gpsCoordinates = null;
    let metadataByteCount = 0;
    let animated = false;

    for (const chunk of chunks) {
      const chunkLen = chunk.end - chunk.start;
      const data = bytes.subarray(chunk.dataStart, chunk.dataEnd);
      if (chunk.type === 'VP8X' && data.length >= 10) {
        if ((data[0] & 0x02) !== 0) animated = true;
        width = 1 + (data[4] | (data[5] << 8) | (data[6] << 16));
        height = 1 + (data[7] | (data[8] << 8) | (data[9] << 16));
        byteMap.push({ label: 'VP8X', kind: 'safe', start: chunk.start, end: chunk.end, bytes: chunkLen });
      } else if (chunk.type === 'ANMF' || chunk.type === 'ANIM') {
        animated = true;
        byteMap.push({ label: chunk.type, kind: 'image', start: chunk.start, end: chunk.end, bytes: chunkLen });
      } else if (chunk.type === 'EXIF') {
        metadataByteCount += chunkLen;
        foundSegments.push({ type: 'EXIF', bytes: chunkLen });
        byteMap.push({ label: 'EXIF', kind: 'privacy', start: chunk.start, end: chunk.end, bytes: chunkLen });
        const tiff = matchPrefix(data, 0, 'Exif') && data.length > 6 ? data.subarray(6) : data;
        const parsed = parseTiffExif(tiff);
        tags.push(...parsed.tags);
        if (parsed.orientation) orientation = parsed.orientation;
        if (parsed.gpsCoordinates) gpsCoordinates = parsed.gpsCoordinates;
      } else if (chunk.type === 'XMP ') {
        metadataByteCount += chunkLen;
        foundSegments.push({ type: 'XMP ', bytes: chunkLen });
        byteMap.push({ label: 'XMP', kind: 'privacy', start: chunk.start, end: chunk.end, bytes: chunkLen });
        const xml = utf8Decoder.decode(data);
        rawXmp += (rawXmp ? '\n' : '') + xml.trim();
        tags.push(...parseXmpTags(xml));
      } else {
        byteMap.push({
          label: chunk.type.trim(),
          kind: chunk.type.startsWith('VP8') || chunk.type === 'ALPH' ? 'image' : 'safe',
          start: chunk.start,
          end: chunk.end,
          bytes: chunkLen
        });
      }
    }

    return { width, height, orientation, gpsCoordinates, metadataByteCount, tags, segments: foundSegments, byteMap, rawXmp, animated, rawChunks: chunks };
  }

  function skipGifSubBlocks(bytes, start) {
    let pos = start;
    while (pos < bytes.length) {
      const len = bytes[pos++];
      if (len === 0) break;
      pos = Math.min(bytes.length, pos + len);
    }
    return pos;
  }

  function scanGifBlocks(bytes) {
    const width = bytes.length >= 10 ? bytes[6] | (bytes[7] << 8) : 0;
    const height = bytes.length >= 10 ? bytes[8] | (bytes[9] << 8) : 0;
    const packed = bytes.length >= 11 ? bytes[10] : 0;
    const gctSize = (packed & 0x80) !== 0 ? 3 * (1 << ((packed & 0x07) + 1)) : 0;
    let pos = Math.min(bytes.length, 13 + gctSize);

    const blocks = [];
    while (pos < bytes.length) {
      const marker = bytes[pos];
      if (marker === 0x3b) {
        blocks.push({ type: 'TRAILER', start: pos, end: pos + 1 });
        break;
      }
      if (marker === 0x2c && pos + 10 <= bytes.length) {
        const lPacked = bytes[pos + 9];
        const lctSize = (lPacked & 0x80) !== 0 ? 3 * (1 << ((lPacked & 0x07) + 1)) : 0;
        let cur = Math.min(bytes.length, pos + 10 + lctSize + 1); // +1 LZW min code size
        cur = skipGifSubBlocks(bytes, cur);
        blocks.push({ type: 'IMAGE', start: pos, end: cur });
        pos = cur;
      } else if (marker === 0x21 && pos + 2 < bytes.length) {
        const label = bytes[pos + 1];
        const end = skipGifSubBlocks(bytes, pos + 2);
        blocks.push({ type: 'EXT', label, start: pos, end });
        pos = end;
      } else {
        break;
      }
    }
    return { width, height, headerEnd: Math.min(bytes.length, 13 + gctSize), blocks };
  }

  function inspectGif(bytes) {
    const scanned = scanGifBlocks(bytes);
    const tags = [];
    const foundSegments = [];
    const byteMap = [{ label: 'GIF Header/GCT', kind: 'safe', start: 0, end: scanned.headerEnd, bytes: scanned.headerEnd }];
    let metadataByteCount = 0;
    let frameCount = 0;
    let rawXmp = '';

    for (const blk of scanned.blocks) {
      const len = blk.end - blk.start;
      if (blk.type === 'IMAGE') {
        frameCount += 1;
        byteMap.push({ label: 'GIF Pixels', kind: 'image', start: blk.start, end: blk.end, bytes: len });
      } else if (blk.type === 'EXT' && blk.label === 0xfe) {
        metadataByteCount += len;
        foundSegments.push({ type: 'Comment', bytes: len });
        byteMap.push({ label: 'Comment', kind: 'privacy', start: blk.start, end: blk.end, bytes: len });
        const rawText = latinDecoder.decode(bytes.subarray(blk.start + 3, Math.max(blk.start + 3, blk.end - 1))).replace(/[^\x20-\x7E\r\n]/g, ' ').trim();
        tags.push({
          source: 'GIF 0xFE',
          category: 'Identity',
          key: 'GIF Comment Extension',
          value: rawText.slice(0, 140) || `${len} bytes comment`,
          risk: 'medium'
        });
      } else if (blk.type === 'EXT' && blk.label === 0xff) {
        const appId = latinDecoder.decode(bytes.subarray(blk.start + 3, Math.min(blk.end, blk.start + 14)));
        if (appId.startsWith('XMP DataXMP')) {
          metadataByteCount += len;
          foundSegments.push({ type: 'XMP', bytes: len });
          byteMap.push({ label: 'XMP', kind: 'privacy', start: blk.start, end: blk.end, bytes: len });
          const bodyText = utf8Decoder.decode(bytes.subarray(blk.start + 14, blk.end));
          rawXmp += bodyText;
          const xmpTags = parseXmpTags(bodyText);
          if (xmpTags.length > 0) {
            tags.push(...xmpTags);
          } else {
            tags.push({
              source: 'GIF XMP',
              category: 'Embedded',
              key: 'XMP Application Extension',
              value: `${len} bytes XMP metadata packet`,
              risk: 'medium'
            });
          }
        } else {
          byteMap.push({ label: 'NETSCAPE/App', kind: 'safe', start: blk.start, end: blk.end, bytes: len });
        }
      }
    }

    return {
      width: scanned.width,
      height: scanned.height,
      orientation: 1,
      gpsCoordinates: null,
      metadataByteCount,
      tags,
      segments: foundSegments,
      byteMap,
      rawXmp,
      animated: frameCount > 1
    };
  }

  function inspectBmp(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const width = Math.abs(view.getInt32(18, true));
    const height = Math.abs(view.getInt32(22, true));
    return {
      width,
      height,
      orientation: 1,
      gpsCoordinates: null,
      metadataByteCount: 0,
      tags: [],
      segments: [],
      byteMap: [
        { label: 'BMP Header', kind: 'safe', start: 0, end: Math.min(bytes.length, 54), bytes: Math.min(bytes.length, 54) },
        ...(bytes.length > 54 ? [{ label: 'Pixels', kind: 'image', start: 54, end: bytes.length, bytes: bytes.length - 54 }] : [])
      ],
      rawXmp: ''
    };
  }

  function inspectTiff(bytes) {
    const parsed = parseTiffExif(bytes);
    return {
      width: 0,
      height: 0,
      orientation: parsed.orientation || 1,
      gpsCoordinates: parsed.gpsCoordinates || null,
      metadataByteCount: parsed.tags.length > 0 ? bytes.length : 0,
      tags: parsed.tags,
      segments: parsed.tags.length > 0 ? [{ type: 'TIFF IFD', bytes: bytes.length }] : [],
      byteMap: [{ label: 'TIFF IFD/Image', kind: parsed.tags.length > 0 ? 'privacy' : 'image', start: 0, end: bytes.length, bytes: bytes.length }],
      rawXmp: ''
    };
  }

  function computeRiskLevel(tags) {
    if (!tags || tags.length === 0) return 'clean';
    if (tags.some((t) => t.risk === 'high')) return 'high';
    if (tags.some((t) => t.risk === 'medium')) return 'medium';
    return 'low';
  }

  /**
   * Inspects JPEG, PNG, WebP, GIF, BMP, or TIFF binary bytes and extracts privacy metadata.
   * @param {Uint8Array} inputBytes
   */
  function inspectImageMetadata(inputBytes) {
    const bytes = inputBytes instanceof Uint8Array ? inputBytes : new Uint8Array(inputBytes);
    const format = detectFormat(bytes);

    let details = {
      width: 0,
      height: 0,
      orientation: 1,
      gpsCoordinates: null,
      metadataByteCount: 0,
      tags: [],
      segments: [],
      byteMap: [],
      rawXmp: '',
      animated: false
    };

    if (format === 'jpeg') details = inspectJpeg(bytes);
    else if (format === 'png') details = inspectPng(bytes);
    else if (format === 'webp') details = inspectWebp(bytes);
    else if (format === 'gif') details = inspectGif(bytes);
    else if (format === 'bmp') details = inspectBmp(bytes);
    else if (format === 'tiff') details = inspectTiff(bytes);

    const riskLevel = computeRiskLevel(details.tags);
    return {
      format,
      byteLength: bytes.length,
      width: details.width,
      height: details.height,
      orientation: details.orientation,
      gpsCoordinates: details.gpsCoordinates,
      metadataByteCount: details.metadataByteCount,
      riskLevel,
      tags: details.tags,
      segments: details.segments,
      byteMap: details.byteMap || [],
      rawXmp: details.rawXmp || '',
      trailingBytes: details.trailingBytes || 0,
      animated: Boolean(details.animated)
    };
  }

  function pureSha256Hex(bytes) {
    const K = new Uint32Array([
      0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
      0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
      0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
      0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
      0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
      0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
      0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
    ]);
    const H = new Uint32Array([
      0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
      0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
    ]);
    const rotr = (v, n) => (v >>> n) | (v << (32 - n));
    const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
    const padded = new Uint8Array(paddedLen);
    padded.set(bytes, 0);
    padded[bytes.length] = 0x80;
    const bitLen = bytes.length * 8;
    const pv = new DataView(padded.buffer);
    pv.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
    pv.setUint32(paddedLen - 4, bitLen >>> 0, false);

    const W = new Uint32Array(64);
    for (let off = 0; off < paddedLen; off += 64) {
      for (let i = 0; i < 16; i++) W[i] = pv.getUint32(off + i * 4, false);
      for (let i = 16; i < 64; i++) {
        const s0 = rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3);
        const s1 = rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10);
        W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
      }
      let [a, b, c, d, e, f, g, h] = H;
      for (let i = 0; i < 64; i++) {
        const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        const ch = (e & f) ^ (~e & g);
        const temp1 = (h + S1 + ch + K[i] + W[i]) >>> 0;
        const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const temp2 = (S0 + maj) >>> 0;
        h = g;
        g = f;
        f = e;
        e = (d + temp1) >>> 0;
        d = c;
        c = b;
        b = a;
        a = (temp1 + temp2) >>> 0;
      }
      H[0] = (H[0] + a) >>> 0;
      H[1] = (H[1] + b) >>> 0;
      H[2] = (H[2] + c) >>> 0;
      H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0;
      H[5] = (H[5] + f) >>> 0;
      H[6] = (H[6] + g) >>> 0;
      H[7] = (H[7] + h) >>> 0;
    }
    return Array.from(H).map((x) => x.toString(16).padStart(8, '0')).join('');
  }

  async function sha256Hex(inputBytes) {
    const bytes = inputBytes instanceof Uint8Array ? inputBytes : new Uint8Array(inputBytes);
    if (typeof crypto !== 'undefined' && crypto.subtle && typeof crypto.subtle.digest === 'function') {
      try {
        const digest = await crypto.subtle.digest('SHA-256', bytes);
        return Array.from(new Uint8Array(digest))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('');
      } catch {
        // Fallback cleanly to pure JS SHA-256 in restricted contexts
      }
    }
    return pureSha256Hex(bytes);
  }

  function concatSlices(slices) {
    let total = 0;
    for (const s of slices) total += s.length;
    const out = new Uint8Array(total);
    let offset = 0;
    for (const s of slices) {
      out.set(s, offset);
      offset += s.length;
    }
    return out;
  }

  /**
   * Losslessly strips metadata segments/chunks from JPEG, PNG, or WebP without re-encoding image pixels.
   * @param {Uint8Array} inputBytes
   * @param {{ preserveColorProfile?: boolean }} [options]
   */
  function scrubImageMetadata(inputBytes, options = {}) {
    const bytes = inputBytes instanceof Uint8Array ? inputBytes : new Uint8Array(inputBytes);
    const preserveColorProfile = options.preserveColorProfile !== false;
    const reportBefore = inspectImageMetadata(bytes);

    let outBytes = bytes;

    if (reportBefore.format === 'jpeg') {
      const segments = scanJpegSegments(bytes);
      const kept = [new Uint8Array([0xff, 0xd8])];
      for (const seg of segments) {
        const m = seg.marker;
        const payload = bytes.subarray(seg.dataStart, seg.dataEnd);
        const isPrivacyApp =
          m === 0xe1 ||
          m === 0xed ||
          m === 0xfe ||
          (m >= 0xe3 && m <= 0xec) ||
          m === 0xef;
        const isNonIccApp2 = m === 0xe2 && (!preserveColorProfile || !matchPrefix(payload, 0, 'ICC_PROFILE'));
        if (isPrivacyApp || isNonIccApp2) continue;
        kept.push(bytes.subarray(seg.start, seg.end));
      }
      outBytes = concatSlices(kept);
    } else if (reportBefore.format === 'png') {
      const chunks = scanPngChunks(bytes);
      const kept = [bytes.subarray(0, 8)];
      const STRIP_TYPES = new Set(['tEXt', 'zTXt', 'iTXt', 'eXIf', 'tIME']);
      const COLOR_TYPES = new Set(['sRGB', 'gAMA', 'cHRM', 'iCCP']);

      for (const chunk of chunks) {
        if (STRIP_TYPES.has(chunk.type)) continue;
        if (!preserveColorProfile && COLOR_TYPES.has(chunk.type)) continue;
        kept.push(bytes.subarray(chunk.start, chunk.end));
      }
      outBytes = concatSlices(kept);
    } else if (reportBefore.format === 'webp') {
      const chunks = scanWebpChunks(bytes);
      const bodySlices = [];
      let stripIcc = !preserveColorProfile;

      for (const chunk of chunks) {
        if (chunk.type === 'EXIF' || chunk.type === 'XMP ') continue;
        if (stripIcc && chunk.type === 'ICCP') continue;
        if (chunk.type === 'VP8X' && chunk.end - chunk.start >= 18) {
          const cloned = new Uint8Array(bytes.subarray(chunk.start, chunk.end));
          // Clear EXIF (0x08) and XMP (0x04) bits, and ICC (0x20) if stripped
          cloned[8] &= ~(0x08 | 0x04 | (stripIcc ? 0x20 : 0));
          bodySlices.push(cloned);
        } else {
          bodySlices.push(bytes.subarray(chunk.start, chunk.end));
        }
      }

      const body = concatSlices(bodySlices);
      outBytes = new Uint8Array(12 + body.length);
      outBytes.set(bytes.subarray(0, 12), 0);
      const view = new DataView(outBytes.buffer);
      view.setUint32(4, 4 + body.length, true);
      outBytes.set(body, 12);
    } else if (reportBefore.format === 'gif') {
      const scanned = scanGifBlocks(bytes);
      const kept = [bytes.subarray(0, scanned.headerEnd)];
      for (const blk of scanned.blocks) {
        if (blk.type === 'EXT' && blk.label === 0xfe) continue;
        if (blk.type === 'EXT' && blk.label === 0xff) {
          const appId = latinDecoder.decode(bytes.subarray(blk.start + 3, Math.min(blk.end, blk.start + 14)));
          if (appId.startsWith('XMP DataXMP')) continue;
        }
        kept.push(bytes.subarray(blk.start, blk.end));
      }
      outBytes = concatSlices(kept);
    }

    const reportAfter = inspectImageMetadata(outBytes);
    return {
      bytes: outBytes,
      format: reportBefore.format,
      strippedBytes: Math.max(0, bytes.length - outBytes.length),
      removedCount: Math.max(0, reportBefore.tags.length - reportAfter.tags.length),
      orientationWarning: reportBefore.orientation > 1 ? reportBefore.orientation : null,
      reportBefore,
      reportAfter
    };
  }

  /**
   * Builds a PNG byte buffer with embedded tEXt chunks (used for demo generation & testing).
   */
  function injectPngTextChunks(pngBytes, entries) {
    const chunks = scanPngChunks(pngBytes);
    const outSlices = [pngBytes.subarray(0, 8)];
    const encoder = new TextEncoder();

    let injected = false;
    for (const chunk of chunks) {
      if (!injected && chunk.type === 'IDAT') {
        for (const [key, val] of entries) {
          const keyBytes = encoder.encode(key);
          const valBytes = encoder.encode(val);
          const data = new Uint8Array(keyBytes.length + 1 + valBytes.length);
          data.set(keyBytes, 0);
          data[keyBytes.length] = 0;
          data.set(valBytes, keyBytes.length + 1);

          const typeBytes = encoder.encode('tEXt');
          const fullChunk = new Uint8Array(12 + data.length);
          const view = new DataView(fullChunk.buffer);
          view.setUint32(0, data.length, false);
          fullChunk.set(typeBytes, 4);
          fullChunk.set(data, 8);
          view.setUint32(8 + data.length, crc32Pair(typeBytes, data), false);
          outSlices.push(fullChunk);
        }
        injected = true;
      }
      outSlices.push(pngBytes.subarray(chunk.start, chunk.end));
    }

    return concatSlices(outSlices);
  }

  /**
   * Inserts a JPEG APP1 segment immediately after SOI (0xFF 0xD8).
   */
  function injectJpegApp1(jpegBytes, payloadBytes) {
    const segLen = payloadBytes.length + 2;
    const app1 = new Uint8Array(4 + payloadBytes.length);
    app1[0] = 0xff;
    app1[1] = 0xe1;
    app1[2] = (segLen >> 8) & 0xff;
    app1[3] = segLen & 0xff;
    app1.set(payloadBytes, 4);

    return concatSlices([jpegBytes.subarray(0, 2), app1, jpegBytes.subarray(2)]);
  }

  return {
    detectFormat,
    parseTiffExif,
    inspectImageMetadata,
    scrubImageMetadata,
    injectPngTextChunks,
    injectJpegApp1,
    sha256Hex
  };
});
