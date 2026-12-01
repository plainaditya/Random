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
   * Computes Shannon entropy (0..8 bits/byte) of a byte buffer.
   */
  function computeByteEntropy(bytes) {
    if (!bytes || bytes.length === 0) return 0;
    const freq = new Uint32Array(256);
    for (let i = 0; i < bytes.length; i++) {
      freq[bytes[i]] += 1;
    }
    let entropy = 0;
    const n = bytes.length;
    for (let b = 0; b < 256; b++) {
      if (freq[b] === 0) continue;
      const p = freq[b] / n;
      entropy -= p * Math.log2(p);
    }
    return Number(entropy.toFixed(4));
  }

  /**
   * Extracts the Least Significant Bit plane (bit 0) amplified to 0 or 255 for visual inspection.
   * @param {Uint8ClampedArray} rgba
   * @param {'all'|'r'|'g'|'b'} [channel='all']
   * @returns {Uint8ClampedArray}
   */
  function extractLsbPlaneRgba(rgba, channel = 'all') {
    const out = new Uint8ClampedArray(rgba.length);
    for (let i = 0; i < rgba.length; i += 4) {
      const rBit = (rgba[i] & 1) * 255;
      const gBit = (rgba[i + 1] & 1) * 255;
      const bBit = (rgba[i + 2] & 1) * 255;
      if (channel === 'r') {
        out[i] = rBit;
        out[i + 1] = rBit;
        out[i + 2] = rBit;
      } else if (channel === 'g') {
        out[i] = gBit;
        out[i + 1] = gBit;
        out[i + 2] = gBit;
      } else if (channel === 'b') {
        out[i] = bBit;
        out[i + 1] = bBit;
        out[i + 2] = bBit;
      } else {
        out[i] = rBit;
        out[i + 1] = gBit;
        out[i + 2] = bBit;
      }
      out[i + 3] = 255;
    }
    return out;
  }

  /**
   * Runs statistical LSB steganalysis (Pairs-of-Values chi-square parity balance & spatial LSB transition rate).
   * Note: Synthetic/flat UI graphics or lossy JPEGs behave differently from uniform random LSB payloads.
   */
  function analyzeLsbSteganalysis(rgba, width, height, trailingBytes = 0) {
    if (!rgba || width <= 0 || height <= 0) {
      return {
        lsbRatioR: 0,
        lsbRatioG: 0,
        lsbRatioB: 0,
        povBalanceScore: 0,
        lsbTransitionRate: 0,
        trailingBytes: trailingBytes || 0,
        verdict: 'clean',
        summary: 'No pixel buffer provided.'
      };
    }

    const totalPixels = width * height;
    const stride = Math.max(1, Math.floor(totalPixels / 150000)); // sample cleanly on huge photos
    let onesR = 0;
    let onesG = 0;
    let onesB = 0;
    let sampled = 0;
    let transitions = 0;
    let prevBit = -1;

    const histR = new Uint32Array(256);

    for (let p = 0; p < totalPixels; p += stride) {
      const i = p * 4;
      const r = rgba[i];
      const g = rgba[i + 1];
      const b = rgba[i + 2];

      histR[r] += 1;
      const bitR = r & 1;
      onesR += bitR;
      onesG += g & 1;
      onesB += b & 1;

      if (prevBit >= 0 && bitR !== prevBit) {
        transitions += 1;
      }
      prevBit = bitR;
      sampled += 1;
    }

    const lsbRatioR = sampled ? onesR / sampled : 0;
    const lsbRatioG = sampled ? onesG / sampled : 0;
    const lsbRatioB = sampled ? onesB / sampled : 0;
    const lsbTransitionRate = sampled > 1 ? transitions / (sampled - 1) : 0;

    // Pairs-of-Values (2k, 2k+1) chi-square statistic across active buckets
    let chiSq = 0;
    let activePairs = 0;
    for (let k = 0; k < 128; k++) {
      const c0 = histR[k * 2];
      const c1 = histR[k * 2 + 1];
      const pairSum = c0 + c1;
      if (pairSum >= 8) {
        const expected = pairSum / 2;
        chiSq += ((c0 - expected) * (c0 - expected)) / expected;
        activePairs += 1;
      }
    }

    // Normalized closeness of PoV pairs (near 1.0 = suspiciously equalized 2k/2k+1 pairs)
    const meanChi = activePairs > 0 ? chiSq / activePairs : 10;
    const povBalanceScore = activePairs >= 16 ? Number(Math.max(0, Math.min(1, 1 - meanChi / 4)).toFixed(3)) : 0;

    let verdict = 'clean';
    let summary = 'No trailing EOF payload or anomalous LSB equalization detected.';

    if (trailingBytes > 0) {
      verdict = 'payload_detected';
      summary = `Detected ${trailingBytes} hidden bytes appended past image EOF marker (EOI/IEND).`;
    } else if (
      povBalanceScore >= 0.86 &&
      Math.abs(lsbRatioR - 0.5) < 0.03 &&
      lsbTransitionRate > 0.42 &&
      lsbTransitionRate < 0.58
    ) {
      verdict = 'suspicious';
      summary = 'High LSB PoV equalization & ~50% random bit transition rate — review LSB bit-plane for hidden payloads.';
    }

    return {
      lsbRatioR: Number(lsbRatioR.toFixed(4)),
      lsbRatioG: Number(lsbRatioG.toFixed(4)),
      lsbRatioB: Number(lsbRatioB.toFixed(4)),
      povBalanceScore,
      lsbTransitionRate: Number(lsbTransitionRate.toFixed(4)),
      trailingBytes: trailingBytes || 0,
      verdict,
      summary
    };
  }

  /**
   * Computes Peak Signal-to-Noise Ratio (PSNR) and Mean Absolute Error between two equal-sized RGBA buffers.
   */
  function computeImageQualityMetrics(rgbaA, rgbaB) {
    if (!rgbaA || !rgbaB || rgbaA.length !== rgbaB.length || rgbaA.length === 0) {
      return { psnrDb: 0, mae: 0, changedPercent: 0 };
    }
    let mseSum = 0;
    let maeSum = 0;
    let changedPixels = 0;
    const pixels = rgbaA.length / 4;

    for (let i = 0; i < rgbaA.length; i += 4) {
      const dr = rgbaA[i] - rgbaB[i];
      const dg = rgbaA[i + 1] - rgbaB[i + 1];
      const db = rgbaA[i + 2] - rgbaB[i + 2];
      mseSum += dr * dr + dg * dg + db * db;
      const absDelta = Math.abs(dr) + Math.abs(dg) + Math.abs(db);
      maeSum += absDelta;
      if (absDelta > 8) changedPixels += 1;
    }

    const mse = mseSum / (pixels * 3);
    const psnrDb = mse === 0 ? 99.9 : Number((10 * Math.log10((255 * 255) / mse)).toFixed(2));
    const mae = Number((maeSum / (pixels * 3)).toFixed(2));
    const changedPercent = Number(((changedPixels / pixels) * 100).toFixed(2));

    return { psnrDb, mae, changedPercent };
  }

  return {
    computeByteEntropy,
    extractLsbPlaneRgba,
    analyzeLsbSteganalysis,
    computeImageQualityMetrics
  };
});
