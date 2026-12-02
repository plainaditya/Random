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
  const latinDecoder = new TextDecoder('iso-8859-1');

  const CONTAINER_BOXES = new Set([
    'moov', 'trak', 'mdia', 'minf', 'stbl', 'udta', 'meta', 'ilst', 'edts', 'dinf'
  ]);

  const MP4_ITUNES_TAGS = {
    '\u00a9nam': { name: 'Title', category: 'Identity', risk: 'medium' },
    '\u00a9ART': { name: 'Artist', category: 'Identity', risk: 'high' },
    '\u00a9alb': { name: 'Album', category: 'Identity', risk: 'medium' },
    '\u00a9day': { name: 'CreationDate', category: 'Timestamp', risk: 'medium' },
    '\u00a9too': { name: 'EncoderTool', category: 'Software', risk: 'low' },
    '\u00a9cmt': { name: 'Comment', category: 'Comment', risk: 'medium' },
    '\u00a9xyz': { name: 'GPSCoordinates', category: 'GPS', risk: 'high' },
    'aART': { name: 'AlbumArtist', category: 'Identity', risk: 'high' },
    'desc': { name: 'Description', category: 'Identity', risk: 'medium' },
    'ldes': { name: 'LongDescription', category: 'Identity', risk: 'medium' },
    'purd': { name: 'PurchaseDate', category: 'Timestamp', risk: 'high' },
    'ownr': { name: 'Owner', category: 'Identity', risk: 'high' },
    'apID': { name: 'AccountID', category: 'Identity', risk: 'high' }
  };

  const WAV_INFO_TAGS = {
    IART: { name: 'Artist', category: 'Identity', risk: 'high' },
    ICRD: { name: 'CreationDate', category: 'Timestamp', risk: 'medium' },
    ISFT: { name: 'Software', category: 'Software', risk: 'low' },
    ICMT: { name: 'Comment', category: 'Comment', risk: 'medium' },
    INAM: { name: 'Title', category: 'Identity', risk: 'medium' },
    ICOP: { name: 'Copyright', category: 'Identity', risk: 'medium' },
    ITCH: { name: 'Technician', category: 'Identity', risk: 'high' },
    ISRC: { name: 'Source', category: 'Device', risk: 'medium' }
  };

  function readFourCC(bytes, offset) {
    return latinDecoder.decode(bytes.subarray(offset, offset + 4));
  }

  function detectMediaFormat(bytes) {
    if (!bytes || typeof bytes.length !== 'number' || bytes.length < 12) return 'unknown';
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    // ISO-BMFF (MP4 / MOV / M4A)
    if (readFourCC(u8, 4) === 'ftyp') return 'mp4';
    // RIFF WAVE
    if (readFourCC(u8, 0) === 'RIFF' && readFourCC(u8, 8) === 'WAVE') return 'wav';
    // MP3 ID3v2 header or MPEG frame sync
    if (u8[0] === 0x49 && u8[1] === 0x44 && u8[2] === 0x33) return 'mp3';
    if (u8[0] === 0xff && (u8[1] & 0xe0) === 0xe0) return 'mp3';
    return 'unknown';
  }

  function parseIso6709(text) {
    const m = String(text || '').match(/([+-]\d+(?:\.\d+)?)([+-]\d+(?:\.\d+)?)/);
    if (!m) return null;
    const lat = Number(m[1]);
    const lon = Number(m[2]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    return { lat: Number(lat.toFixed(6)), lon: Number(lon.toFixed(6)) };
  }

  function scanIsoBmffBoxes(bytes, start, end, depth = 0) {
    const boxes = [];
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let pos = start;

    while (pos + 8 <= end && depth < 10) {
      let size = view.getUint32(pos, false);
      const type = readFourCC(bytes, pos + 4);
      let headerSize = 8;

      if (size === 1 && pos + 16 <= end) {
        const hi = view.getUint32(pos + 8, false);
        const lo = view.getUint32(pos + 12, false);
        size = hi * 4294967296 + lo;
        headerSize = 16;
      } else if (size === 0) {
        size = end - pos;
      }

      if (size < headerSize || pos + size > end) break;

      const boxEnd = pos + size;
      const node = {
        type,
        start: pos,
        end: boxEnd,
        headerSize,
        dataStart: pos + headerSize,
        children: []
      };

      if (CONTAINER_BOXES.has(type)) {
        // 'meta' FullBox starts with 4-byte version+flags before nested boxes (unless QuickTime non-fullbox)
        let childStart = node.dataStart;
        if (type === 'meta' && childStart + 8 <= boxEnd) {
          const maybeChildSize = view.getUint32(childStart + 4, false);
          const maybeChildType = readFourCC(bytes, childStart + 8);
          if (/^[a-zA-Z0-9 ]{4}$/.test(maybeChildType) && maybeChildSize >= 8 && childStart + 4 + maybeChildSize <= boxEnd) {
            childStart += 4;
          }
        }
        node.children = scanIsoBmffBoxes(bytes, childStart, boxEnd, depth + 1);
      }

      boxes.push(node);
      pos = boxEnd;
    }

    return boxes;
  }

  function formatMacEpoch(secondsSince1904) {
    if (!secondsSince1904 || secondsSince1904 < 2082844800) return '';
    const unixMs = (secondsSince1904 - 2082844800) * 1000;
    const d = new Date(unixMs);
    if (Number.isNaN(d.getTime())) return '';
    return d.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
  }

  function inspectMp4(bytes) {
    const boxes = scanIsoBmffBoxes(bytes, 0, bytes.length);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const tags = [];
    const byteMap = [];
    let gpsCoordinates = null;
    let metadataByteCount = 0;

    function walk(boxList, path) {
      for (const b of boxList) {
        const curPath = path ? `${path}/${b.type}` : b.type;
        const size = b.end - b.start;

        if (!path) {
          const isPrivacyRoot = b.type === 'udta' || b.type === 'meta' || b.type === 'uuid';
          byteMap.push({
            label: b.type,
            kind: b.type === 'mdat' ? 'image' : isPrivacyRoot ? 'privacy' : 'safe',
            start: b.start,
            end: b.end,
            bytes: size
          });
        }

        if (b.type === 'mvhd' && b.dataStart + 12 <= b.end) {
          const version = bytes[b.dataStart];
          const creation = version === 0 ? view.getUint32(b.dataStart + 4, false) : 0;
          const iso = formatMacEpoch(creation);
          if (iso) {
            tags.push({ source: 'MP4 mvhd', category: 'Timestamp', key: 'MovieCreationTime', value: iso, risk: 'medium' });
          }
        }

        if (b.type === 'udta' || b.type === 'meta' || b.type === 'uuid') {
          if (path === 'moov') {
            metadataByteCount += size;
          }
        }

        // QuickTime / Apple ©xyz or iTunes ilst atoms
        if (b.type === '\u00a9xyz' || path.endsWith('ilst')) {
          const metaInfo = MP4_ITUNES_TAGS[b.type] || {
            name: b.type.replace(/[^\x20-\x7E]/g, '?'),
            category: 'Embedded',
            risk: 'medium'
          };
          let valText = '';
          const dataChild = b.children.find((c) => c.type === 'data');
          if (dataChild && dataChild.dataStart + 8 <= dataChild.end) {
            valText = utf8Decoder.decode(bytes.subarray(dataChild.dataStart + 8, dataChild.end)).replace(/\0+/g, '').trim();
          } else if (b.dataStart + 4 <= b.end) {
            // Classic QuickTime string length(u16)+lang(u16)+utf8
            const strLen = view.getUint16(b.dataStart, false);
            if (b.dataStart + 4 + strLen <= b.end) {
              valText = utf8Decoder.decode(bytes.subarray(b.dataStart + 4, b.dataStart + 4 + strLen)).trim();
            } else {
              valText = utf8Decoder.decode(bytes.subarray(b.dataStart, b.end)).replace(/[^\x20-\x7E]/g, '').trim();
            }
          }

          if (valText) {
            if (b.type === '\u00a9xyz') {
              const parsedGps = parseIso6709(valText);
              if (parsedGps) gpsCoordinates = parsedGps;
            }
            tags.push({
              source: `MP4 ${curPath}`,
              category: metaInfo.category,
              key: metaInfo.name,
              value: valText,
              risk: metaInfo.risk
            });
          }
        }

        // QuickTime keys/mdta or free-form © strings directly under udta
        if (path.endsWith('udta') && b.type.startsWith('\u00a9') && b.type !== '\u00a9xyz' && b.dataStart + 4 <= b.end) {
          const strLen = view.getUint16(b.dataStart, false);
          if (strLen > 0 && b.dataStart + 4 + strLen <= b.end) {
            const valText = utf8Decoder.decode(bytes.subarray(b.dataStart + 4, b.dataStart + 4 + strLen)).trim();
            const metaInfo = MP4_ITUNES_TAGS[b.type] || { name: b.type, category: 'Embedded', risk: 'medium' };
            if (valText) {
              tags.push({ source: `MP4 ${curPath}`, category: metaInfo.category, key: metaInfo.name, value: valText, risk: metaInfo.risk });
            }
          }
        }

        if (b.children.length > 0) {
          walk(b.children, curPath);
        }
      }
    }

    walk(boxes, '');

    // Ensure privacy segments in moov show up in byteMap visually
    const moovBox = boxes.find((b) => b.type === 'moov');
    if (moovBox) {
      const idx = byteMap.findIndex((s) => s.label === 'moov');
      if (idx >= 0 && metadataByteCount > 0) {
        byteMap.splice(idx, 1,
          { label: 'moov', kind: 'safe', start: moovBox.start, end: moovBox.end - metadataByteCount, bytes: Math.max(8, (moovBox.end - moovBox.start) - metadataByteCount) },
          { label: 'udta/meta', kind: 'privacy', start: moovBox.end - metadataByteCount, end: moovBox.end, bytes: metadataByteCount }
        );
      }
    }

    return { tags, byteMap, gpsCoordinates, metadataByteCount, boxes };
  }

  function scrubMp4(bytes) {
    const out = new Uint8Array(bytes);
    const view = new DataView(out.buffer);
    const boxes = scanIsoBmffBoxes(out, 0, out.length);
    let strippedBytes = 0;

    function scrubTree(boxList, parentType) {
      for (const b of boxList) {
        // Zero out creation/modification timestamps in mvhd/tkhd/mdhd safely (preserves all chunk offsets!)
        if ((b.type === 'mvhd' || b.type === 'tkhd' || b.type === 'mdhd') && b.dataStart + 12 <= b.end) {
          const version = out[b.dataStart];
          if (version === 0) {
            view.setUint32(b.dataStart + 4, 0, false);
            view.setUint32(b.dataStart + 8, 0, false);
          } else if (version === 1 && b.dataStart + 20 <= b.end) {
            view.setUint32(b.dataStart + 4, 0, false);
            view.setUint32(b.dataStart + 8, 0, false);
            view.setUint32(b.dataStart + 12, 0, false);
            view.setUint32(b.dataStart + 16, 0, false);
          }
        }

        // Convert udta/meta/uuid privacy boxes into inert 'free' padding boxes and zero every byte of old metadata.
        // Preserving exact box byte size guarantees stco/co64 media sample offsets NEVER break.
        if (
          (b.type === 'udta' || b.type === 'meta' || b.type === 'uuid') &&
          (parentType === 'moov' || parentType === 'trak' || parentType === '')
        ) {
          out[b.start + 4] = 0x66; // 'f'
          out[b.start + 5] = 0x72; // 'r'
          out[b.start + 6] = 0x65; // 'e'
          out[b.start + 7] = 0x65; // 'e'
          const hdrLen = view.getUint32(b.start, false) === 1 ? 16 : 8;
          out.fill(0, b.start + hdrLen, b.end);
          strippedBytes += b.end - b.start;
          continue;
        }

        if (b.children.length > 0) {
          scrubTree(b.children, b.type);
        }
      }
    }

    scrubTree(boxes, '');
    return { bytes: out, strippedBytes };
  }

  function inspectWav(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const tags = [];
    const byteMap = [{ label: 'RIFF WAVE', kind: 'safe', start: 0, end: 12, bytes: 12 }];
    let metadataByteCount = 0;
    let pos = 12;

    while (pos + 8 <= bytes.length) {
      const id = readFourCC(bytes, pos);
      const size = view.getUint32(pos + 4, true);
      const end = Math.min(bytes.length, pos + 8 + size + (size & 1));
      const chunkBytes = end - pos;

      if (id === 'LIST' && pos + 12 <= end && readFourCC(bytes, pos + 8) === 'INFO') {
        metadataByteCount += chunkBytes;
        byteMap.push({ label: 'LIST INFO', kind: 'privacy', start: pos, end, bytes: chunkBytes });
        let subPos = pos + 12;
        while (subPos + 8 <= end) {
          const subId = readFourCC(bytes, subPos);
          const subSize = view.getUint32(subPos + 4, true);
          const subEnd = Math.min(end, subPos + 8 + subSize + (subSize & 1));
          const val = utf8Decoder.decode(bytes.subarray(subPos + 8, Math.min(end, subPos + 8 + subSize))).replace(/\0+/g, '').trim();
          if (val) {
            const meta = WAV_INFO_TAGS[subId] || { name: subId, category: 'Embedded', risk: 'medium' };
            tags.push({ source: 'WAV INFO', category: meta.category, key: meta.name, value: val, risk: meta.risk });
          }
          subPos = subEnd;
        }
      } else if (id === 'bext' || id === 'id3 ' || id === 'ID3 ' || id === 'iXML') {
        metadataByteCount += chunkBytes;
        byteMap.push({ label: id.trim(), kind: 'privacy', start: pos, end, bytes: chunkBytes });
        tags.push({
          source: `WAV ${id.trim()}`,
          category: 'Embedded',
          key: `${id.trim()} Metadata Chunk`,
          value: `${size} bytes embedded audio metadata`,
          risk: 'medium'
        });
      } else {
        byteMap.push({ label: id.trim(), kind: id === 'data' ? 'image' : 'safe', start: pos, end, bytes: chunkBytes });
      }
      pos = end;
    }

    return { tags, byteMap, gpsCoordinates: null, metadataByteCount };
  }

  function scrubWav(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const slices = [bytes.subarray(0, 12)];
    let pos = 12;
    let strippedBytes = 0;

    while (pos + 8 <= bytes.length) {
      const id = readFourCC(bytes, pos);
      const size = view.getUint32(pos + 4, true);
      const end = Math.min(bytes.length, pos + 8 + size + (size & 1));
      const isInfoList = id === 'LIST' && pos + 12 <= end && readFourCC(bytes, pos + 8) === 'INFO';
      const isPrivacyChunk = isInfoList || id === 'bext' || id === 'id3 ' || id === 'ID3 ' || id === 'iXML';

      if (isPrivacyChunk) {
        strippedBytes += end - pos;
      } else {
        slices.push(bytes.subarray(pos, end));
      }
      pos = end;
    }

    let total = 0;
    for (const s of slices) total += s.length;
    const out = new Uint8Array(total);
    let offset = 0;
    for (const s of slices) {
      out.set(s, offset);
      offset += s.length;
    }
    new DataView(out.buffer).setUint32(4, Math.max(4, out.length - 8), true);
    return { bytes: out, strippedBytes };
  }

  function decodeSynchsafe(b0, b1, b2, b3) {
    return ((b0 & 0x7f) << 21) | ((b1 & 0x7f) << 14) | ((b2 & 0x7f) << 7) | (b3 & 0x7f);
  }

  function inspectMp3(bytes) {
    const tags = [];
    const byteMap = [];
    let metadataByteCount = 0;
    let audioStart = 0;

    if (bytes.length >= 10 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
      const tagSize = decodeSynchsafe(bytes[6], bytes[7], bytes[8], bytes[9]);
      const id3End = Math.min(bytes.length, 10 + tagSize);
      metadataByteCount += id3End;
      audioStart = id3End;
      byteMap.push({ label: 'ID3v2', kind: 'privacy', start: 0, end: id3End, bytes: id3End });

      let pos = 10;
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const verMajor = bytes[3];
      while (pos + 10 <= id3End && verMajor >= 3) {
        const frameId = readFourCC(bytes, pos);
        if (!/^[A-Z0-9]{4}$/.test(frameId)) break;
        const frameSize = verMajor === 4
          ? decodeSynchsafe(bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7])
          : view.getUint32(pos + 4, false);
        if (frameSize <= 0 || pos + 10 + frameSize > id3End) break;

        if (frameId.startsWith('T') && frameId !== 'TXXX') {
          const payload = bytes.subarray(pos + 11, pos + 10 + frameSize);
          const text = utf8Decoder.decode(payload).replace(/\0+/g, '').trim();
          if (text) {
            const risk = /TPE|TOPE|TENC|COMM/i.test(frameId) ? 'high' : 'medium';
            tags.push({ source: 'ID3v2', category: 'Audio Tag', key: frameId, value: text, risk });
          }
        } else {
          tags.push({ source: 'ID3v2', category: 'Audio Tag', key: frameId, value: `${frameSize} bytes frame`, risk: 'medium' });
        }
        pos += 10 + frameSize;
      }
      if (tags.length === 0) {
        tags.push({ source: 'ID3v2', category: 'Audio Tag', key: 'ID3v2 Header', value: `${id3End} bytes tag block`, risk: 'medium' });
      }
    }

    let audioEnd = bytes.length;
    if (
      bytes.length >= 128 &&
      bytes[bytes.length - 128] === 0x54 &&
      bytes[bytes.length - 127] === 0x41 &&
      bytes[bytes.length - 126] === 0x47
    ) {
      audioEnd = bytes.length - 128;
      metadataByteCount += 128;
      const title = latinDecoder.decode(bytes.subarray(audioEnd + 3, audioEnd + 33)).replace(/\0+/g, '').trim();
      const artist = latinDecoder.decode(bytes.subarray(audioEnd + 33, audioEnd + 63)).replace(/\0+/g, '').trim();
      if (title) tags.push({ source: 'ID3v1', category: 'Identity', key: 'Title', value: title, risk: 'medium' });
      if (artist) tags.push({ source: 'ID3v1', category: 'Identity', key: 'Artist', value: artist, risk: 'high' });
    }

    if (audioEnd > audioStart) {
      byteMap.push({ label: 'MPEG Frames', kind: 'image', start: audioStart, end: audioEnd, bytes: audioEnd - audioStart });
    }
    if (audioEnd < bytes.length) {
      byteMap.push({ label: 'ID3v1', kind: 'privacy', start: audioEnd, end: bytes.length, bytes: 128 });
    }

    return { tags, byteMap, gpsCoordinates: null, metadataByteCount };
  }

  function scrubMp3(bytes) {
    let start = 0;
    if (bytes.length >= 10 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
      start = Math.min(bytes.length, 10 + decodeSynchsafe(bytes[6], bytes[7], bytes[8], bytes[9]));
    }
    let end = bytes.length;
    if (
      end - start >= 128 &&
      bytes[end - 128] === 0x54 &&
      bytes[end - 127] === 0x41 &&
      bytes[end - 126] === 0x47
    ) {
      end -= 128;
    }
    const out = bytes.slice(start, end);
    return { bytes: out, strippedBytes: bytes.length - out.length };
  }

  function inspectMediaMetadata(inputBytes) {
    const bytes = inputBytes instanceof Uint8Array ? inputBytes : new Uint8Array(inputBytes);
    const format = detectMediaFormat(bytes);

    let details = { tags: [], byteMap: [], gpsCoordinates: null, metadataByteCount: 0 };
    if (format === 'mp4') details = inspectMp4(bytes);
    else if (format === 'wav') details = inspectWav(bytes);
    else if (format === 'mp3') details = inspectMp3(bytes);

    const riskLevel = details.tags.length === 0
      ? 'clean'
      : details.tags.some((t) => t.risk === 'high')
      ? 'high'
      : 'medium';

    return {
      format,
      byteLength: bytes.length,
      gpsCoordinates: details.gpsCoordinates,
      metadataByteCount: details.metadataByteCount,
      riskLevel,
      tags: details.tags,
      byteMap: details.byteMap
    };
  }

  function scrubMediaMetadata(inputBytes) {
    const bytes = inputBytes instanceof Uint8Array ? inputBytes : new Uint8Array(inputBytes);
    const reportBefore = inspectMediaMetadata(bytes);

    let result = { bytes: new Uint8Array(bytes), strippedBytes: 0 };
    if (reportBefore.format === 'mp4') result = scrubMp4(bytes);
    else if (reportBefore.format === 'wav') result = scrubWav(bytes);
    else if (reportBefore.format === 'mp3') result = scrubMp3(bytes);

    const reportAfter = inspectMediaMetadata(result.bytes);
    return {
      bytes: result.bytes,
      format: reportBefore.format,
      strippedBytes: result.strippedBytes,
      removedCount: Math.max(0, reportBefore.tags.length - reportAfter.tags.length),
      reportBefore,
      reportAfter
    };
  }

  return {
    detectMediaFormat,
    parseIso6709,
    inspectMediaMetadata,
    scrubMediaMetadata
  };
});
