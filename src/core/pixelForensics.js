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
   * Extracts any specific bit plane (0..7) across all RGB channels, a single RGB channel, or luminance.
   */
  function extractBitPlaneRgba(rgba, bitIndex = 0, channel = 'all') {
    const bit = Math.max(0, Math.min(7, Number(bitIndex) || 0));
    const mask = 1 << bit;
    const out = new Uint8ClampedArray(rgba.length);

    for (let i = 0; i < rgba.length; i += 4) {
      if (channel === 'r' || channel === 'g' || channel === 'b') {
        const offset = channel === 'r' ? 0 : channel === 'g' ? 1 : 2;
        const v = (rgba[i + offset] & mask) !== 0 ? 255 : 0;
        out[i] = v;
        out[i + 1] = v;
        out[i + 2] = v;
      } else if (channel === 'lum') {
        const lum = Math.round(0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2]);
        const v = (lum & mask) !== 0 ? 255 : 0;
        out[i] = v;
        out[i + 1] = v;
        out[i + 2] = v;
      } else {
        out[i] = (rgba[i] & mask) !== 0 ? 255 : 0;
        out[i + 1] = (rgba[i + 1] & mask) !== 0 ? 255 : 0;
        out[i + 2] = (rgba[i + 2] & mask) !== 0 ? 255 : 0;
      }
      out[i + 3] = 255;
    }

    return out;
  }

  /**
   * Computes a Laplacian high-pass / Error Level Variance map amplifying compression boundaries,
   * pasted screenshots, clone patches, and low-contrast hidden text.
   */
  function computeErrorLevelRgba(rgba, width, height, gain = 9) {
    const out = new Uint8ClampedArray(rgba.length);
    if (!rgba || width < 3 || height < 3) return out;

    const g = Math.max(1, Math.min(32, Number(gain) || 9));
    for (let y = 0; y < height; y++) {
      const yPrev = y > 0 ? y - 1 : 0;
      const yNext = y < height - 1 ? y + 1 : height - 1;
      for (let x = 0; x < width; x++) {
        const xPrev = x > 0 ? x - 1 : 0;
        const xNext = x < width - 1 ? x + 1 : width - 1;

        const idx = (y * width + x) * 4;
        const left = (y * width + xPrev) * 4;
        const right = (y * width + xNext) * 4;
        const up = (yPrev * width + x) * 4;
        const down = (yNext * width + x) * 4;

        for (let c = 0; c < 3; c++) {
          const avg = (rgba[left + c] + rgba[right + c] + rgba[up + c] + rgba[down + c]) * 0.25;
          const diff = Math.abs(rgba[idx + c] - avg) * g;
          out[idx + c] = diff > 255 ? 255 : diff;
        }
        out[idx + 3] = 255;
      }
    }
    return out;
  }

  /**
   * Computes 256-bin R, G, B, and Luminance pixel value histograms.
   */
  function computeRgbHistogram(rgba) {
    const r = new Uint32Array(256);
    const g = new Uint32Array(256);
    const b = new Uint32Array(256);
    const lum = new Uint32Array(256);
    if (!rgba || rgba.length < 4) {
      return { r, g, b, lum, maxBin: 0, totalPixels: 0 };
    }

    const totalPixels = Math.floor(rgba.length / 4);
    const stride = Math.max(1, Math.floor(totalPixels / 250000));
    let sampled = 0;

    for (let p = 0; p < totalPixels; p += stride) {
      const i = p * 4;
      const rv = rgba[i];
      const gv = rgba[i + 1];
      const bv = rgba[i + 2];
      const lv = Math.min(255, Math.round(0.299 * rv + 0.587 * gv + 0.114 * bv));
      r[rv] += 1;
      g[gv] += 1;
      b[bv] += 1;
      lum[lv] += 1;
      sampled += 1;
    }

    let maxBin = 1;
    for (let k = 0; k < 256; k++) {
      if (r[k] > maxBin) maxBin = r[k];
      if (g[k] > maxBin) maxBin = g[k];
      if (b[k] > maxBin) maxBin = b[k];
    }

    return { r, g, b, lum, maxBin, totalPixels: sampled };
  }

  /**
   * Neutralizes fragile LSB steganography & invisible spatial watermarks by replacing the lowest N bits
   * with CSPRNG noise while preserving high perceptual PSNR (> 44 dB for N=1..2).
   */
  function applyLsbWashRgba(rgba, bitDepth = 1) {
    const out = new Uint8ClampedArray(rgba);
    const bits = Math.max(1, Math.min(3, Number(bitDepth) || 1));
    const clearMask = ~((1 << bits) - 1) & 0xff;
    const randMask = (1 << bits) - 1;

    const chunkSize = 16384;
    const randBuf = new Uint8Array(chunkSize);
    const fillRand = () => {
      if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
        crypto.getRandomValues(randBuf);
      } else {
        for (let k = 0; k < chunkSize; k++) randBuf[k] = Math.floor(Math.random() * 256);
      }
    };
    fillRand();

    let rPos = 0;
    for (let i = 0; i < out.length; i += 4) {
      if (rPos + 3 >= chunkSize) {
        fillRand();
        rPos = 0;
      }
      out[i] = (out[i] & clearMask) | (randBuf[rPos++] & randMask);
      out[i + 1] = (out[i + 1] & clearMask) | (randBuf[rPos++] & randMask);
      out[i + 2] = (out[i + 2] & clearMask) | (randBuf[rPos++] & randMask);
    }
    return out;
  }

  /**
   * Computes a normalized 0..100 Privacy Threat Posture Score across 4 security dimensions.
   */
  function computeForensicThreatScore(report, extra = {}) {
    const tags = (report && report.tags) || [];
    let identity = 0;
    let location = report && report.gpsCoordinates ? 45 : 0;
    let activeThreats = 0;
    let hiddenChannels = 0;

    for (const t of tags) {
      const cat = String(t.category || '').toLowerCase();
      const risk = String(t.risk || 'low').toLowerCase();
      const weight = risk === 'high' ? 18 : risk === 'medium' ? 10 : 5;

      if (cat.includes('gps') || cat.includes('location')) {
        location += 25;
      } else if (
        cat.includes('xss') ||
        cat.includes('script') ||
        cat.includes('beacon') ||
        cat.includes('macro') ||
        cat.includes('event') ||
        cat.includes('uri')
      ) {
        activeThreats += 28;
      } else if (
        cat.includes('hidden') ||
        cat.includes('eof') ||
        cat.includes('thumbnail') ||
        cat.includes('embedded') ||
        cat.includes('comment')
      ) {
        hiddenChannels += weight;
      } else {
        identity += weight;
      }
    }

    const steg = extra.stegReport;
    if (steg) {
      if (steg.verdict === 'payload_detected') hiddenChannels += 35;
      else if (steg.verdict === 'suspicious') hiddenChannels += 18;
    }

    if (extra.unicodeCount > 0) {
      hiddenChannels += Math.min(35, extra.unicodeCount * 10);
    }

    const clamped = {
      identity: Math.min(100, identity),
      location: Math.min(100, location),
      activeThreats: Math.min(100, activeThreats),
      hiddenChannels: Math.min(100, hiddenChannels)
    };

    const rawTotal = Math.round(
      Math.min(
        100,
        clamped.location * 0.45 +
          clamped.activeThreats * 0.55 +
          clamped.identity * 0.38 +
          clamped.hiddenChannels * 0.42
      )
    );
    const grade = rawTotal === 0 ? 'A+ SAFE' : rawTotal < 30 ? 'B LOW RISK' : rawTotal < 65 ? 'C ELEVATED' : 'F CRITICAL';

    return {
      score: rawTotal,
      grade,
      categories: clamped
    };
  }

  return {
    extractBitPlaneRgba,
    computeErrorLevelRgba,
    computeRgbHistogram,
    applyLsbWashRgba,
    computeForensicThreatScore
  };
});
