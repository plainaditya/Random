(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./smartSnap'));
  } else {
    root.NullTrace = root.NullTrace || {};
    Object.assign(root.NullTrace, factory(root.NullTrace));
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (deps) {
  'use strict';

  const { findSmartSnapRect } = deps;

  function toLuminance(rgba, width, height) {
    const lum = new Uint8Array(width * height);
    for (let i = 0, p = 0; p < lum.length; p++, i += 4) {
      lum[p] = (rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) >> 8;
    }
    return lum;
  }

  function matches11311Ratio(counts) {
    let total = 0;
    for (let i = 0; i < 5; i++) {
      if (counts[i] <= 0) return false;
      total += counts[i];
    }
    if (total < 7) return false;
    const unit = total / 7;
    const maxVar = unit * 0.55;
    return (
      Math.abs(counts[0] - unit) <= maxVar &&
      Math.abs(counts[1] - unit) <= maxVar &&
      Math.abs(counts[2] - 3 * unit) <= 3 * maxVar &&
      Math.abs(counts[3] - unit) <= maxVar &&
      Math.abs(counts[4] - unit) <= maxVar
    );
  }

  function verifyVerticalFinder(bin, width, height, cx, cy, expectedTotal) {
    const half = Math.ceil(expectedTotal);
    const yStart = Math.max(0, cy - half);
    const yEnd = Math.min(height - 1, cy + half);
    let dark = [];
    let runs = [];
    let cur = bin[yStart * width + cx];
    let len = 0;

    for (let y = yStart; y <= yEnd; y++) {
      const v = bin[y * width + cx];
      if (v === cur) {
        len += 1;
      } else {
        runs.push({ dark: cur === 1, len });
        cur = v;
        len = 1;
      }
    }
    runs.push({ dark: cur === 1, len });

    for (let i = 0; i <= runs.length - 5; i++) {
      if (runs[i].dark && !runs[i + 1].dark && runs[i + 2].dark && !runs[i + 3].dark && runs[i + 4].dark) {
        const c = [runs[i].len, runs[i + 1].len, runs[i + 2].len, runs[i + 3].len, runs[i + 4].len];
        if (matches11311Ratio(c)) {
          dark = c;
          break;
        }
      }
    }
    return dark.length === 5;
  }

  /**
   * Scans pixel luminance for QR Code 1:1:3:1:1 finder patterns and groups nearby finder hits
   * into candidate QR code bounding rectangles.
   */
  function detectQrFinderCandidates(rgba, width, height) {
    if (!rgba || width < 21 || height < 21) return [];
    const lum = toLuminance(rgba, width, height);

    // Local/global adaptive threshold
    let sum = 0;
    const step = Math.max(1, Math.floor((width * height) / 40000));
    let count = 0;
    for (let p = 0; p < lum.length; p += step) {
      sum += lum[p];
      count += 1;
    }
    const thresh = Math.min(200, Math.max(60, Math.round((sum / Math.max(1, count)) * 0.88)));

    const bin = new Uint8Array(lum.length);
    for (let i = 0; i < lum.length; i++) {
      bin[i] = lum[i] < thresh ? 1 : 0;
    }

    const centers = [];
    const rowStep = height > 400 ? 2 : 1;

    for (let y = 2; y < height - 2; y += rowStep) {
      const stateCounts = [0, 0, 0, 0, 0];
      let currentState = 0;

      for (let x = 0; x < width; x++) {
        const isDark = bin[y * width + x] === 1;
        if (isDark) {
          if ((currentState & 1) === 1) currentState += 1;
          stateCounts[currentState] += 1;
        } else {
          if ((currentState & 1) === 0) {
            if (currentState === 4) {
              if (matches11311Ratio(stateCounts)) {
                const totalW = stateCounts[0] + stateCounts[1] + stateCounts[2] + stateCounts[3] + stateCounts[4];
                const centerX = Math.round(x - stateCounts[4] - stateCounts[3] - stateCounts[2] / 2);
                if (verifyVerticalFinder(bin, width, height, centerX, y, totalW)) {
                  centers.push({ x: centerX, y, size: totalW });
                }
              }
              stateCounts[0] = stateCounts[2];
              stateCounts[1] = stateCounts[3];
              stateCounts[2] = stateCounts[4];
              stateCounts[3] = 1;
              stateCounts[4] = 0;
              currentState = 3;
            } else {
              currentState += 1;
              stateCounts[currentState] += 1;
            }
          } else {
            stateCounts[currentState] += 1;
          }
        }
      }
    }

    if (centers.length === 0) return [];

    // Cluster adjacent row hits belonging to the same finder pattern square
    const finders = [];
    for (const c of centers) {
      const existing = finders.find(
        (f) => Math.abs(f.x - c.x) < Math.max(12, f.size * 0.6) && Math.abs(f.y - c.y) < Math.max(12, f.size * 0.6)
      );
      if (existing) {
        existing.x = Math.round((existing.x * existing.n + c.x) / (existing.n + 1));
        existing.y = Math.round((existing.y * existing.n + c.y) / (existing.n + 1));
        existing.size = Math.max(existing.size, c.size);
        existing.n += 1;
      } else {
        finders.push({ x: c.x, y: c.y, size: c.size, n: 1 });
      }
    }

    const validFinders = finders.filter((f) => f.n >= 2);
    if (validFinders.length === 0) return [];

    // Group clusters of finders within QR span (<= 8 * finderSize) into single QR bounding boxes
    const used = new Set();
    const candidates = [];

    for (let i = 0; i < validFinders.length; i++) {
      if (used.has(i)) continue;
      used.add(i);
      const group = [validFinders[i]];
      const maxSpan = Math.max(80, validFinders[i].size * 7);

      let added = true;
      while (added) {
        added = false;
        for (let j = 0; j < validFinders.length; j++) {
          if (used.has(j)) continue;
          const f = validFinders[j];
          if (group.some((g) => Math.hypot(g.x - f.x, g.y - f.y) <= maxSpan)) {
            used.add(j);
            group.push(f);
            added = true;
          }
        }
      }

      if (group.length >= 2) {
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (const g of group) {
          const half = Math.ceil(g.size * 0.6);
          if (g.x - half < minX) minX = g.x - half;
          if (g.y - half < minY) minY = g.y - half;
          if (g.x + half > maxX) maxX = g.x + half;
          if (g.y + half > maxY) maxY = g.y + half;
        }
        const pad = 6;
        const rx = Math.max(0, minX - pad);
        const ry = Math.max(0, minY - pad);
        const rw = Math.min(width - rx, maxX - minX + pad * 2);
        const rh = Math.min(height - ry, maxY - minY + pad * 2);
        candidates.push({
          x: rx,
          y: ry,
          width: rw,
          height: rh,
          kind: 'qr',
          reason: `QR / Matrix Pattern (${group.length} finders)`
        });
      }
    }

    return candidates;
  }

  /**
   * Scans UI screenshots for high-density text-line regions (tokens, keys, emails, labels)
   * using row contrast transitions and Magic Line Snap tightening.
   */
  function scanTextRowCandidates(rgba, width, height, options = {}) {
    if (!rgba || width < 40 || height < 20) return [];
    const maxResults = options.maxResults || 16;
    const candidates = [];

    function overlapsExisting(box) {
      return candidates.some((c) => {
        const ix = Math.max(0, Math.min(c.x + c.width, box.x + box.width) - Math.max(c.x, box.x));
        const iy = Math.max(0, Math.min(c.y + c.height, box.y + box.height) - Math.max(c.y, box.y));
        const interArea = ix * iy;
        const minArea = Math.min(c.width * c.height, box.width * box.height);
        return interArea > minArea * 0.35;
      });
    }

    const stepY = Math.max(10, Math.round(height / 42));
    const stepX = Math.max(48, Math.round(width / 10));

    for (let y = 16; y < height - 16; y += stepY) {
      for (let x = 24; x < width - 24; x += stepX) {
        // Quick contrast check before invoking full snap
        const iCenter = (y * width + x) * 4;
        const iLeft = (y * width + Math.max(0, x - 14)) * 4;
        const diff =
          Math.abs(rgba[iCenter] - rgba[iLeft]) +
          Math.abs(rgba[iCenter + 1] - rgba[iLeft + 1]) +
          Math.abs(rgba[iCenter + 2] - rgba[iLeft + 2]);
        if (diff < 35) continue;

        const box = findSmartSnapRect(rgba, width, height, x, y);
        if (!box) continue;
        // Filter for typical UI text tokens / lines (not tiny dots, not massive banners)
        if (box.width < 68 || box.width > width * 0.78) continue;
        if (box.height < 12 || box.height > 44) continue;
        if (overlapsExisting(box)) continue;

        candidates.push({
          ...box,
          kind: 'text',
          reason: `Detected Text Token (${box.width}×${box.height})`
        });
        if (candidates.length >= maxResults) return candidates;
      }
    }

    return candidates;
  }

  /**
   * Detects 1D vertical-bar barcode candidates by spotting horizontal dense alternating dark/light runs
   * repeated consistently across consecutive scan rows.
   */
  function detectBarcodeCandidates(rgba, width, height) {
    if (!rgba || width < 64 || height < 24) return [];
    const lum = toLuminance(rgba, width, height);
    const hits = [];
    const yStep = 2;

    for (let y = 6; y < height - 6; y += yStep) {
      let runEdges = 0;
      let segStart = -1;
      let prevDark = lum[y * width] < 130;

      for (let x = 1; x < width; x++) {
        const dark = lum[y * width + x] < 130;
        if (dark !== prevDark) {
          if (segStart < 0) segStart = x;
          runEdges += 1;
          prevDark = dark;
        } else if (x - (segStart < 0 ? x : segStart) > 12 && !dark) {
          // Wide light gap resets span if run hasn't closed inside compact bar sequence
          let gapCount = 0;
          while (x + gapCount < width && lum[y * width + x + gapCount] >= 130 && gapCount < 16) gapCount++;
          if (gapCount >= 14) {
            if (runEdges >= 18 && x - segStart >= 48) {
              hits.push({ y, x1: segStart, x2: x });
            }
            runEdges = 0;
            segStart = -1;
          }
        }
      }
      if (runEdges >= 18 && segStart >= 0 && width - segStart >= 48) {
        hits.push({ y, x1: segStart, x2: width - 1 });
      }
    }

    if (hits.length < 4) return [];

    // Group adjacent vertical scan rows with overlapping horizontal extents
    const groups = [];
    for (const h of hits) {
      const match = groups.find(
        (g) =>
          Math.abs(h.y - g.maxY) <= 6 &&
          Math.min(h.x2, g.x2) - Math.max(h.x1, g.x1) >= 24
      );
      if (match) {
        match.x1 = Math.min(match.x1, h.x1);
        match.x2 = Math.max(match.x2, h.x2);
        match.maxY = h.y;
        match.count += 1;
      } else {
        groups.push({ x1: h.x1, x2: h.x2, minY: h.y, maxY: h.y, count: 1 });
      }
    }

    return groups
      .filter((g) => g.count >= 4 && g.maxY - g.minY >= 14 && g.x2 - g.x1 >= 52)
      .map((g) => ({
        x: Math.max(0, g.x1 - 4),
        y: Math.max(0, g.minY - 4),
        width: Math.min(width - Math.max(0, g.x1 - 4), g.x2 - g.x1 + 8),
        height: Math.min(height - Math.max(0, g.minY - 4), g.maxY - g.minY + 8),
        kind: 'barcode',
        reason: `1D Barcode Pattern (${g.x2 - g.x1}×${g.maxY - g.minY})`
      }));
  }

  return {
    detectQrFinderCandidates,
    detectBarcodeCandidates,
    scanTextRowCandidates
  };
});
