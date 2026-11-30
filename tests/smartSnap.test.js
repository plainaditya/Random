const test = require('node:test');
const assert = require('node:assert/strict');

const { findSmartSnapRect } = require('../src/core/smartSnap');

function makeCanvasBuffer(width, height, bgRgb) {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = bgRgb[0];
    rgba[i + 1] = bgRgb[1];
    rgba[i + 2] = bgRgb[2];
    rgba[i + 3] = 255;
  }
  return rgba;
}

function paintRect(rgba, width, x, y, w, h, rgb) {
  for (let py = y; py < y + h; py++) {
    for (let px = x; px < x + w; px++) {
      const idx = (py * width + px) * 4;
      rgba[idx] = rgb[0];
      rgba[idx + 1] = rgb[1];
      rgba[idx + 2] = rgb[2];
      rgba[idx + 3] = 255;
    }
  }
}

test('snaps tightly onto dark-mode text glyphs while respecting vertical container borders', () => {
  const w = 400;
  const h = 140;
  const rgba = makeCanvasBuffer(w, h, [13, 17, 23]);

  // Paint vertical card border at x=290 spanning full height
  paintRect(rgba, w, 290, 10, 2, 120, [80, 90, 105]);

  // Paint simulated token glyphs from x=60 to x=210, y=54..68 (with small 4px glyph gaps)
  for (let gx = 60; gx < 210; gx += 12) {
    paintRect(rgba, w, gx, 54, 8, 14, [250, 210, 100]);
  }

  const box = findSmartSnapRect(rgba, w, h, 112, 60);
  assert.ok(box);
  assert.ok(box.x >= 50 && box.x <= 60);
  assert.ok(box.x + box.width >= 205 && box.x + box.width <= 220);
  assert.ok(box.x + box.width < 290, 'Must stop before card border');
  assert.ok(box.height >= 16 && box.height <= 30);
});

test('snaps onto light-mode dark ink tokens and returns null on empty margin', () => {
  const w = 320;
  const h = 120;
  const rgba = makeCanvasBuffer(w, h, [248, 250, 252]);

  for (let gx = 90; gx < 190; gx += 10) {
    paintRect(rgba, w, gx, 48, 6, 12, [15, 23, 42]);
  }

  const hit = findSmartSnapRect(rgba, w, h, 130, 54);
  assert.ok(hit);
  assert.ok(hit.x <= 90 && hit.x + hit.width >= 186);

  const miss = findSmartSnapRect(rgba, w, h, 20, 20);
  assert.equal(miss, null);
});
