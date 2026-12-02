'use strict';

importScripts('../core/stegAnalyzer.js', '../core/hexInspector.js');

self.onmessage = function (e) {
  const { id, type, payload } = e.data || {};
  try {
    const NT = self.NullTrace || {};
    if (type === 'entropy') {
      const res = NT.computeByteEntropy(payload.bytes);
      self.postMessage({ id, ok: true, result: res });
    } else if (type === 'search') {
      const res = NT.searchBinaryPattern(payload.bytes, payload.query, payload.maxMatches || 20);
      self.postMessage({ id, ok: true, result: res });
    } else {
      self.postMessage({ id, ok: false, error: `Unknown worker task: ${type}` });
    }
  } catch (err) {
    self.postMessage({ id, ok: false, error: err && err.message ? err.message : 'Worker error' });
  }
};
