(function (root) {
  'use strict';

  const NT = root.NullTrace || (root.NullTrace = {});

  function createForensicWorkerClient() {
    let worker = null;
    let nextReqId = 1;
    const pending = new Map();

    function canUseWorker() {
      return (
        typeof Worker !== 'undefined' &&
        typeof location !== 'undefined' &&
        (location.protocol === 'http:' || location.protocol === 'https:')
      );
    }

    function ensureWorker() {
      if (worker) return worker;
      if (!canUseWorker()) return null;
      try {
        worker = new Worker('src/workers/forensicWorker.js');
        worker.onmessage = (e) => {
          const { id, ok, result, error } = e.data || {};
          const entry = pending.get(id);
          if (!entry) return;
          pending.delete(id);
          if (ok) entry.resolve(result);
          else entry.reject(new Error(error || 'Worker task failed'));
        };
        worker.onerror = () => {
          worker = null;
          for (const [, entry] of pending) {
            entry.reject(new Error('Worker interrupted'));
          }
          pending.clear();
        };
        return worker;
      } catch {
        worker = null;
        return null;
      }
    }

    function runTask(type, payload, fallbackFn) {
      const w = ensureWorker();
      if (!w) {
        return Promise.resolve().then(() => fallbackFn());
      }
      return new Promise((resolve, reject) => {
        const id = nextReqId++;
        pending.set(id, { resolve, reject });
        w.postMessage({ id, type, payload });
      }).catch(() => fallbackFn());
    }

    return {
      isWorkerSupported: canUseWorker,
      computeEntropyAsync: (bytes) =>
        runTask('entropy', { bytes }, () => NT.computeByteEntropy(bytes)),
      searchHexAsync: (bytes, query, maxMatches = 20) =>
        runTask('search', { bytes, query, maxMatches }, () => NT.searchBinaryPattern(bytes, query, maxMatches))
    };
  }

  NT.createForensicWorkerClient = createForensicWorkerClient;
})(typeof globalThis !== 'undefined' ? globalThis : this);
