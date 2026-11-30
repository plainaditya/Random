(function (root) {
  'use strict';

  document.addEventListener('DOMContentLoaded', () => {
    const app = root.NullTrace.createApp();
    app.init();
    root.__NULLTRACE_APP__ = app;
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
