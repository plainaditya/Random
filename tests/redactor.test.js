const test = require('node:test');
const assert = require('node:assert/strict');

const {
  normalizeRect,
  clampRect,
  getBrushBounds,
  hitTestLayer,
  hitTestHandle,
  applyHandleDrag,
  nudgeLayer,
  duplicateLayer,
  remapLayersForCrop,
  HistoryStack,
  serializeRedactionTemplate,
  applyRedactionTemplate
} = require('../src/core/redactor');

test('normalizes and clamps rectangles cleanly within image bounds', () => {
  const norm = normalizeRect(120, 90, 20, 30);
  assert.deepEqual(norm, { x: 20, y: 30, width: 100, height: 60 });

  const clamped = clampRect({ x: -15.4, y: 10.2, width: 250.6, height: 100 }, 200, 80);
  assert.deepEqual(clamped, { x: 0, y: 10, width: 200, height: 70 });
});

test('hit-tests top-most visible layers and handles across rect, arrow, and step types', () => {
  const layers = [
    { id: 1, type: 'pixelate', x: 10, y: 10, width: 100, height: 40 },
    { id: 2, type: 'solid', x: 30, y: 20, width: 100, height: 40, hidden: true },
    { id: 3, type: 'arrow', x1: 200, y1: 200, x2: 300, y2: 200, strokeWidth: 4 },
    { id: 4, type: 'step', x: 400, y: 120, step: 1, radius: 18 }
  ];

  // Hidden layer 2 skipped -> hits layer 1
  assert.equal(hitTestLayer(layers, 40, 30)?.id, 1);
  // Arrow line hit
  assert.equal(hitTestLayer(layers, 250, 203)?.id, 3);
  // Step badge hit
  assert.equal(hitTestLayer(layers, 410, 125)?.id, 4);

  // Resize handle drag on se corner of layer 1
  const se = hitTestHandle(layers[0], 110, 50);
  assert.equal(se?.id, 'se');
  const resized = applyHandleDrag(layers[0], 'se', 160, 95, 500, 500);
  assert.deepEqual({ x: resized.x, y: resized.y, width: resized.width, height: resized.height }, {
    x: 10,
    y: 10,
    width: 150,
    height: 85
  });
});

test('remaps and clips redaction layers accurately on crop', () => {
  const layers = [
    { id: 1, type: 'pixelate', x: 10, y: 10, width: 30, height: 20 }, // outside crop
    { id: 2, type: 'solid', x: 80, y: 90, width: 100, height: 60 },   // overlaps crop
    { id: 3, type: 'step', x: 150, y: 140, step: 1 }                  // inside crop
  ];

  const remapped = remapLayersForCrop(layers, { x: 100, y: 100, width: 200, height: 150 });
  assert.equal(remapped.length, 2);
  assert.deepEqual(
    { id: remapped[0].id, x: remapped[0].x, y: remapped[0].y, width: remapped[0].width, height: remapped[0].height },
    { id: 2, x: 0, y: 0, width: 80, height: 50 }
  );
  assert.deepEqual({ id: remapped[1].id, x: remapped[1].x, y: remapped[1].y }, { id: 3, x: 50, y: 40 });
});

test('HistoryStack manages undo/redo and preserves sourceCanvas object references', () => {
  const mockCanvasA = { width: 100, height: 100, tag: 'A' };
  const mockCanvasB = { width: 80, height: 80, tag: 'B' };

  const history = new HistoryStack({ sourceCanvas: mockCanvasA, layers: [] });
  assert.equal(history.canUndo(), false);

  history.push({ sourceCanvas: mockCanvasA, layers: [{ id: 1, type: 'solid' }] });
  history.push({ sourceCanvas: mockCanvasB, layers: [{ id: 1, type: 'solid' }] });
  assert.equal(history.canUndo(), true);

  const prev = history.undo();
  assert.equal(prev.sourceCanvas, mockCanvasA);
  assert.equal(prev.layers.length, 1);
  assert.equal(history.canRedo(), true);

  // Pushing after undo truncates forward branch
  history.push({ sourceCanvas: mockCanvasA, layers: [{ id: 1 }, { id: 2 }] });
  assert.equal(history.canRedo(), false);
  assert.equal(history.current().layers.length, 2);
});

