(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.NullTrace = root.NullTrace || {};
    Object.assign(root.NullTrace, factory());
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const REDACTION_TYPES = new Set(['solid', 'pixelate', 'noise', 'blur', 'brush', 'ellipse']);

  const STUDIO_BACKDROPS = {
    obsidian: {
      label: 'Obsidian',
      stops: ['#0f172a', '#1e293b', '#090d16'],
      swatch: 'linear-gradient(135deg, #0f172a, #1e293b)'
    },
    indigo: {
      label: 'Midnight Indigo',
      stops: ['#1e1b4b', '#312e81', '#0f172a'],
      swatch: 'linear-gradient(135deg, #312e81, #0f172a)'
    },
    emerald: {
      label: 'Deep Teal',
      stops: ['#042f2e', '#115e59', '#090d16'],
      swatch: 'linear-gradient(135deg, #115e59, #042f2e)'
    },
    amber: {
      label: 'Warm Copper',
      stops: ['#451a03', '#78350f', '#1c1917'],
      swatch: 'linear-gradient(135deg, #78350f, #1c1917)'
    },
    paper: {
      label: 'Light Paper',
      stops: ['#f1f5f9', '#e2e8f0', '#cbd5e1'],
      swatch: 'linear-gradient(135deg, #f8fafc, #cbd5e1)',
      lightText: false
    },
    transparent: {
      label: 'Transparent',
      stops: null,
      swatch: 'repeating-conic-gradient(#334155 0% 25%, #1e293b 0% 50%) 50% / 10px 10px'
    }
  };

  function normalizeRect(x1, y1, x2, y2) {
    const x = Math.min(x1, x2);
    const y = Math.min(y1, y2);
    const width = Math.abs(x2 - x1);
    const height = Math.abs(y2 - y1);
    return { x, y, width, height };
  }

  function clampRect(rect, maxW, maxH) {
    const x = Math.max(0, Math.min(maxW, Math.round(rect.x)));
    const y = Math.max(0, Math.min(maxH, Math.round(rect.y)));
    const right = Math.max(x, Math.min(maxW, Math.round(rect.x + rect.width)));
    const bottom = Math.max(y, Math.min(maxH, Math.round(rect.y + rect.height)));
    return {
      x,
      y,
      width: Math.max(0, right - x),
      height: Math.max(0, bottom - y)
    };
  }

  function distanceToSegment(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;
    if (lenSq === 0) return Math.hypot(px - x1, py - y1);
    const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }

  function getBrushBounds(layer) {
    const pts = layer.points || [];
    if (pts.length === 0) return { x: 0, y: 0, width: 0, height: 0 };
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    const r = layer.radius || 18;
    for (const p of pts) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    return {
      x: minX - r,
      y: minY - r,
      width: maxX - minX + r * 2,
      height: maxY - minY + r * 2
    };
  }

  function getTextCalloutBox(layer) {
    const text = String(layer.text || 'Note');
    const fontSize = Math.max(12, Math.min(40, layer.fontSize || 16));
    const estWidth = Math.max(48, Math.round(text.length * fontSize * 0.62) + 22);
    const estHeight = Math.round(fontSize * 1.75);
    return {
      x: Math.round(layer.x - estWidth / 2),
      y: Math.round(layer.y - estHeight / 2),
      width: estWidth,
      height: estHeight
    };
  }

  function hitTestLayer(layers, px, py, tolerance = 8) {
    for (let i = layers.length - 1; i >= 0; i--) {
      const layer = layers[i];
      if (layer.hidden) continue;

      if (layer.type === 'arrow') {
        if (distanceToSegment(px, py, layer.x1, layer.y1, layer.x2, layer.y2) <= tolerance + (layer.strokeWidth || 4) / 2) {
          return layer;
        }
      } else if (layer.type === 'step') {
        const radius = layer.radius || 18;
        if (Math.hypot(px - layer.x, py - layer.y) <= radius + 4) {
          return layer;
        }
      } else if (layer.type === 'brush') {
        const pts = layer.points || [];
        const hitR = (layer.radius || 18) + tolerance;
        if (pts.length === 1 && Math.hypot(px - pts[0].x, py - pts[0].y) <= hitR) {
          return layer;
        }
        for (let j = 0; j < pts.length - 1; j++) {
          if (distanceToSegment(px, py, pts[j].x, pts[j].y, pts[j + 1].x, pts[j + 1].y) <= hitR) {
            return layer;
          }
        }
      } else if (layer.type === 'text') {
        const box = getTextCalloutBox(layer);
        if (
          px >= box.x - tolerance &&
          px <= box.x + box.width + tolerance &&
          py >= box.y - tolerance &&
          py <= box.y + box.height + tolerance
        ) {
          return layer;
        }
      } else if (layer.type === 'ellipse') {
        const rx = Math.max(1, layer.width / 2) + tolerance;
        const ry = Math.max(1, layer.height / 2) + tolerance;
        const cx = layer.x + layer.width / 2;
        const cy = layer.y + layer.height / 2;
        const nx = (px - cx) / rx;
        const ny = (py - cy) / ry;
        if (nx * nx + ny * ny <= 1) {
          return layer;
        }
      } else {
        if (
          px >= layer.x - tolerance &&
          px <= layer.x + layer.width + tolerance &&
          py >= layer.y - tolerance &&
          py <= layer.y + layer.height + tolerance
        ) {
          return layer;
        }
      }
    }
    return null;
  }

  function getLayerHandles(layer) {
    if (!layer) return [];
    if (layer.type === 'arrow') {
      return [
        { id: 'start', x: layer.x1, y: layer.y1, cursor: 'grab' },
        { id: 'end', x: layer.x2, y: layer.y2, cursor: 'grab' }
      ];
    }
    if (layer.type === 'step' || layer.type === 'brush' || layer.type === 'text') {
      return [];
    }
    const { x, y, width, height } = layer;
    const mx = x + width / 2;
    const my = y + height / 2;
    return [
      { id: 'nw', x, y, cursor: 'nwse-resize' },
      { id: 'n', x: mx, y, cursor: 'ns-resize' },
      { id: 'ne', x: x + width, y, cursor: 'nesw-resize' },
      { id: 'e', x: x + width, y: my, cursor: 'ew-resize' },
      { id: 'se', x: x + width, y: y + height, cursor: 'nwse-resize' },
      { id: 's', x: mx, y: y + height, cursor: 'ns-resize' },
      { id: 'sw', x, y: y + height, cursor: 'nesw-resize' },
      { id: 'w', x, y: my, cursor: 'ew-resize' }
    ];
  }

  function hitTestHandle(layer, px, py, radius = 9) {
    const handles = getLayerHandles(layer);
    for (const h of handles) {
      if (Math.hypot(px - h.x, py - h.y) <= radius) {
        return h;
      }
    }
    return null;
  }

  function applyHandleDrag(layer, handleId, px, py, maxW, maxH) {
    const updated = { ...layer };
    if (layer.type === 'arrow') {
      const cx = Math.max(0, Math.min(maxW, px));
      const cy = Math.max(0, Math.min(maxH, py));
      if (handleId === 'start') {
        updated.x1 = cx;
        updated.y1 = cy;
      } else if (handleId === 'end') {
        updated.x2 = cx;
        updated.y2 = cy;
      }
      return updated;
    }

    let left = layer.x;
    let top = layer.y;
    let right = layer.x + layer.width;
    let bottom = layer.y + layer.height;

    if (handleId.includes('w')) left = Math.min(right - 8, Math.max(0, px));
    if (handleId.includes('e')) right = Math.max(left + 8, Math.min(maxW, px));
    if (handleId.includes('n')) top = Math.min(bottom - 8, Math.max(0, py));
    if (handleId.includes('s')) bottom = Math.max(top + 8, Math.min(maxH, py));

    updated.x = Math.round(left);
    updated.y = Math.round(top);
    updated.width = Math.round(right - left);
    updated.height = Math.round(bottom - top);
    return updated;
  }

  function nudgeLayer(layer, dx, dy, maxW, maxH) {
    const copy = JSON.parse(JSON.stringify(layer));
    if (copy.type === 'arrow') {
      copy.x1 = Math.max(0, Math.min(maxW, copy.x1 + dx));
      copy.y1 = Math.max(0, Math.min(maxH, copy.y1 + dy));
      copy.x2 = Math.max(0, Math.min(maxW, copy.x2 + dx));
      copy.y2 = Math.max(0, Math.min(maxH, copy.y2 + dy));
    } else if (copy.type === 'step' || copy.type === 'text') {
      copy.x = Math.max(0, Math.min(maxW, copy.x + dx));
      copy.y = Math.max(0, Math.min(maxH, copy.y + dy));
    } else if (copy.type === 'brush') {
      copy.points = (copy.points || []).map((p) => ({
        x: Math.max(0, Math.min(maxW, p.x + dx)),
        y: Math.max(0, Math.min(maxH, p.y + dy))
      }));
    } else {
      copy.x = Math.max(0, Math.min(maxW - copy.width, copy.x + dx));
      copy.y = Math.max(0, Math.min(maxH - copy.height, copy.y + dy));
    }
    return copy;
  }

  function duplicateLayer(layer, newId, maxW, maxH) {
    const dup = nudgeLayer(layer, 18, 18, maxW, maxH);
    dup.id = newId;
    if (dup.type === 'step' && typeof dup.step === 'number') {
      dup.step += 1;
    }
    return dup;
  }

  function remapLayersForCrop(layers, cropRect) {
    const cx = cropRect.x;
    const cy = cropRect.y;
    const cw = cropRect.width;
    const ch = cropRect.height;
    const next = [];

    for (const layer of layers) {
      if (layer.type === 'arrow') {
        const nx1 = layer.x1 - cx;
        const ny1 = layer.y1 - cy;
        const nx2 = layer.x2 - cx;
        const ny2 = layer.y2 - cy;
        const inBounds =
          (nx1 >= -20 && nx1 <= cw + 20 && ny1 >= -20 && ny1 <= ch + 20) ||
          (nx2 >= -20 && nx2 <= cw + 20 && ny2 >= -20 && ny2 <= ch + 20);
        if (inBounds) {
          next.push({ ...layer, x1: nx1, y1: ny1, x2: nx2, y2: ny2 });
        }
      } else if (layer.type === 'step' || layer.type === 'text') {
        const nx = layer.x - cx;
        const ny = layer.y - cy;
        if (nx >= 0 && nx <= cw && ny >= 0 && ny <= ch) {
          next.push({ ...layer, x: nx, y: ny });
        }
      } else if (layer.type === 'brush') {
        const shiftedPts = (layer.points || []).map((p) => ({ x: p.x - cx, y: p.y - cy }));
        const hasVisible = shiftedPts.some((p) => p.x >= -layer.radius && p.x <= cw + layer.radius && p.y >= -layer.radius && p.y <= ch + layer.radius);
        if (hasVisible) {
          next.push({ ...layer, points: shiftedPts });
        }
      } else {
        const shifted = {
          ...layer,
          x: layer.x - cx,
          y: layer.y - cy
        };
        const clamped = clampRect(shifted, cw, ch);
        if (clamped.width >= 4 && clamped.height >= 4) {
          next.push({ ...shifted, ...clamped });
        }
      }
    }
    return next;
  }

  class HistoryStack {
    constructor(initialState, limit = 30) {
      this.limit = limit;
      this.entries = [this.clone(initialState)];
      this.index = 0;
    }

    clone(state) {
      return {
        ...state,
        layers: Array.isArray(state.layers) ? JSON.parse(JSON.stringify(state.layers)) : [],
        sourceCanvas: state.sourceCanvas || null
      };
    }

    current() {
      return this.clone(this.entries[this.index]);
    }

    push(nextState) {
      const truncated = this.entries.slice(0, this.index + 1);
      truncated.push(this.clone(nextState));
      if (truncated.length > this.limit) {
        truncated.shift();
      }
      this.entries = truncated;
      this.index = this.entries.length - 1;
    }

    canUndo() {
      return this.index > 0;
    }

    canRedo() {
      return this.index < this.entries.length - 1;
    }

    undo() {
      if (!this.canUndo()) return null;
      this.index -= 1;
      return this.current();
    }

    redo() {
      if (!this.canRedo()) return null;
      this.index += 1;
      return this.current();
    }

    clear() {
      this.entries.forEach((entry) => {
        if (entry) {
          entry.sourceCanvas = null;
          entry.layers = [];
        }
      });
      this.entries = [];
      this.index = -1;
    }
  }

  // --- Pixel Destruction & Annotation Drawing ---

  function applyPixelate(ctx, x, y, w, h, blockSize = 14) {
    const safeBlock = Math.max(4, Math.min(48, Math.round(blockSize)));
    const imgData = ctx.getImageData(x, y, w, h);
    const data = imgData.data;

    for (let by = 0; by < h; by += safeBlock) {
      const bh = Math.min(safeBlock, h - by);
      for (let bx = 0; bx < w; bx += safeBlock) {
        const bw = Math.min(safeBlock, w - bx);
        let r = 0;
        let g = 0;
        let b = 0;
        let a = 0;
        const count = bw * bh;

        for (let py = 0; py < bh; py++) {
          const rowStart = ((by + py) * w + bx) * 4;
          for (let px = 0; px < bw; px++) {
            const idx = rowStart + px * 4;
            r += data[idx];
            g += data[idx + 1];
            b += data[idx + 2];
            a += data[idx + 3];
          }
        }

        const avgR = Math.round(r / count);
        const avgG = Math.round(g / count);
        const avgB = Math.round(b / count);
        const avgA = Math.round(a / count);

        for (let py = 0; py < bh; py++) {
          const rowStart = ((by + py) * w + bx) * 4;
          for (let px = 0; px < bw; px++) {
            const idx = rowStart + px * 4;
            data[idx] = avgR;
            data[idx + 1] = avgG;
            data[idx + 2] = avgB;
            data[idx + 3] = avgA;
          }
        }
      }
    }
    ctx.putImageData(imgData, x, y);
  }

  function applyCryptoNoise(ctx, x, y, w, h, cellSize = 4) {
    const safeCell = Math.max(2, Math.min(16, Math.round(cellSize)));
    const imgData = ctx.getImageData(x, y, w, h);
    const data = imgData.data;

    const cols = Math.ceil(w / safeCell);
    const rows = Math.ceil(h / safeCell);
    const totalCells = cols * rows;
    const rand = new Uint8Array(totalCells * 3);

    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      // Split into 65536-byte chunks per Web Crypto API spec limit
      for (let offset = 0; offset < rand.length; offset += 65536) {
        crypto.getRandomValues(rand.subarray(offset, Math.min(rand.length, offset + 65536)));
      }
    } else {
      for (let i = 0; i < rand.length; i++) {
        rand[i] = Math.floor(Math.random() * 256);
      }
    }

    let cellIdx = 0;
    for (let by = 0; by < h; by += safeCell) {
      const bh = Math.min(safeCell, h - by);
      for (let bx = 0; bx < w; bx += safeCell) {
        const bw = Math.min(safeCell, w - bx);
        const r = rand[cellIdx * 3];
        const g = rand[cellIdx * 3 + 1];
        const b = rand[cellIdx * 3 + 2];
        cellIdx += 1;

        for (let py = 0; py < bh; py++) {
          const rowStart = ((by + py) * w + bx) * 4;
          for (let px = 0; px < bw; px++) {
            const idx = rowStart + px * 4;
            data[idx] = r;
            data[idx + 1] = g;
            data[idx + 2] = b;
            data[idx + 3] = 255;
          }
        }
      }
    }
    ctx.putImageData(imgData, x, y);
  }

  function applyGaussianBlur(ctx, sourceCanvas, x, y, w, h, radius = 14) {
    const r = Math.max(2, Math.min(40, Math.round(radius)));
    const pad = r * 2;
    const sx = Math.max(0, x - pad);
    const sy = Math.max(0, y - pad);
    const sw = Math.min(sourceCanvas.width - sx, w + pad * 2);
    const sh = Math.min(sourceCanvas.height - sy, h + pad * 2);

    const scratch = document.createElement('canvas');
    scratch.width = sw;
    scratch.height = sh;
    const sctx = scratch.getContext('2d');
    if (typeof sctx.filter === 'string') {
      sctx.filter = `blur(${r}px)`;
      // Draw slightly padded region to eliminate transparent border artifacts
      sctx.drawImage(sourceCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
    } else {
      const down = document.createElement('canvas');
      down.width = Math.max(1, Math.round(sw / Math.max(4, r / 2)));
      down.height = Math.max(1, Math.round(sh / Math.max(4, r / 2)));
      const dctx = down.getContext('2d');
      dctx.drawImage(sourceCanvas, sx, sy, sw, sh, 0, 0, down.width, down.height);
      sctx.imageSmoothingEnabled = true;
      sctx.drawImage(down, 0, 0, down.width, down.height, 0, 0, sw, sh);
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.drawImage(scratch, x - sx, y - sy, w, h, x, y, w, h);
    ctx.restore();
  }

  function drawHighlight(ctx, layer) {
    const color = layer.color || '#38bdf8';
    const stroke = layer.strokeWidth || 3;
    ctx.save();
    ctx.fillStyle = `${color}22`;
    ctx.strokeStyle = color;
    ctx.lineWidth = stroke;
    ctx.beginPath();
    if (ctx.roundRect) {
      ctx.roundRect(layer.x, layer.y, layer.width, layer.height, 6);
    } else {
      ctx.rect(layer.x, layer.y, layer.width, layer.height);
    }
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function drawArrow(ctx, layer) {
    const color = layer.color || '#f43f5e';
    const stroke = layer.strokeWidth || 4;
    const { x1, y1, x2, y2 } = layer;
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const headLen = Math.max(14, stroke * 3.6);
    const shaftEndX = x2 - Math.cos(angle) * (headLen * 0.65);
    const shaftEndY = y2 - Math.sin(angle) * (headLen * 0.65);

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Subtle dark halo for readability on light screenshots
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.lineWidth = stroke + 3;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(shaftEndX, shaftEndY);
    ctx.stroke();

    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = stroke;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(shaftEndX, shaftEndY);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - headLen * Math.cos(angle - Math.PI / 6), y2 - headLen * Math.sin(angle - Math.PI / 6));
    ctx.lineTo(x2 - headLen * Math.cos(angle + Math.PI / 6), y2 - headLen * Math.sin(angle + Math.PI / 6));
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawStepBadge(ctx, layer) {
    const color = layer.color || '#6366f1';
    const radius = layer.radius || 18;
    const label = String(layer.step || 1);

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 3;

    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(layer.x, layer.y, radius, 0, Math.PI * 2);
    ctx.fill();

    ctx.shadowColor = 'transparent';
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = `700 ${Math.round(radius * 1.05)}px Inter, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, layer.x, layer.y + 1);
    ctx.restore();
  }

  function drawBrushPath(ctx, points, radius) {
    if (!points || points.length === 0) return;
    ctx.beginPath();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = radius * 2;
    if (points.length === 1) {
      ctx.arc(points[0].x, points[0].y, radius, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.moveTo(points[0].x, points[0].y);
      for (let i = 1; i < points.length; i++) {
        ctx.lineTo(points[i].x, points[i].y);
      }
      ctx.stroke();
    }
  }

  function applyMaskedRedaction(ctx, outCanvas, bounds, mode, layer, drawMaskFn) {
    if (bounds.width < 2 || bounds.height < 2) return;
    if (mode === 'solid') {
      ctx.save();
      ctx.fillStyle = layer.color || '#000000';
      ctx.strokeStyle = layer.color || '#000000';
      drawMaskFn(ctx, 0, 0);
      ctx.restore();
      return;
    }

    const patch = document.createElement('canvas');
    patch.width = bounds.width;
    patch.height = bounds.height;
    const pctx = patch.getContext('2d', { willReadFrequently: true });
    pctx.drawImage(outCanvas, bounds.x, bounds.y, bounds.width, bounds.height, 0, 0, bounds.width, bounds.height);

    if (mode === 'pixelate') {
      applyPixelate(pctx, 0, 0, bounds.width, bounds.height, layer.blockSize || 14);
    } else if (mode === 'noise') {
      applyCryptoNoise(pctx, 0, 0, bounds.width, bounds.height, layer.cellSize || 4);
    } else if (mode === 'blur') {
      applyGaussianBlur(pctx, patch, 0, 0, bounds.width, bounds.height, layer.blurRadius || 16);
    }

    pctx.save();
    pctx.globalCompositeOperation = 'destination-in';
    pctx.fillStyle = '#ffffff';
    pctx.strokeStyle = '#ffffff';
    drawMaskFn(pctx, bounds.x, bounds.y);
    pctx.restore();

    ctx.drawImage(patch, bounds.x, bounds.y);
  }

  function applyBrushRedaction(ctx, outCanvas, layer) {
    const pts = layer.points || [];
    if (pts.length === 0) return;
    const radius = Math.max(4, Math.min(80, layer.radius || 18));
    const bounds = clampRect(getBrushBounds(layer), outCanvas.width, outCanvas.height);
    applyMaskedRedaction(ctx, outCanvas, bounds, layer.mode || 'pixelate', layer, (targetCtx, ox, oy) => {
      const localPts = ox === 0 && oy === 0 ? pts : pts.map((p) => ({ x: p.x - ox, y: p.y - oy }));
      drawBrushPath(targetCtx, localPts, radius);
    });
  }

  function applyEllipseRedaction(ctx, outCanvas, layer) {
    const bounds = clampRect(layer, outCanvas.width, outCanvas.height);
    applyMaskedRedaction(ctx, outCanvas, bounds, layer.mode || 'pixelate', layer, (targetCtx, ox, oy) => {
      const rx = bounds.width / 2;
      const ry = bounds.height / 2;
      targetCtx.beginPath();
      targetCtx.ellipse(bounds.x - ox + rx, bounds.y - oy + ry, rx, ry, 0, 0, Math.PI * 2);
      targetCtx.fill();
    });
  }

  function serializeRedactionTemplate(layers, width, height) {
    if (!width || !height) return { version: 1, items: [] };
    const items = [];
    for (const l of layers || []) {
      if (l.type === 'brush') {
        items.push({
          ...l,
          points: (l.points || []).map((p) => ({ x: Number((p.x / width).toFixed(4)), y: Number((p.y / height).toFixed(4)) }))
        });
      } else if (l.type === 'arrow') {
        items.push({
          ...l,
          x1: Number((l.x1 / width).toFixed(4)),
          y1: Number((l.y1 / height).toFixed(4)),
          x2: Number((l.x2 / width).toFixed(4)),
          y2: Number((l.y2 / height).toFixed(4))
        });
      } else if (l.type === 'step' || l.type === 'text') {
        items.push({
          ...l,
          x: Number((l.x / width).toFixed(4)),
          y: Number((l.y / height).toFixed(4))
        });
      } else {
        items.push({
          ...l,
          x: Number((l.x / width).toFixed(4)),
          y: Number((l.y / height).toFixed(4)),
          width: Number((l.width / width).toFixed(4)),
          height: Number((l.height / height).toFixed(4))
        });
      }
    }
    return { version: 1, sourceWidth: width, sourceHeight: height, items };
  }

  function applyRedactionTemplate(template, width, height, startId = 1) {
    if (!template || !Array.isArray(template.items) || !width || !height) return [];
    let id = startId;
    return template.items.map((item) => {
      const next = { ...item, id: id++ };
      if (next.type === 'brush') {
        next.points = (next.points || []).map((p) => ({ x: Math.round(p.x * width), y: Math.round(p.y * height) }));
      } else if (next.type === 'arrow') {
        next.x1 = Math.round(next.x1 * width);
        next.y1 = Math.round(next.y1 * height);
        next.x2 = Math.round(next.x2 * width);
        next.y2 = Math.round(next.y2 * height);
      } else if (next.type === 'step' || next.type === 'text') {
        next.x = Math.round(next.x * width);
        next.y = Math.round(next.y * height);
      } else {
        next.x = Math.round(next.x * width);
        next.y = Math.round(next.y * height);
        next.width = Math.max(8, Math.round(next.width * width));
        next.height = Math.max(8, Math.round(next.height * height));
      }
      return next;
    });
  }

  function drawTextCallout(ctx, layer) {
    const text = String(layer.text || 'Note');
    const fontSize = Math.max(12, Math.min(40, layer.fontSize || 16));
    const bgColor = layer.color || '#6366f1';

    ctx.save();
    ctx.font = `700 ${fontSize}px Inter, system-ui, sans-serif`;
    const metrics = ctx.measureText(text);
    const padX = 12;
    const boxW = Math.max(48, Math.ceil(metrics.width) + padX * 2);
    const boxH = Math.round(fontSize * 1.75);
    const bx = Math.round(layer.x - boxW / 2);
    const by = Math.round(layer.y - boxH / 2);

    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 3;
    ctx.fillStyle = bgColor;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(bx, by, boxW, boxH, 8);
    else ctx.rect(bx, by, boxW, boxH);
    ctx.fill();

    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = bgColor === '#f8fafc' ? '#0f172a' : '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, layer.x, layer.y + 1);
    ctx.restore();
  }

  function drawSpotlight(ctx, canvasW, canvasH, layer) {
    const x = Math.max(0, Math.round(layer.x));
    const y = Math.max(0, Math.round(layer.y));
    const w = Math.max(4, Math.min(canvasW - x, Math.round(layer.width)));
    const h = Math.max(4, Math.min(canvasH - y, Math.round(layer.height)));
    const radius = Math.min(14, Math.floor(Math.min(w, h) / 4));

    ctx.save();
    ctx.fillStyle = 'rgba(7, 10, 16, 0.66)';
    ctx.beginPath();
    ctx.rect(0, 0, canvasW, canvasH);
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, radius);
    else ctx.rect(x, y, w, h);
    ctx.fill('evenodd');

    ctx.strokeStyle = layer.color || '#38bdf8';
    ctx.lineWidth = Math.max(2, layer.strokeWidth || 3);
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, radius);
    else ctx.rect(x, y, w, h);
    ctx.stroke();
    ctx.restore();
  }

  function renderPixelDiffCanvas(sourceCanvas, sanitizedCanvas) {
    const w = Math.min(sourceCanvas.width, sanitizedCanvas.width);
    const h = Math.min(sourceCanvas.height, sanitizedCanvas.height);
    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    const ctx = out.getContext('2d', { willReadFrequently: true });

    const sData = sourceCanvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
    const tData = sanitizedCanvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
    const diffImg = ctx.createImageData(w, h);
    const d = diffImg.data;

    let changedPixels = 0;
    for (let i = 0; i < d.length; i += 4) {
      const delta = Math.abs(sData[i] - tData[i]) + Math.abs(sData[i + 1] - tData[i + 1]) + Math.abs(sData[i + 2] - tData[i + 2]);
      if (delta > 8) {
        changedPixels += 1;
        d[i] = 16;
        d[i + 1] = 215;
        d[i + 2] = 160;
        d[i + 3] = 255;
      } else {
        d[i] = Math.round(sData[i] * 0.24);
        d[i + 1] = Math.round(sData[i + 1] * 0.24);
        d[i + 2] = Math.round(sData[i + 2] * 0.24);
        d[i + 3] = 255;
      }
    }
    ctx.putImageData(diffImg, 0, 0);
    return { canvas: out, changedPixels, totalPixels: w * h };
  }

  function applyWatermark(ctx, width, height, watermark) {
    if (!watermark || !watermark.enabled || !watermark.text || !watermark.text.trim()) return;
    const text = watermark.text.trim();
    const alpha = Math.max(0.05, Math.min(0.65, Number(watermark.opacity ?? 0.22)));
    const fontSize = Math.max(14, Math.min(48, Math.round(Math.min(width, height) * 0.036)));

    ctx.save();
    ctx.font = `600 ${fontSize}px "JetBrains Mono", Consolas, monospace`;
    ctx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
    ctx.strokeStyle = `rgba(0, 0, 0, ${alpha * 0.65})`;
    ctx.lineWidth = 2;

    if (watermark.mode === 'corner') {
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      const x = width - 20;
      const y = height - 16;
      ctx.strokeText(text, x, y);
      ctx.fillText(text, x, y);
    } else {
      ctx.translate(width / 2, height / 2);
      ctx.rotate(-Math.PI / 6);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const stepX = Math.max(240, ctx.measureText(text).width + 90);
      const stepY = fontSize * 4.2;
      const span = Math.hypot(width, height);
      for (let y = -span; y <= span; y += stepY) {
        for (let x = -span; x <= span; x += stepX) {
          ctx.strokeText(text, x, y);
          ctx.fillText(text, x, y);
        }
      }
    }
    ctx.restore();
  }

  function renderSanitizedImage(sourceCanvas, layers, watermark) {
    const w = sourceCanvas.width;
    const h = sourceCanvas.height;
    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    const ctx = out.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(sourceCanvas, 0, 0);

    // 1. Destructive redactions first
    for (const layer of layers) {
      if (layer.hidden || !REDACTION_TYPES.has(layer.type)) continue;
      if (layer.type === 'brush') {
        applyBrushRedaction(ctx, out, layer);
        continue;
      }
      if (layer.type === 'ellipse') {
        applyEllipseRedaction(ctx, out, layer);
        continue;
      }
      const rect = clampRect(layer, w, h);
      if (rect.width < 1 || rect.height < 1) continue;

      if (layer.type === 'solid') {
        ctx.fillStyle = layer.color || '#000000';
        ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
      } else if (layer.type === 'pixelate') {
        applyPixelate(ctx, rect.x, rect.y, rect.width, rect.height, layer.blockSize || 14);
      } else if (layer.type === 'noise') {
        applyCryptoNoise(ctx, rect.x, rect.y, rect.width, rect.height, layer.cellSize || 4);
      } else if (layer.type === 'blur') {
        applyGaussianBlur(ctx, out, rect.x, rect.y, rect.width, rect.height, layer.blurRadius || 14);
      }
    }

    // 2. Annotations & spotlights on top
    for (const layer of layers) {
      if (layer.hidden || REDACTION_TYPES.has(layer.type)) continue;
      if (layer.type === 'spotlight') drawSpotlight(ctx, w, h, layer);
      else if (layer.type === 'highlight') drawHighlight(ctx, layer);
      else if (layer.type === 'arrow') drawArrow(ctx, layer);
      else if (layer.type === 'step') drawStepBadge(ctx, layer);
      else if (layer.type === 'text') drawTextCallout(ctx, layer);
    }

    // 3. Optional watermark
    applyWatermark(ctx, w, h, watermark);
    return out;
  }

  function renderStudioFrame(imageCanvas, frame) {
    if (!frame || !frame.enabled) return imageCanvas;

    const pad = Math.max(0, Math.min(96, Number(frame.padding ?? 36)));
    const radius = Math.max(0, Math.min(32, Number(frame.radius ?? 14)));
    const headerH = frame.windowBar ? 34 : 0;
    const innerW = imageCanvas.width;
    const innerH = imageCanvas.height + headerH;
    const totalW = innerW + pad * 2;
    const totalH = innerH + pad * 2;

    const out = document.createElement('canvas');
    out.width = totalW;
    out.height = totalH;
    const ctx = out.getContext('2d');

    const theme = STUDIO_BACKDROPS[frame.backdrop] || STUDIO_BACKDROPS.obsidian;
    if (theme.stops) {
      const grad = ctx.createLinearGradient(0, 0, totalW, totalH);
      grad.addColorStop(0, theme.stops[0]);
      grad.addColorStop(0.5, theme.stops[1]);
      grad.addColorStop(1, theme.stops[2]);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, totalW, totalH);
    }

    // Window card container + shadow
    ctx.save();
    if (frame.shadow !== false) {
      ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
      ctx.shadowBlur = Math.max(20, pad * 0.8);
      ctx.shadowOffsetY = Math.max(8, pad * 0.3);
    }
    ctx.fillStyle = '#0f131a';
    ctx.beginPath();
    if (ctx.roundRect) {
      ctx.roundRect(pad, pad, innerW, innerH, radius);
    } else {
      ctx.rect(pad, pad, innerW, innerH);
    }
    ctx.fill();
    ctx.restore();

    // Clip contents to rounded frame
    ctx.save();
    ctx.beginPath();
    if (ctx.roundRect) {
      ctx.roundRect(pad, pad, innerW, innerH, radius);
    } else {
      ctx.rect(pad, pad, innerW, innerH);
    }
    ctx.clip();

    if (headerH > 0) {
      ctx.fillStyle = '#181c24';
      ctx.fillRect(pad, pad, innerW, headerH);
      const dots = ['#ef4444', '#f59e0b', '#10b981'];
      dots.forEach((c, idx) => {
        ctx.fillStyle = c;
        ctx.beginPath();
        ctx.arc(pad + 18 + idx * 18, pad + headerH / 2, 5.5, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.font = '500 11px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Sanitized with NullTrace', pad + innerW / 2, pad + headerH / 2);
    }

    ctx.drawImage(imageCanvas, pad, pad + headerH);
    ctx.restore();

    // Hairline border
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    if (ctx.roundRect) {
      ctx.roundRect(pad + 0.5, pad + 0.5, innerW - 1, innerH - 1, radius);
    } else {
      ctx.rect(pad + 0.5, pad + 0.5, innerW - 1, innerH - 1);
    }
    ctx.stroke();
    ctx.restore();

    return out;
  }

  function auditRedactionCoverage(origRgba, cleanRgba, width, height, layers) {
    const redactions = (layers || []).filter((l) => !l.hidden && REDACTION_TYPES.has(l.type));
    const report = [];
    for (const l of redactions) {
      const box = l.type === 'brush'
        ? getBrushBounds(l)
        : { x: Math.max(0, Math.round(l.x)), y: Math.max(0, Math.round(l.y)), width: Math.round(l.width || 0), height: Math.round(l.height || 0) };
      const x0 = Math.max(0, box.x);
      const y0 = Math.max(0, box.y);
      const x1 = Math.min(width, box.x + box.width);
      const y1 = Math.min(height, box.y + box.height);
      let sampled = 0;
      let altered = 0;
      for (let y = y0; y < y1; y += 2) {
        for (let x = x0; x < x1; x += 2) {
          const i = (y * width + x) * 4;
          const d =
            Math.abs(origRgba[i] - cleanRgba[i]) +
            Math.abs(origRgba[i + 1] - cleanRgba[i + 1]) +
            Math.abs(origRgba[i + 2] - cleanRgba[i + 2]);
          sampled += 1;
          if (d > 6) altered += 1;
        }
      }
      report.push({
        id: l.id,
        type: l.type,
        sampledPixels: sampled,
        alteredRatio: sampled ? Number((altered / sampled).toFixed(3)) : 0
      });
    }
    return report;
  }

  return {
    REDACTION_TYPES,
    STUDIO_BACKDROPS,
    normalizeRect,
    clampRect,
    getBrushBounds,
    getTextCalloutBox,
    hitTestLayer,
    getLayerHandles,
    hitTestHandle,
    applyHandleDrag,
    nudgeLayer,
    duplicateLayer,
    remapLayersForCrop,
    HistoryStack,
    serializeRedactionTemplate,
    applyRedactionTemplate,
    auditRedactionCoverage,
    renderSanitizedImage,
    renderPixelDiffCanvas,
    renderStudioFrame
  };
});
