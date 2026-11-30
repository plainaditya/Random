(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.NullTrace = root.NullTrace || {};
    Object.assign(root.NullTrace, factory());
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function sampleLocalBackground(rgba, width, height, cx, cy) {
    const x0 = Math.max(0, cx - 90);
    const x1 = Math.min(width - 1, cx + 90);
    const y0 = Math.max(0, cy - 28);
    const y1 = Math.min(height - 1, cy + 28);

    const buckets = new Map();
    let bestKey = null;
    let bestCount = -1;

    for (let y = y0; y <= y1; y += 2) {
      for (let x = x0; x <= x1; x += 2) {
        const i = (y * width + x) * 4;
        const qr = rgba[i] >> 4;
        const qg = rgba[i + 1] >> 4;
        const qb = rgba[i + 2] >> 4;
        const key = (qr << 8) | (qg << 4) | qb;
        let entry = buckets.get(key);
        if (!entry) {
          entry = { count: 0, sumR: 0, sumG: 0, sumB: 0 };
          buckets.set(key, entry);
        }
        entry.count += 1;
        entry.sumR += rgba[i];
        entry.sumG += rgba[i + 1];
        entry.sumB += rgba[i + 2];
        if (entry.count > bestCount) {
          bestCount = entry.count;
          bestKey = entry;
        }
      }
    }

    if (!bestKey || bestKey.count === 0) return { r: 0, g: 0, b: 0 };
    return {
      r: bestKey.sumR / bestKey.count,
      g: bestKey.sumG / bestKey.count,
      b: bestKey.sumB / bestKey.count
    };
  }

  /**
   * Detects the tight pixel bounding box of a text line or UI token near (clickX, clickY).
   * Works on both dark and light screenshots without OCR or external libraries.
   * @param {Uint8ClampedArray} rgba
   * @param {number} width
   * @param {number} height
   * @param {number} clickX
   * @param {number} clickY
   * @param {{ threshold?: number, maxGapX?: number }} [options]
   * @returns {{ x: number, y: number, width: number, height: number } | null}
   */
  function findSmartSnapRect(rgba, width, height, clickX, clickY, options = {}) {
    if (!rgba || width <= 0 || height <= 0) return null;
    const cx = Math.max(0, Math.min(width - 1, Math.round(clickX)));
    const cy = Math.max(0, Math.min(height - 1, Math.round(clickY)));
    const threshold = options.threshold ?? 28;
    const thresholdSq = threshold * threshold;
    const maxGapX = options.maxGapX ?? 16;

    const bg = sampleLocalBackground(rgba, width, height, cx, cy);

    function isFg(x, y) {
      if (x < 0 || y < 0 || x >= width || y >= height) return false;
      const i = (y * width + x) * 4;
      const dr = rgba[i] - bg.r;
      const dg = rgba[i + 1] - bg.g;
      const db = rgba[i + 2] - bg.b;
      return dr * dr + dg * dg + db * db > thresholdSq;
    }

    // Locate nearest foreground seed pixel within small search neighborhood
    let seedX = -1;
    let seedY = -1;
    let bestDist = Infinity;
    for (let dy = -12; dy <= 12; dy++) {
      for (let dx = -18; dx <= 18; dx++) {
        const sx = cx + dx;
        const sy = cy + dy;
        if (isFg(sx, sy)) {
          const d = dx * dx + dy * dy;
          if (d < bestDist) {
            bestDist = d;
            seedX = sx;
            seedY = sy;
          }
        }
      }
    }

    if (seedX < 0) return null;

    function rowHasFg(y, centerX) {
      const lx0 = Math.max(0, centerX - 48);
      const lx1 = Math.min(width - 1, centerX + 48);
      for (let x = lx0; x <= lx1; x++) {
        if (isFg(x, y)) return true;
      }
      return false;
    }

    // Expand vertically to find line height
    let top = seedY;
    let bottom = seedY;
    let gap = 0;
    for (let y = seedY - 1; y >= Math.max(0, seedY - 40); y--) {
      if (rowHasFg(y, seedX)) {
        top = y;
        gap = 0;
      } else {
        gap += 1;
        if (gap >= 3) break;
      }
    }

    gap = 0;
    for (let y = seedY + 1; y <= Math.min(height - 1, seedY + 40); y++) {
      if (rowHasFg(y, seedX)) {
        bottom = y;
        gap = 0;
      } else {
        gap += 1;
        if (gap >= 3) break;
      }
    }

    // Reject oversized non-text blocks (like giant gradients)
    if (bottom - top > 74) return null;

    function isContainerBorderCol(x) {
      // A vertical border extends continuously well above and below the text line
      const aboveOk = top - 6 >= 0 && isFg(x, top - 4) && isFg(x, top - 6);
      const belowOk = bottom + 6 < height && isFg(x, bottom + 4) && isFg(x, bottom + 6);
      return aboveOk && belowOk;
    }

    function colHasFg(x) {
      if (isContainerBorderCol(x)) return 'border';
      for (let y = top; y <= bottom; y++) {
        if (isFg(x, y)) return 'fg';
      }
      return 'empty';
    }

    // Scan left & right across characters / token
    let left = seedX;
    let right = seedX;
    let emptyRun = 0;

    for (let x = seedX - 1; x >= 0; x--) {
      const state = colHasFg(x);
      if (state === 'border') break;
      if (state === 'fg') {
        left = x;
        emptyRun = 0;
      } else {
        emptyRun += 1;
        if (emptyRun > maxGapX) break;
      }
    }

    emptyRun = 0;
    for (let x = seedX + 1; x < width; x++) {
      const state = colHasFg(x);
      if (state === 'border') break;
      if (state === 'fg') {
        right = x;
        emptyRun = 0;
      } else {
        emptyRun += 1;
        if (emptyRun > maxGapX) break;
      }
    }

    // Re-tighten top/bottom across the full detected horizontal span
    let tightTop = bottom;
    let tightBottom = top;
    for (let y = top; y <= bottom; y++) {
      for (let x = left; x <= right; x++) {
        if (isFg(x, y)) {
          if (y < tightTop) tightTop = y;
          if (y > tightBottom) tightBottom = y;
          break;
        }
      }
    }

    const padX = 5;
    const padY = 4;
    const fx = Math.max(0, left - padX);
    const fy = Math.max(0, tightTop - padY);
    const fr = Math.min(width, right + 1 + padX);
    const fb = Math.min(height, tightBottom + 1 + padY);
    const fw = fr - fx;
    const fh = fb - fy;

    if (fw < 8 || fh < 6) return null;
    return { x: fx, y: fy, width: fw, height: fh };
  }

  return { findSmartSnapRect };
});
