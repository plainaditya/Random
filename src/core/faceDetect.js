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
   * Detects faces offline using the browser's native Shape Detection API (FaceDetector) when available.
   * Never downloads external ML weights or sends images over the network.
   */
  async function detectOfflineFaces(sourceCanvas) {
    if (typeof globalThis === 'undefined' || typeof globalThis.FaceDetector !== 'function') {
      return { supported: false, faces: [] };
    }
    try {
      const detector = new globalThis.FaceDetector({ fastMode: true, maxDetectedFaces: 12 });
      const rawFaces = await detector.detect(sourceCanvas);
      const faces = (rawFaces || [])
        .map((f) => f && f.boundingBox)
        .filter((b) => b && b.width >= 12 && b.height >= 12)
        .map((b) => ({
          x: Math.max(0, Math.round(b.x)),
          y: Math.max(0, Math.round(b.y)),
          width: Math.round(b.width),
          height: Math.round(b.height),
          kind: 'face',
          reason: 'Browser FaceDetector Region'
        }));
      return { supported: true, faces };
    } catch {
      return { supported: false, faces: [] };
    }
  }

  return {
    detectOfflineFaces
  };
});
