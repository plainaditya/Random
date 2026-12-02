(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.NullTrace = root.NullTrace || {};
    Object.assign(root.NullTrace, factory());
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const STORAGE_KEY = 'nulltrace_ui_prefs_v1';

  const DEFAULT_PREFS = {
    theme: 'dark', // 'dark' | 'light' | 'auto'
    exportMime: 'image/png',
    exportQuality: 0.92,
    snapMode: 'pixelate',
    tourDismissed: false
  };

  function getStorage() {
    try {
      return typeof globalThis !== 'undefined' && globalThis.localStorage ? globalThis.localStorage : null;
    } catch {
      return null;
    }
  }

  function loadPrefs() {
    const store = getStorage();
    if (!store) return { ...DEFAULT_PREFS };
    try {
      const raw = store.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULT_PREFS };
      const parsed = JSON.parse(raw);
      return {
        theme: ['dark', 'light', 'auto'].includes(parsed.theme) ? parsed.theme : DEFAULT_PREFS.theme,
        exportMime: ['image/png', 'image/jpeg', 'image/webp'].includes(parsed.exportMime)
          ? parsed.exportMime
          : DEFAULT_PREFS.exportMime,
        exportQuality:
          Number.isFinite(Number(parsed.exportQuality)) && Number(parsed.exportQuality) >= 0.4 && Number(parsed.exportQuality) <= 1
            ? Number(parsed.exportQuality)
            : DEFAULT_PREFS.exportQuality,
        snapMode: ['pixelate', 'solid', 'noise'].includes(parsed.snapMode) ? parsed.snapMode : DEFAULT_PREFS.snapMode,
        tourDismissed: Boolean(parsed.tourDismissed)
      };
    } catch {
      return { ...DEFAULT_PREFS };
    }
  }

  function savePrefs(partial) {
    const next = { ...loadPrefs(), ...partial };
    const store = getStorage();
    if (store) {
      try {
        store.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors in private browsing
      }
    }
    return next;
  }

  function resolveTheme(themePref) {
    if (themePref === 'light' || themePref === 'dark') return themePref;
    try {
      if (typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) {
        return 'light';
      }
    } catch {
      // Fallback safely
    }
    return 'dark';
  }

  return {
    DEFAULT_PREFS,
    loadPrefs,
    savePrefs,
    resolveTheme
  };
});
