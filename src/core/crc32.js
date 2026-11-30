(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.NullTrace = root.NullTrace || {};
    Object.assign(root.NullTrace, factory());
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const CRC_TABLE = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    CRC_TABLE[i] = c >>> 0;
  }

  /**
   * Computes standard IEEE 802.3 CRC-32 over a byte slice.
   * @param {Uint8Array} bytes
   * @param {number} [start=0]
   * @param {number} [end=bytes.length]
   * @returns {number} Unsigned 32-bit CRC
   */
  function crc32(bytes, start = 0, end = bytes.length) {
    let crc = 0xffffffff;
    for (let i = start; i < end; i++) {
      crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  /**
   * Computes CRC-32 across two consecutive byte arrays (used for PNG chunk type + data).
   * @param {Uint8Array} head
   * @param {Uint8Array} body
   * @returns {number} Unsigned 32-bit CRC
   */
  function crc32Pair(head, body) {
    let crc = 0xffffffff;
    for (let i = 0; i < head.length; i++) {
      crc = CRC_TABLE[(crc ^ head[i]) & 0xff] ^ (crc >>> 8);
    }
    for (let i = 0; i < body.length; i++) {
      crc = CRC_TABLE[(crc ^ body[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  return { crc32, crc32Pair };
});
