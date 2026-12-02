(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.NullTrace = root.NullTrace || {};
    Object.assign(root.NullTrace, factory());
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const CL_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

  const LEN_BASE = [
    3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31,
    35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258
  ];
  const LEN_EXTRA = [
    0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2,
    3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0
  ];

  const DIST_BASE = [
    1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193,
    257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577
  ];
  const DIST_EXTRA = [
    0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6,
    7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13
  ];

  function createBitReader(bytes) {
    let pos = 0;
    let bitBuf = 0;
    let bitCount = 0;

    function ensureBits(n) {
      while (bitCount < n) {
        if (pos >= bytes.length) {
          throw new Error('Unexpected end of DEFLATE stream');
        }
        bitBuf |= bytes[pos++] << bitCount;
        bitCount += 8;
      }
    }

    function readBit() {
      ensureBits(1);
      const b = bitBuf & 1;
      bitBuf >>>= 1;
      bitCount -= 1;
      return b;
    }

    function readBits(n) {
      if (n === 0) return 0;
      ensureBits(n);
      const val = bitBuf & ((1 << n) - 1);
      bitBuf >>>= n;
      bitCount -= n;
      return val;
    }

    function alignByte() {
      bitBuf = 0;
      bitCount = 0;
    }

    function readUint16LEAligned() {
      alignByte();
      if (pos + 2 > bytes.length) throw new Error('Truncated stored DEFLATE block header');
      const v = bytes[pos] | (bytes[pos + 1] << 8);
      pos += 2;
      return v;
    }

    function readRawBytes(len) {
      alignByte();
      if (pos + len > bytes.length) throw new Error('Truncated stored DEFLATE payload');
      const slice = bytes.subarray(pos, pos + len);
      pos += len;
      return slice;
    }

    return { readBit, readBits, readUint16LEAligned, readRawBytes };
  }

  function buildHuffmanTree(lengths) {
    const counts = new Int32Array(16);
    for (let i = 0; i < lengths.length; i++) {
      const len = lengths[i];
      if (len > 0) counts[len] += 1;
    }

    let left = 1;
    for (let bits = 1; bits <= 15; bits++) {
      left <<= 1;
      left -= counts[bits];
      if (left < 0) throw new Error('Oversubscribed Huffman code lengths');
    }

    const offsets = new Int32Array(16);
    let total = 0;
    for (let bits = 1; bits <= 15; bits++) {
      offsets[bits] = total;
      total += counts[bits];
    }

    const symbols = new Uint16Array(total);
    for (let sym = 0; sym < lengths.length; sym++) {
      const len = lengths[sym];
      if (len > 0) {
        symbols[offsets[len]++] = sym;
      }
    }

    return { counts, symbols };
  }

  function decodeSymbol(reader, tree) {
    let code = 0;
    let first = 0;
    let index = 0;
    for (let len = 1; len <= 15; len++) {
      code |= reader.readBit();
      const count = tree.counts[len];
      if (code - count < first) {
        return tree.symbols[index + (code - first)];
      }
      index += count;
      first += count;
      first <<= 1;
      code <<= 1;
    }
    throw new Error('Invalid Huffman symbol in DEFLATE stream');
  }

  let fixedLitTree = null;
  let fixedDistTree = null;

  function getFixedTrees() {
    if (!fixedLitTree) {
      const litLengths = new Uint8Array(288);
      litLengths.fill(8, 0, 144);
      litLengths.fill(9, 144, 256);
      litLengths.fill(7, 256, 280);
      litLengths.fill(8, 280, 288);
      fixedLitTree = buildHuffmanTree(litLengths);

      const distLengths = new Uint8Array(32);
      distLengths.fill(5);
      fixedDistTree = buildHuffmanTree(distLengths);
    }
    return { litTree: fixedLitTree, distTree: fixedDistTree };
  }

  function decodeDynamicTrees(reader) {
    const hlit = reader.readBits(5) + 257;
    const hdist = reader.readBits(5) + 1;
    const hclen = reader.readBits(4) + 4;

    const clLengths = new Uint8Array(19);
    for (let i = 0; i < hclen; i++) {
      clLengths[CL_ORDER[i]] = reader.readBits(3);
    }
    const clTree = buildHuffmanTree(clLengths);

    const lengths = new Uint8Array(hlit + hdist);
    let idx = 0;
    while (idx < lengths.length) {
      const sym = decodeSymbol(reader, clTree);
      if (sym < 16) {
        lengths[idx++] = sym;
      } else {
        let repLen = 0;
        let repVal = 0;
        if (sym === 16) {
          if (idx === 0) throw new Error('Invalid repeat in Huffman length table');
          repVal = lengths[idx - 1];
          repLen = 3 + reader.readBits(2);
        } else if (sym === 17) {
          repVal = 0;
          repLen = 3 + reader.readBits(3);
        } else {
          repVal = 0;
          repLen = 11 + reader.readBits(7);
        }
        if (idx + repLen > lengths.length) {
          throw new Error('Huffman code length repeat overflow');
        }
        lengths.fill(repVal, idx, idx + repLen);
        idx += repLen;
      }
    }

    return {
      litTree: buildHuffmanTree(lengths.subarray(0, hlit)),
      distTree: buildHuffmanTree(lengths.subarray(hlit))
    };
  }

  /**
   * Decompresses a raw RFC 1951 DEFLATE byte stream purely in JS.
   * @param {Uint8Array} inputBytes
   * @param {{ maxOutputBytes?: number, expectedSize?: number }} [options]
   * @returns {Uint8Array}
   */
  function inflateRaw(inputBytes, options = {}) {
    const bytes = inputBytes instanceof Uint8Array ? inputBytes : new Uint8Array(inputBytes);
    const maxOutputBytes = options.maxOutputBytes || 64 * 1024 * 1024;
    const initialCap = options.expectedSize && options.expectedSize > 0
      ? Math.min(maxOutputBytes, Math.max(256, options.expectedSize))
      : Math.max(256, bytes.length * 3);

    let out = new Uint8Array(initialCap);
    let outLen = 0;

    function ensureCapacity(extra) {
      if (outLen + extra > maxOutputBytes) {
        throw new Error(`DEFLATE output exceeds safety cap (${maxOutputBytes} bytes)`);
      }
      if (outLen + extra <= out.length) return;
      let nextLen = Math.max(out.length * 2, outLen + extra);
      nextLen = Math.min(nextLen, maxOutputBytes);
      const next = new Uint8Array(nextLen);
      next.set(out.subarray(0, outLen), 0);
      out = next;
    }

    const reader = createBitReader(bytes);
    let isFinal = 0;

    do {
      isFinal = reader.readBit();
      const btype = reader.readBits(2);

      if (btype === 0) {
        const len = reader.readUint16LEAligned();
        const nlen = reader.readUint16LEAligned();
        if ((len ^ 0xffff) !== nlen) {
          throw new Error('Corrupt stored DEFLATE block length check');
        }
        const raw = reader.readRawBytes(len);
        ensureCapacity(len);
        out.set(raw, outLen);
        outLen += len;
      } else if (btype === 1 || btype === 2) {
        const trees = btype === 1 ? getFixedTrees() : decodeDynamicTrees(reader);
        while (true) {
          const sym = decodeSymbol(reader, trees.litTree);
          if (sym < 256) {
            ensureCapacity(1);
            out[outLen++] = sym;
          } else if (sym === 256) {
            break;
          } else {
            const lenIdx = sym - 257;
            if (lenIdx >= LEN_BASE.length) throw new Error('Invalid DEFLATE length symbol');
            const length = LEN_BASE[lenIdx] + reader.readBits(LEN_EXTRA[lenIdx]);

            const distSym = decodeSymbol(reader, trees.distTree);
            if (distSym >= DIST_BASE.length) throw new Error('Invalid DEFLATE distance symbol');
            const distance = DIST_BASE[distSym] + reader.readBits(DIST_EXTRA[distSym]);
            if (distance > outLen) throw new Error('DEFLATE distance before start of output buffer');

            ensureCapacity(length);
            for (let i = 0; i < length; i++) {
              out[outLen] = out[outLen - distance];
              outLen += 1;
            }
          }
        }
      } else {
        throw new Error('Reserved DEFLATE block type 3');
      }
    } while (!isFinal);

    return out.subarray(0, outLen);
  }

  return {
    inflateRaw
  };
});
