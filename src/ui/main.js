(function (root) {
  'use strict';

  document.addEventListener('DOMContentLoaded', () => {
    const app = root.NullTrace.createApp();
    app.init();
    root.__NULLTRACE_APP__ = app;

    if (
      typeof location !== 'undefined' &&
      (location.protocol === 'https:' || location.protocol === 'http:') &&
      typeof navigator !== 'undefined' &&
      'serviceWorker' in navigator
    ) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
