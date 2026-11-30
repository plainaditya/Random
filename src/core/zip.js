(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./crc32'));
  } else {
    root.NullTrace = root.NullTrace || {};
    Object.assign(root.NullTrace, factory(root.NullTrace));
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (deps) {
  'use strict';

  const { crc32 } = deps;
  const textEncoder = new TextEncoder();

  function toDosDateTime(date) {
    const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
    const year = Math.max(1980, d.getFullYear());
    const dosTime =
      ((d.getHours() & 0x1f) << 11) |
      ((d.getMinutes() & 0x3f) << 5) |
      ((d.getSeconds() >> 1) & 0x1f);
    const dosDate =
      (((year - 1980) & 0x7f) << 9) |
      (((d.getMonth() + 1) & 0x0f) << 5) |
      (d.getDate() & 0x1f);
    return { dosTime, dosDate };
  }

  function deduplicateName(rawName, usedNames) {
    const clean = String(rawName || 'file.bin').replace(/^[/\\]+/, '');
    if (!usedNames.has(clean)) {
      usedNames.add(clean);
      return clean;
    }
    const dot = clean.lastIndexOf('.');
    const base = dot > 0 ? clean.slice(0, dot) : clean;
    const ext = dot > 0 ? clean.slice(dot) : '';
    let counter = 2;
    let candidate = `${base} (${counter})${ext}`;
    while (usedNames.has(candidate)) {
      counter += 1;
      candidate = `${base} (${counter})${ext}`;
    }
    usedNames.add(candidate);
    return candidate;
  }

  /**
   * Builds a valid uncompressed STORE PKZIP archive in memory.
   * @param {Array<{name: string, data: Uint8Array, mtime?: Date}>} entries
   * @returns {Uint8Array}
   */
  function createZipArchive(entries) {
    const usedNames = new Set();
    const prepared = entries.map((entry) => {
      const safeName = deduplicateName(entry.name, usedNames);
      const nameBytes = textEncoder.encode(safeName);
      const data = entry.data instanceof Uint8Array ? entry.data : new Uint8Array(entry.data);
      const { dosTime, dosDate } = toDosDateTime(entry.mtime);
      return {
        nameBytes,
        data,
        crc: crc32(data),
        dosTime,
        dosDate,
        localHeaderOffset: 0
      };
    });

    let localSectionSize = 0;
    let centralDirSize = 0;
    for (const item of prepared) {
      localSectionSize += 30 + item.nameBytes.length + item.data.length;
      centralDirSize += 46 + item.nameBytes.length;
    }

    const totalSize = localSectionSize + centralDirSize + 22;
    const out = new Uint8Array(totalSize);
    const view = new DataView(out.buffer);
    let offset = 0;

    for (const item of prepared) {
      item.localHeaderOffset = offset;
      // Local file header signature
      view.setUint32(offset, 0x04034b50, true);
      view.setUint16(offset + 4, 20, true);       // Version needed to extract
      view.setUint16(offset + 6, 0x0800, true);   // UTF-8 filename flag
      view.setUint16(offset + 8, 0, true);        // Compression method: STORE
      view.setUint16(offset + 10, item.dosTime, true);
      view.setUint16(offset + 12, item.dosDate, true);
      view.setUint32(offset + 14, item.crc, true);
      view.setUint32(offset + 18, item.data.length, true);
      view.setUint32(offset + 22, item.data.length, true);
      view.setUint16(offset + 26, item.nameBytes.length, true);
      view.setUint16(offset + 28, 0, true);       // Extra field length
      out.set(item.nameBytes, offset + 30);
      offset += 30 + item.nameBytes.length;

      out.set(item.data, offset);
      offset += item.data.length;
    }

    const centralDirOffset = offset;
    for (const item of prepared) {
      view.setUint32(offset, 0x02014b50, true);
      view.setUint16(offset + 4, 20, true);       // Version made by
      view.setUint16(offset + 6, 20, true);       // Version needed
      view.setUint16(offset + 8, 0x0800, true);   // UTF-8 flag
      view.setUint16(offset + 10, 0, true);       // STORE
      view.setUint16(offset + 12, item.dosTime, true);
      view.setUint16(offset + 14, item.dosDate, true);
      view.setUint32(offset + 16, item.crc, true);
      view.setUint32(offset + 20, item.data.length, true);
      view.setUint32(offset + 24, item.data.length, true);
      view.setUint16(offset + 28, item.nameBytes.length, true);
      view.setUint16(offset + 30, 0, true);       // Extra length
      view.setUint16(offset + 32, 0, true);       // Comment length
      view.setUint16(offset + 34, 0, true);       // Disk number start
      view.setUint16(offset + 36, 0, true);       // Internal file attrs
      view.setUint32(offset + 38, 0, true);       // External file attrs
      view.setUint32(offset + 42, item.localHeaderOffset, true);
      out.set(item.nameBytes, offset + 46);
      offset += 46 + item.nameBytes.length;
    }

    // End of central directory record
    view.setUint32(offset, 0x06054b50, true);
    view.setUint16(offset + 4, 0, true);
    view.setUint16(offset + 6, 0, true);
    view.setUint16(offset + 8, prepared.length, true);
    view.setUint16(offset + 10, prepared.length, true);
    view.setUint32(offset + 12, centralDirSize, true);
    view.setUint32(offset + 16, centralDirOffset, true);
    view.setUint16(offset + 20, 0, true);

    return out;
  }

  return { createZipArchive };
});
