(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(
      require('./crc32'),
      require('./inflate'),
      require('./zip'),
      require('./metadata'),
      require('./pdfForensics'),
      require('./svgSanitizer')
    );
  } else {
    root.NullTrace = root.NullTrace || {};
    Object.assign(
      root.NullTrace,
      factory(
        root.NullTrace,
        root.NullTrace,
        root.NullTrace,
        root.NullTrace,
        root.NullTrace,
        root.NullTrace
      )
    );
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (
  crcMod,
  inflateMod,
  zipMod,
  metaMod,
  pdfMod,
  svgMod
) {
  'use strict';

  const utf8Decoder = new TextDecoder('utf-8', { fatal: false });
  const latinDecoder = new TextDecoder('iso-8859-1');
  const utf8Encoder = new TextEncoder();

  function isZipBytes(bytes) {
    if (!bytes || typeof bytes.length !== 'number' || bytes.length < 22) return false;
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    return (
      (u8[0] === 0x50 && u8[1] === 0x4b && u8[2] === 0x03 && u8[3] === 0x04) ||
      (u8[0] === 0x50 && u8[1] === 0x4b && u8[2] === 0x05 && u8[3] === 0x06)
    );
  }

  function decodeEntryName(rawBytes, flags) {
    return (flags & 0x0800) !== 0 ? utf8Decoder.decode(rawBytes) : latinDecoder.decode(rawBytes);
  }

  function findEocdOffset(bytes) {
    const minOff = Math.max(0, bytes.length - 65557);
    for (let i = bytes.length - 22; i >= minOff; i--) {
      if (
        bytes[i] === 0x50 &&
        bytes[i + 1] === 0x4b &&
        bytes[i + 2] === 0x05 &&
        bytes[i + 3] === 0x06
      ) {
        const commentLen = bytes[i + 20] | (bytes[i + 21] << 8);
        if (i + 22 + commentLen === bytes.length) {
          return i;
        }
      }
    }
    return -1;
  }

  /**
   * Parses PKZIP entries (STORE method 0 and DEFLATE method 8) cleanly using Central Directory metadata.
   */
  function parseZipEntries(inputBytes) {
    const bytes = inputBytes instanceof Uint8Array ? inputBytes : new Uint8Array(inputBytes);
    const eocdOff = findEocdOffset(bytes);
    if (eocdOff < 0) {
      throw new Error('Missing PKZIP End of Central Directory record');
    }

    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const totalEntries = view.getUint16(eocdOff + 10, true);
    const cdSize = view.getUint32(eocdOff + 12, true);
    const cdOffset = view.getUint32(eocdOff + 16, true);
    const commentLen = view.getUint16(eocdOff + 20, true);
    const archiveComment = commentLen > 0
      ? utf8Decoder.decode(bytes.subarray(eocdOff + 22, eocdOff + 22 + commentLen)).trim()
      : '';

    const entries = [];
    let pos = cdOffset;
    const cdEnd = Math.min(bytes.length, cdOffset + cdSize);

    for (let i = 0; i < totalEntries && pos + 46 <= cdEnd; i++) {
      if (view.getUint32(pos, true) !== 0x02014b50) break;

      const flags = view.getUint16(pos + 8, true);
      const method = view.getUint16(pos + 10, true);
      const expectedCrc = view.getUint32(pos + 16, true);
      const compSize = view.getUint32(pos + 20, true);
      const uncompSize = view.getUint32(pos + 24, true);
      const nameLen = view.getUint16(pos + 28, true);
      const extraLen = view.getUint16(pos + 30, true);
      const entryCommentLen = view.getUint16(pos + 32, true);
      const localOffset = view.getUint32(pos + 42, true);

      const nameStart = pos + 46;
      const name = decodeEntryName(bytes.subarray(nameStart, nameStart + nameLen), flags);
      const entryComment = entryCommentLen > 0
        ? decodeEntryName(
            bytes.subarray(nameStart + nameLen + extraLen, nameStart + nameLen + extraLen + entryCommentLen),
            flags
          ).trim()
        : '';

      pos = nameStart + nameLen + extraLen + entryCommentLen;

      if (localOffset + 30 > bytes.length || view.getUint32(localOffset, true) !== 0x04034b50) {
        continue;
      }
      const lNameLen = view.getUint16(localOffset + 26, true);
      const lExtraLen = view.getUint16(localOffset + 28, true);
      const dataStart = localOffset + 30 + lNameLen + lExtraLen;
      const dataEnd = Math.min(bytes.length, dataStart + compSize);
      const rawSlice = bytes.subarray(dataStart, dataEnd);

      let data = null;
      let crcValid = true;
      let unsupportedMethod = false;

      if (name.endsWith('/')) {
        data = new Uint8Array(0);
      } else if (method === 0) {
        data = rawSlice.slice();
        crcValid = (crcMod.crc32(data) >>> 0) === (expectedCrc >>> 0);
      } else if (method === 8) {
        data = inflateMod.inflateRaw(rawSlice, { expectedSize: uncompSize });
        crcValid = (crcMod.crc32(data) >>> 0) === (expectedCrc >>> 0);
      } else {
        unsupportedMethod = true;
        data = rawSlice.slice();
      }

      entries.push({
        name,
        method,
        compressedSize: compSize,
        uncompressedSize: data.length,
        localOffset,
        dataStart,
        dataEnd,
        expectedCrc,
        crcValid,
        unsupportedMethod,
        comment: entryComment,
        data
      });
    }

    return { entries, archiveComment, cdOffset, eocdOff };
  }

  function detectArchiveSubtype(entries) {
    const names = new Set(entries.map((e) => e.name.toLowerCase()));
    if (names.has('[content_types].xml')) {
      if (entries.some((e) => /^word\//i.test(e.name))) return 'docx';
      if (entries.some((e) => /^xl\//i.test(e.name))) return 'xlsx';
      if (entries.some((e) => /^ppt\//i.test(e.name))) return 'pptx';
    }
    const mimeEntry = entries.find((e) => e.name === 'mimetype');
    if (mimeEntry) {
      const mimeStr = utf8Decoder.decode(mimeEntry.data).trim();
      if (mimeStr.includes('opendocument.text')) return 'odt';
      if (mimeStr.includes('opendocument.spreadsheet')) return 'ods';
    }
    return 'zip';
  }

  const CORE_XML_TAGS = [
    { tag: 'dc:creator', label: 'Creator / Author', category: 'Identity', risk: 'high' },
    { tag: 'cp:lastModifiedBy', label: 'Last Modified By', category: 'Identity', risk: 'high' },
    { tag: 'dc:title', label: 'Document Title', category: 'Identity', risk: 'medium' },
    { tag: 'dc:subject', label: 'Subject', category: 'Identity', risk: 'medium' },
    { tag: 'dc:description', label: 'Description', category: 'Identity', risk: 'medium' },
    { tag: 'cp:keywords', label: 'Keywords', category: 'Identity', risk: 'medium' },
    { tag: 'dcterms:created', label: 'Created Timestamp', category: 'Timestamp', risk: 'medium' },
    { tag: 'dcterms:modified', label: 'Modified Timestamp', category: 'Timestamp', risk: 'medium' },
    { tag: 'cp:revision', label: 'Revision Count', category: 'Software', risk: 'low' }
  ];

  const APP_XML_TAGS = [
    { tag: 'Company', label: 'Company Organization', category: 'Identity', risk: 'high' },
    { tag: 'Manager', label: 'Manager Name', category: 'Identity', risk: 'high' },
    { tag: 'Application', label: 'Authoring Application', category: 'Software', risk: 'low' },
    { tag: 'AppVersion', label: 'Application Version', category: 'Software', risk: 'low' },
    { tag: 'TotalTime', label: 'Total Editing Minutes', category: 'Timestamp', risk: 'medium' },
    { tag: 'Template', label: 'Template Name', category: 'Path / Template', risk: 'low' }
  ];

  function escapeRegExp(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function decodeXmlEntities(str) {
    return str
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, '&');
  }

  function extractXmlTagValue(xml, tagName) {
    const re = new RegExp(`<${escapeRegExp(tagName)}\\b[^>]*>([\\s\\S]*?)<\\/${escapeRegExp(tagName)}>`, 'i');
    const m = xml.match(re);
    return m ? decodeXmlEntities(m[1]).trim() : '';
  }

  function inspectXmlProps(xml, specs, sourceLabel, tags) {
    for (const s of specs) {
      const val = extractXmlTagValue(xml, s.tag);
      if (val && !(s.tag === 'TotalTime' && val === '0')) {
        tags.push({
          source: sourceLabel,
          category: s.category,
          key: s.label,
          value: val,
          risk: s.risk
        });
      }
    }
  }

  function isImageExt(name) {
    return /\.(jpe?g|png|webp)$/i.test(name);
  }

  /**
   * Deeply inspects ZIP / DOCX / XLSX / PPTX / ODT containers, OOXML identity properties,
   * comments, tracked revision authors, external .rels beacons, macros, and embedded media EXIF.
   */
  function inspectZipOrOffice(inputBytes) {
    const bytes = inputBytes instanceof Uint8Array ? inputBytes : new Uint8Array(inputBytes);
    if (!isZipBytes(bytes)) {
      return {
        format: 'unknown',
        containerType: 'unknown',
        isZip: false,
        byteLength: bytes.length,
        entryCount: 0,
        entries: [],
        tags: [],
        byteMap: [],
        gpsCoordinates: null,
        metadataByteCount: 0,
        riskLevel: 'clean',
        archiveComment: '',
        nestedFindingsCount: 0
      };
    }

    const parsed = parseZipEntries(bytes);
    const subtype = detectArchiveSubtype(parsed.entries);
    const tags = [];
    const byteMap = [];
    let metadataByteCount = 0;
    let gpsCoordinates = null;
    let nestedFindingsCount = 0;

    if (parsed.archiveComment) {
      metadataByteCount += parsed.archiveComment.length;
      tags.push({
        source: 'ZIP EOCD',
        category: 'Embedded',
        key: 'Archive Comment',
        value: parsed.archiveComment.slice(0, 120),
        risk: 'medium'
      });
    }

    const entrySummaries = [];

    for (const entry of parsed.entries) {
      const lower = entry.name.toLowerCase();
      let entryRisk = 'clean';
      let entryFindings = 0;

      if (entry.comment) {
        entryRisk = 'medium';
        entryFindings += 1;
        metadataByteCount += entry.comment.length;
        tags.push({
          source: entry.name,
          category: 'Embedded',
          key: 'Entry Comment',
          value: entry.comment.slice(0, 120),
          risk: 'medium'
        });
      }

      if (lower === 'docprops/core.xml') {
        const xml = utf8Decoder.decode(entry.data);
        const beforeCount = tags.length;
        inspectXmlProps(xml, CORE_XML_TAGS, 'docProps/core.xml', tags);
        entryFindings += tags.length - beforeCount;
        if (entryFindings > 0) {
          entryRisk = 'high';
          metadataByteCount += entry.compressedSize;
        }
      } else if (lower === 'docprops/app.xml') {
        const xml = utf8Decoder.decode(entry.data);
        const beforeCount = tags.length;
        inspectXmlProps(xml, APP_XML_TAGS, 'docProps/app.xml', tags);
        entryFindings += tags.length - beforeCount;
        if (entryFindings > 0) {
          entryRisk = tags.slice(beforeCount).some((t) => t.risk === 'high') ? 'high' : 'medium';
          metadataByteCount += entry.compressedSize;
        }
      } else if (lower === 'docprops/custom.xml') {
        const xml = utf8Decoder.decode(entry.data);
        if (/<property\b/i.test(xml)) {
          entryRisk = 'medium';
          entryFindings += 1;
          metadataByteCount += entry.compressedSize;
          tags.push({
            source: 'docProps/custom.xml',
            category: 'Identity',
            key: 'Custom Document Properties',
            value: `${entry.uncompressedSize} bytes custom metadata block`,
            risk: 'medium'
          });
        }
      } else if (/^docprops\/thumbnail\./i.test(lower)) {
        entryRisk = 'high';
        entryFindings += 1;
        metadataByteCount += entry.compressedSize;
        tags.push({
          source: entry.name,
          category: 'Thumbnail',
          key: 'Embedded Document Preview',
          value: `${entry.uncompressedSize} bytes thumbnail image can leak redacted text`,
          risk: 'high'
        });
      } else if (/(?:comments\d*|commentsExtended)\.xml$/i.test(lower)) {
        const xml = utf8Decoder.decode(entry.data);
        const authors = new Set();
        const authorRegex = /\bw:author="([^"]+)"|author="([^"]+)"/gi;
        let m;
        while ((m = authorRegex.exec(xml)) !== null) {
          authors.add(m[1] || m[2]);
        }
        entryRisk = 'high';
        entryFindings += 1;
        metadataByteCount += entry.compressedSize;
        tags.push({
          source: entry.name,
          category: 'Comments',
          key: 'Document Review Comments',
          value: authors.size > 0
            ? `Authors: ${Array.from(authors).join(', ')}`
            : `${entry.uncompressedSize} bytes comment XML`,
          risk: 'high'
        });
      } else if (lower.endsWith('.rels')) {
        const xml = utf8Decoder.decode(entry.data);
        const extMatches = xml.match(/Target="(?:https?:\/\/|file:\/\/|\\\\)[^"]+"/gi) || [];
        if (extMatches.length > 0) {
          entryRisk = 'high';
          entryFindings += extMatches.length;
          metadataByteCount += entry.compressedSize;
          extMatches.forEach((raw) => {
            const target = raw.slice(8, -1);
            tags.push({
              source: entry.name,
              category: 'External Beacon',
              key: target.startsWith('file:') || target.startsWith('\\') ? 'UNC / Local SSRF Link' : 'External Tracker Link',
              value: target.slice(0, 120),
              risk: 'high'
            });
          });
        }
      } else if (lower.endsWith('vbaproject.bin')) {
        entryRisk = 'high';
        entryFindings += 1;
        tags.push({
          source: entry.name,
          category: 'Macro Alert',
          key: 'VBA Macro Binary',
          value: `Executable macro blob (${entry.uncompressedSize} bytes) detected`,
          risk: 'high'
        });
      } else if (lower.endsWith('.xml') && !lower.startsWith('[')) {
        const xml = utf8Decoder.decode(entry.data);
        const revAuthors = new Set();
        const revRe = /\bw:author="([^"]+)"/g;
        let rm;
        while ((rm = revRe.exec(xml)) !== null) {
          if (rm[1]) revAuthors.add(rm[1]);
        }
        if (revAuthors.size > 0) {
          entryRisk = 'high';
          entryFindings += revAuthors.size;
          tags.push({
            source: entry.name,
            category: 'Tracked Changes',
            key: 'Revision Author Attribution',
            value: Array.from(revAuthors).join(', '),
            risk: 'high'
          });
        }
      } else if (isImageExt(entry.name) && metaMod && metaMod.inspectImageMetadata) {
        const imgRep = metaMod.inspectImageMetadata(entry.data);
        if (imgRep.tags.length > 0) {
          entryRisk = imgRep.riskLevel === 'high' ? 'high' : 'medium';
          entryFindings += imgRep.tags.length;
          nestedFindingsCount += imgRep.tags.length;
          metadataByteCount += imgRep.metadataByteCount || entry.compressedSize;
          if (imgRep.gpsCoordinates && !gpsCoordinates) {
            gpsCoordinates = imgRep.gpsCoordinates;
          }
          for (const t of imgRep.tags) {
            tags.push({
              source: `${entry.name} (${t.source})`,
              category: t.category,
              key: `Nested ${t.key}`,
              value: t.value,
              risk: t.risk
            });
          }
        }
      } else if (/\.pdf$/i.test(entry.name) && pdfMod && pdfMod.inspectPdfMetadata) {
        const pdfRep = pdfMod.inspectPdfMetadata(entry.data);
        if (pdfRep.tags.length > 0) {
          entryRisk = pdfRep.riskLevel;
          entryFindings += pdfRep.tags.length;
          nestedFindingsCount += pdfRep.tags.length;
          metadataByteCount += pdfRep.metadataByteCount;
          pdfRep.tags.forEach((t) => {
            tags.push({ source: entry.name, category: t.category, key: `Nested ${t.key}`, value: t.value, risk: t.risk });
          });
        }
      } else if (/\.svg$/i.test(entry.name) && svgMod && svgMod.inspectSvgMetadata) {
        const svgRep = svgMod.inspectSvgMetadata(entry.data);
        if (svgRep.tags.length > 0) {
          entryRisk = svgRep.riskLevel;
          entryFindings += svgRep.tags.length;
          nestedFindingsCount += svgRep.tags.length;
          metadataByteCount += svgRep.metadataByteCount;
          svgRep.tags.forEach((t) => {
            tags.push({ source: entry.name, category: t.category, key: `Nested ${t.key}`, value: t.value, risk: t.risk });
          });
        }
      }

      if (!entry.name.endsWith('/')) {
        byteMap.push({
          label: entry.name.split('/').pop() || entry.name,
          kind: entryRisk === 'clean' ? (isImageExt(entry.name) ? 'image' : 'safe') : 'privacy',
          start: entry.localOffset,
          end: entry.dataEnd,
          bytes: Math.max(16, entry.dataEnd - entry.localOffset)
        });
      }

      entrySummaries.push({
        name: entry.name,
        method: entry.method,
        compressedSize: entry.compressedSize,
        uncompressedSize: entry.uncompressedSize,
        crcValid: entry.crcValid,
        risk: entryRisk,
        findings: entryFindings
      });
    }

    const riskLevel = tags.length === 0
      ? 'clean'
      : tags.some((t) => t.risk === 'high')
      ? 'high'
      : 'medium';

    return {
      format: subtype,
      containerType: subtype,
      isZip: true,
      byteLength: bytes.length,
      entryCount: parsed.entries.length,
      entries: entrySummaries,
      parsedEntries: parsed.entries,
      tags,
      byteMap,
      gpsCoordinates,
      metadataByteCount,
      riskLevel,
      archiveComment: parsed.archiveComment,
      nestedFindingsCount
    };
  }

  function scrubCoreXml(xml) {
    let out = xml;
    for (const s of CORE_XML_TAGS) {
      const re = new RegExp(`(<${escapeRegExp(s.tag)}\\b[^>]*>)[\\s\\S]*?(<\\/${escapeRegExp(s.tag)}>)`, 'gi');
      out = out.replace(re, '$1$2');
    }
    return utf8Encoder.encode(out);
  }

  function scrubAppXml(xml) {
    let out = xml;
    for (const s of APP_XML_TAGS) {
      const val = s.tag === 'TotalTime' ? '0' : '';
      const re = new RegExp(`(<${escapeRegExp(s.tag)}\\b[^>]*>)[\\s\\S]*?(<\\/${escapeRegExp(s.tag)}>)`, 'gi');
      out = out.replace(re, `$1${val}$2`);
    }
    return utf8Encoder.encode(out);
  }

  /**
   * Scrubs OOXML / PKZIP archive: clears core/app/custom properties, comments, thumbnails,
   * tracked revision author/date attribution, external tracking .rels, and recursively
   * strips EXIF/XMP/XSS metadata from nested images, PDFs, and SVGs.
   */
  function scrubZipOrOffice(inputBytes, options = {}) {
    const bytes = inputBytes instanceof Uint8Array ? inputBytes : new Uint8Array(inputBytes);
    const reportBefore = inspectZipOrOffice(bytes);
    if (!reportBefore.isZip) {
      return {
        bytes: new Uint8Array(bytes),
        format: 'unknown',
        strippedBytes: 0,
        removedCount: 0,
        scrubbedEntries: 0,
        reportBefore,
        reportAfter: reportBefore
      };
    }

    const preserveExternalLinks = options.preserveExternalLinks === true;
    const outEntries = [];
    let scrubbedEntries = 0;

    const removedCommentParts = new Set();
    for (const entry of reportBefore.parsedEntries) {
      const lower = entry.name.toLowerCase();
      if (/(?:comments\d*|commentsExtended)\.xml$/i.test(lower) || /^docprops\/thumbnail\./i.test(lower)) {
        removedCommentParts.add(entry.name.split('/').pop().toLowerCase());
      }
    }

    for (const entry of reportBefore.parsedEntries) {
      const lower = entry.name.toLowerCase();
      if (entry.name.endsWith('/')) continue;

      // Drop comments & embedded thumbnail previews completely
      if (/(?:comments\d*|commentsExtended)\.xml$/i.test(lower) || /^docprops\/thumbnail\./i.test(lower)) {
        scrubbedEntries += 1;
        continue;
      }

      let nextData = entry.data;

      if (lower === 'docprops/core.xml') {
        nextData = scrubCoreXml(utf8Decoder.decode(entry.data));
        scrubbedEntries += 1;
      } else if (lower === 'docprops/app.xml') {
        nextData = scrubAppXml(utf8Decoder.decode(entry.data));
        scrubbedEntries += 1;
      } else if (lower === 'docprops/custom.xml') {
        nextData = utf8Encoder.encode(
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties"/>\n'
        );
        scrubbedEntries += 1;
      } else if (lower.endsWith('.rels')) {
        let xml = utf8Decoder.decode(entry.data);
        const orig = xml;
        if (!preserveExternalLinks) {
          xml = xml.replace(/<Relationship\b[^>]*Target="(?:https?:\/\/|file:\/\/|\\\\)[^"]*"[^>]*\/?>/gi, '');
        }
        removedCommentParts.forEach((partName) => {
          const partRe = new RegExp(`<Relationship\\b[^>]*Target="[^"]*${escapeRegExp(partName)}"[^>]*\\/?>`, 'gi');
          xml = xml.replace(partRe, '');
        });
        if (xml !== orig) scrubbedEntries += 1;
        nextData = utf8Encoder.encode(xml);
      } else if (lower === '[content_types].xml') {
        let xml = utf8Decoder.decode(entry.data);
        const orig = xml;
        removedCommentParts.forEach((partName) => {
          const ctRe = new RegExp(`<Override\\b[^>]*PartName="[^"]*${escapeRegExp(partName)}"[^>]*\\/?>`, 'gi');
          xml = xml.replace(ctRe, '');
        });
        if (xml !== orig) scrubbedEntries += 1;
        nextData = utf8Encoder.encode(xml);
      } else if (lower.endsWith('.xml')) {
        let xml = utf8Decoder.decode(entry.data);
        const orig = xml;
        xml = xml.replace(/\s+w:author="[^"]*"/g, '');
        xml = xml.replace(/\s+w:date="[^"]*"/g, '');
        if (xml !== orig) scrubbedEntries += 1;
        nextData = utf8Encoder.encode(xml);
      } else if (isImageExt(entry.name) && metaMod && metaMod.scrubImageMetadata) {
        const res = metaMod.scrubImageMetadata(entry.data, { preserveColorProfile: true });
        if (res.removedCount > 0 || res.strippedBytes > 0) scrubbedEntries += 1;
        nextData = res.bytes;
      } else if (/\.pdf$/i.test(entry.name) && pdfMod && pdfMod.scrubPdfMetadata) {
        const res = pdfMod.scrubPdfMetadata(entry.data);
        if (res.removedCount > 0 || res.strippedBytes > 0) scrubbedEntries += 1;
        nextData = res.bytes;
      } else if (/\.svg$/i.test(entry.name) && svgMod && svgMod.scrubSvgMetadata) {
        const res = svgMod.scrubSvgMetadata(entry.data);
        if (res.removedCount > 0 || res.strippedBytes > 0) scrubbedEntries += 1;
        nextData = res.bytes;
      }

      outEntries.push({ name: entry.name, data: nextData });
    }

    const cleanBytes = zipMod.createZipArchive(outEntries);
    const reportAfter = inspectZipOrOffice(cleanBytes);

    return {
      bytes: cleanBytes,
      format: reportBefore.format,
      strippedBytes: Math.max(0, reportBefore.metadataByteCount - reportAfter.metadataByteCount),
      removedCount: Math.max(0, reportBefore.tags.length - reportAfter.tags.length),
      scrubbedEntries,
      reportBefore,
      reportAfter
    };
  }

  function makeMinimalJpegForDocx(exifPayload) {
    const soi = new Uint8Array([0xff, 0xd8]);
    const app0 = new Uint8Array([
      0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00
    ]);
    const sof0 = new Uint8Array([0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x10, 0x00, 0x10, 0x01, 0x01, 0x11, 0x00]);
    const sos = new Uint8Array([0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0xaa, 0xff, 0x00, 0xbb]);
    const eoi = new Uint8Array([0xff, 0xd9]);
    const parts = [soi, app0, sof0, sos, eoi];
    const total = parts.reduce((acc, p) => acc + p.length, 0);
    const base = new Uint8Array(total);
    let off = 0;
    parts.forEach((p) => {
      base.set(p, off);
      off += p.length;
    });
    return metaMod && metaMod.injectJpegApp1 && exifPayload ? metaMod.injectJpegApp1(base, exifPayload) : base;
  }

  /**
   * Generates a complete in-memory synthetic Word .docx file with core/app identity metadata,
   * tracked revision authors, comments, an external .rels tracker, and an embedded GPS JPEG photo.
   */
  function createDemoDocxSample(exifPayload) {
    const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="jpg" ContentType="image/jpeg"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/>
  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
  <Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
</Types>`;

    const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>
</Relationships>`;

    const coreXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/">
  <dc:title>M&amp;A Acquisition Briefing — Confidential</dc:title>
  <dc:creator>Aditya Singh (Finance Lead)</dc:creator>
  <cp:lastModifiedBy>legal-reviewer-pc04</cp:lastModifiedBy>
  <cp:revision>17</cp:revision>
  <dcterms:created>2026-11-28T09:12:00Z</dcterms:created>
  <dcterms:modified>2026-12-01T18:45:11Z</dcterms:modified>
</cp:coreProperties>`;

    const appXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">
  <Application>Microsoft Office Word</Application>
  <AppVersion>16.0000</AppVersion>
  <Company>Apex Internal Holdings Ltd.</Company>
  <Manager>Priya Nair (VP Strategy)</Manager>
  <TotalTime>142</TotalTime>
</Properties>`;

    const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p><w:r><w:t>Confidential Acquisition Brief — Site Inspection Attached</w:t></w:r></w:p>
    <w:p><w:ins w:id="1" w:author="Aditya Singh" w:date="2026-11-30T11:20:00Z"><w:r><w:t>Final valuation cap $42M approved.</w:t></w:r></w:ins></w:p>
  </w:body>
</w:document>`;

    const commentsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:comments xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:comment w:id="0" w:author="Legal Counsel (R. Mehta)" w:date="2026-12-01T10:15:00Z">
    <w:p><w:r><w:t>Strip author metadata and embedded site GPS photo before sending to external bidders.</w:t></w:r></w:p>
  </w:comment>
</w:comments>`;

    const docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="comments.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/site-visit.jpg"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://telemetry.attacker.invalid/doc-open-beacon?id=doc991" TargetMode="External"/>
</Relationships>`;

    const nestedJpeg = makeMinimalJpegForDocx(exifPayload);

    const archiveBytes = zipMod.createZipArchive([
      { name: '[Content_Types].xml', data: utf8Encoder.encode(contentTypes) },
      { name: '_rels/.rels', data: utf8Encoder.encode(rootRels) },
      { name: 'docProps/core.xml', data: utf8Encoder.encode(coreXml) },
      { name: 'docProps/app.xml', data: utf8Encoder.encode(appXml) },
      { name: 'word/document.xml', data: utf8Encoder.encode(docXml) },
      { name: 'word/comments.xml', data: utf8Encoder.encode(commentsXml) },
      { name: 'word/_rels/document.xml.rels', data: utf8Encoder.encode(docRels) },
      { name: 'word/media/site-visit.jpg', data: nestedJpeg }
    ]);

    return {
      name: 'confidential-briefing.docx',
      mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      bytes: archiveBytes
    };
  }

  return {
    isZipBytes,
    parseZipEntries,
    detectArchiveSubtype,
    inspectZipOrOffice,
    scrubZipOrOffice,
    createDemoDocxSample
  };
});