test('supports brush bounds, hit-testing, nudging, duplicating, and text callout layers', () => {
  const brush = {
    id: 10,
    type: 'brush',
    mode: 'pixelate',
    radius: 15,
    points: [
      { x: 50, y: 50 },
      { x: 120, y: 80 }
    ]
  };
  const textLayer = { id: 11, type: 'text', x: 250, y: 120, text: 'REDACTED', fontSize: 16 };

  assert.deepEqual(getBrushBounds(brush), { x: 35, y: 35, width: 100, height: 60 });
  assert.equal(hitTestLayer([brush, textLayer], 85, 65)?.id, 10);
  assert.equal(hitTestLayer([brush, textLayer], 255, 122)?.id, 11);

  const nudged = nudgeLayer(brush, 10, -5, 400, 400);
  assert.deepEqual(nudged.points, [
    { x: 60, y: 45 },
    { x: 130, y: 75 }
  ]);

  const dup = duplicateLayer(textLayer, 99, 400, 400);
  assert.equal(dup.id, 99);
  assert.equal(dup.x, 268);
  assert.equal(dup.y, 138);

  const cropped = remapLayersForCrop([brush, textLayer], { x: 40, y: 40, width: 250, height: 150 });
  assert.equal(cropped.length, 2);
  assert.equal(cropped[0].points[0].x, 10);
  assert.equal(cropped[1].x, 210);
});

test('supports ellipse avatar mask hit-testing, resize, and normalized redaction templates', () => {
  const ellipse = {
    id: 21,
    type: 'ellipse',
    mode: 'noise',
    x: 100,
    y: 50,
    width: 100,
    height: 100,
    blockSize: 12,
    blurRadius: 14,
    color: '#000000'
  };
  const layers = [
    ellipse,
    { id: 22, type: 'solid', x: 50, y: 200, width: 200, height: 40, color: '#1e293b' },
    {
      id: 23,
      type: 'brush',
      mode: 'blur',
      radius: 10,
      points: [
        { x: 500, y: 250 },
        { x: 600, y: 300 }
      ]
    }
  ];

  assert.equal(hitTestLayer(layers, 150, 100)?.id, 21);
  // Corner outside ellipse circumference should miss even though inside bounding box
  assert.equal(hitTestLayer([ellipse], 103, 53), null);

  const tpl = serializeRedactionTemplate(layers, 1000, 500);
  assert.equal(tpl.version, 1);
  assert.equal(tpl.items.length, 3);
  assert.equal(tpl.items[0].x, 0.1);
  assert.equal(tpl.items[0].width, 0.1);

  const scaled = applyRedactionTemplate(tpl, 2000, 1000, 100);
  assert.equal(scaled.length, 3);
  assert.equal(scaled[0].id, 100);
  assert.equal(scaled[0].type, 'ellipse');
  assert.equal(scaled[0].x, 200);
  assert.equal(scaled[0].y, 100);
  assert.equal(scaled[0].width, 200);
  assert.equal(scaled[0].height, 200);
  assert.equal(scaled[2].points[0].x, 1000);
  assert.equal(scaled[2].points[0].y, 500);
});

test('HistoryStack enforces default 30-entry undo cap and clear() shreds entries', () => {
  const h = new HistoryStack({ sourceCanvas: { id: 0 }, layers: [] });
  assert.equal(h.limit, 30);
  for (let i = 1; i <= 40; i++) {
    h.push({ sourceCanvas: { id: i }, layers: [{ id: i }] });
  }
  assert.equal(h.entries.length, 30);
  assert.equal(h.current().sourceCanvas.id, 40);

  h.clear();
  assert.equal(h.entries.length, 0);
  assert.equal(h.index, -1);
  assert.equal(h.canUndo(), false);
});
