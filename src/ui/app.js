(function (root) {
  'use strict';

  const NT = root.NullTrace;
  const {
    ICONS,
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
    renderSanitizedImage,
    renderPixelDiffCanvas,
    renderStudioFrame,
    findSmartSnapRect,
    detectQrFinderCandidates,
    detectBarcodeCandidates,
    scanTextRowCandidates,
    detectOfflineFaces,
    loadPrefs,
    savePrefs,
    resolveTheme,
    createForensicWorkerClient,
    inspectImageMetadata,
    scrubImageMetadata,
    detectHeifFamilyFormat,
    inspectHeicMetadata,
    scrubHeicMetadata,
    inspectMediaMetadata,
    scrubMediaMetadata,
    detectMediaFormat,
    inspectPdfMetadata,
    scrubPdfMetadata,
    isPdfBytes,
    inspectSvgMetadata,
    scrubSvgMetadata,
    isSvgBytes,
    isZipBytes,
    inspectZipOrOffice,
    scrubZipOrOffice,
    createDemoDocxSample,
    scanSecretsAndPii,
    sanitizeSecretsAndPii,
    inspectCsvDataset,
    sanitizeCsvDataset,
    sanitizeJsonText,
    computeByteEntropy,
    extractLsbPlaneRgba,
    analyzeLsbSteganalysis,
    computeImageQualityMetrics,
    extractBitPlaneRgba,
    computeErrorLevelRgba,
    computeRgbHistogram,
    applyLsbWashRgba,
    computeForensicThreatScore,
    parseWavPcm,
    computeWaveformPeaks,
    redactWavTimeRanges,
    encryptToEnvelope,
    decryptFromEnvelope,
    buildSelfDecryptingHtmlEnvelope,
    formatHexDump,
    searchBinaryPattern,
    summarizeBinaryDiff,
    WORLD_CONTINENTS,
    findNearestCities,
    generateMarkdownReport,
    generateForensicHtmlReport,
    sha256Hex,
    createZipArchive,
    buildSampleExifPayload,
    createDemoScreenshotSample,
    createDemoGpsPhotoSample,
    createDemoSvgSample,
    createDemoPdfSample,
    createDemoMp4Sample,
    createDemoWavSample,
    createDemoHeicSample,
    createDemoSecretsTextSample,
    createDemoCsvSample,
    createCommandPalette,
    createVaultView,
    createDlpView,
    createCryptoModal,
    createExportController,
    createBatchView
  } = NT;

  const COLOR_SWATCHES = ['#000000', '#1e293b', '#f8fafc', '#38bdf8', '#f43f5e', '#f59e0b', '#10b981', '#6366f1'];

  const TOOL_INFO = {
    select: {
      name: 'Select',
      hint: 'Click any layer to select, drag to move, arrows to nudge, Ctrl+D to duplicate',
      note: 'Select any layer to adjust, move, duplicate (Ctrl+D), or nudge with arrow keys.',
      safe: true
    },
    snap: {
      name: 'Magic Line Snap',
      hint: 'Hover over any text line or API token and click once to auto-redact it cleanly',
      note: 'Smart Contrast-Band Detector: Locks onto text lines & tokens locally in 1 click without OCR.',
      safe: true
    },
    pixelate: {
      name: 'Block Pixelate',
      hint: 'Drag across secrets to destroy pixels via true block averaging',
      note: 'Irreversible: Block averaging discards original sub-pixel variance permanently.',
      safe: true
    },
    solid: {
      name: 'Solid Blackout',
      hint: 'Drag across text or keys to overwrite with opaque color',
      note: 'Irreversible: Original pixel values are completely replaced.',
      safe: true
    },
    noise: {
      name: 'Crypto Noise',
      hint: 'Drag across secrets to overwrite with CSPRNG random RGB noise',
      note: 'Irreversible: Filled with Web Crypto random bytes — zero correlation with original pixels.',
      safe: true
    },
    brush: {
      name: 'Freehand Brush',
      hint: 'Paint freely over faces, QR codes, signatures, or irregular secrets',
      note: 'Smooth freehand mask supporting Pixelate, Solid Blackout, Crypto Noise, or Blur.',
      safe: true
    },
    ellipse: {
      name: 'Ellipse Avatar Mask',
      hint: 'Drag an oval/circle mask to redact faces, avatars, or round badges',
      note: 'Elliptical mask supporting Pixelate, Solid Blackout, Crypto Noise, or Blur.',
      safe: true
    },
    blur: {
      name: 'Gaussian Blur',
      hint: 'Drag to blur sensitive areas (prefer Pixelate/Blackout for text)',
      note: 'Caution: Light blur on text or digits can sometimes be partially guessed. Use Pixelate, Solid, or Noise for passwords & API keys.',
      safe: false
    },
    highlight: {
      name: 'Highlight Box',
      hint: 'Drag to frame important UI areas in screenshots',
      note: 'Non-destructive callout frame rendered cleanly above redactions.',
      safe: true
    },
    spotlight: {
      name: 'Spotlight Focus',
      hint: 'Drag to highlight one focus region while dimming the rest of the screenshot',
      note: 'Darkroom spotlight mask dims outside pixels cleanly so reviewers focus on the target area.',
      safe: true
    },
    eyedropper: {
      name: 'Color Eyedropper',
      hint: 'Click any pixel on the image to copy its exact #RRGGBB hex color into active palette',
      note: 'Samples canvas pixels locally into Solid Blackout and Annotation swatches.',
      safe: true
    },
    arrow: {
      name: 'Callout Arrow',
      hint: 'Drag from origin to target to draw a directional arrow',
      note: 'Directional vector arrow with contrast halo for light or dark backgrounds.',
      safe: true
    },
    text: {
      name: 'Text Callout',
      hint: 'Click anywhere to stamp a clean callout label pill',
      note: 'Stamp customizable pill labels (e.g. "API KEY REDACTED") over screenshots.',
      safe: true
    },
    step: {
      name: 'Step Badge',
      hint: 'Click anywhere on the image to place numbered step badges',
      note: 'Click to drop sequential step markers (1, 2, 3...) for bug reports or guides.',
      safe: true
    },
    crop: {
      name: 'Crop',
      hint: 'Drag a crop region, then click Apply Crop',
      note: 'Trims image edges and automatically remaps existing redactions & annotations.',
      safe: true
    }
  };

  function $(id) {
    return document.getElementById(id);
  }

  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function makeSvgEl(iconName) {
    const span = document.createElement('span');
    span.style.display = 'inline-flex';
    span.innerHTML = ICONS[iconName] || '';
    return span;
  }

  function createApp() {
    const initialPrefs = loadPrefs ? loadPrefs() : { theme: 'dark', exportMime: 'image/png', exportQuality: 0.92, snapMode: 'pixelate', tourDismissed: false };
    const forensicWorkerClient = createForensicWorkerClient ? createForensicWorkerClient() : null;

    const state = {
      mode: 'editor',
      activeTab: 'forensics',
      activeTool: 'pixelate',
      zoom: 1,
      autoFit: true,
      compareMode: false,
      compareStyle: 'curtain',
      compareRatio: 0.5,

      // Loaded single image state & multi-tab documents
      documents: [],
      activeDocId: null,
      docNextId: 1,
      fileName: '',
      rawBytes: null,
      rawFormat: 'unknown',
      sourceSha256: '',
      fileEntropy: 0,
      metadataReport: null,
      stegReport: null,
      lsbPlaneMode: 'off',
      bitPlaneIndex: 0,
      showGrid: false,
      scanCandidates: [],
      losslessScrubResult: null,
      history: null,
      selectedLayerId: null,
      cropDraft: null,
      snapPreview: null,
      cachedSourceRef: null,
      cachedSourceImageData: null,
      nextId: 1,

      // Tool settings
      toolSettings: {
        snapMode: initialPrefs.snapMode || 'pixelate',
        brushMode: 'pixelate',
        brushRadius: 18,
        textLabel: 'API KEY REDACTED',
        textSize: 16,
        blockSize: 14,
        blurRadius: 16,
        strokeWidth: 4,
        solidColor: '#000000',
        calloutColor: '#38bdf8'
      },

      // Studio frame settings
      frame: {
        enabled: false,
        backdrop: 'obsidian',
        padding: 36,
        radius: 14,
        windowBar: true,
        shadow: true
      },

      // Export settings
      exportSettings: {
        mime: initialPrefs.exportMime || 'image/png',
        quality: Number.isFinite(initialPrefs.exportQuality) ? initialPrefs.exportQuality : 0.92,
        maxBytes: 0,
        maxDim: 0,
        lsbWash: false,
        watermark: {
          enabled: false,
          text: 'CONFIDENTIAL — DO NOT DISTRIBUTE',
          mode: 'tiled',
          opacity: 0.22
        }
      },

      // Active pointer interaction
      drag: null,

      // Cached rendered canvases for viewport & loupe
      lastSanitizedCanvas: null,
      lastFinalCanvas: null,

      // Batch queue
      batchPreserveIcc: true,
      batchAnonymize: false,
      batchIncludeAudit: true,
      batchWatermarkEnabled: false,
      batchWatermarkText: 'CONFIDENTIAL — DO NOT DISTRIBUTE',
      batchItems: [],
      batchNextId: 1
    };

    const displayCanvas = $('display-canvas');
    const displayCtx = displayCanvas.getContext('2d');
    const compareOriginalCanvas = $('compare-original-canvas');
    const compareOriginalCtx = compareOriginalCanvas.getContext('2d');
    const loupeCanvas = $('loupe-canvas');
    const loupeCtx = loupeCanvas.getContext('2d');
    let vaultView = null;
    let dlpView = null;
    let cryptoModal = null;
    let exportController = null;
    let batchView = null;
    let commandPalette = null;
    let currentThemePref = initialPrefs.theme || 'dark';

    function applyTheme(themePref) {
      currentThemePref = themePref || 'dark';
      const resolved = resolveTheme ? resolveTheme(currentThemePref) : currentThemePref === 'light' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', resolved);
      const metaTheme = document.querySelector('meta[name="theme-color"]');
      if (metaTheme) {
        metaTheme.setAttribute('content', resolved === 'light' ? '#f1f5f9' : '#0b0e14');
      }
      const btn = $('btn-theme-toggle');
      if (btn) {
        btn.title = `Theme: ${currentThemePref} (${resolved}) — Click to cycle`;
        const iconSpan = btn.querySelector('[data-icon]') || btn.firstElementChild;
        if (iconSpan) {
          iconSpan.innerHTML = ICONS[resolved === 'light' ? 'moon' : 'sun'] || ICONS.sun;
        }
      }
    }

    function showToast(message, type = 'info') {
      const container = $('toast-container');
      const toast = document.createElement('div');
      toast.className = `toast ${type}`;
      toast.textContent = message;
      container.appendChild(toast);

      const liveEl = $(type === 'error' || type === 'warn' ? 'sr-live-assertive' : 'sr-live-polite');
      if (liveEl) {
        liveEl.textContent = '';
        requestAnimationFrame(() => {
          liveEl.textContent = message;
        });
      }

      setTimeout(() => {
        toast.remove();
      }, 3600);
    }

    function hydrateStaticIcons() {
      document.querySelectorAll('[data-icon]').forEach((node) => {
        const key = node.getAttribute('data-icon');
        if (ICONS[key]) {
          node.innerHTML = ICONS[key];
        }
      });
    }

    function currentSnapshot() {
      return state.history ? state.history.current() : { layers: [], sourceCanvas: null };
    }

    function getFrameOffsets() {
      if (!state.frame.enabled) return { x: 0, y: 0 };
      const pad = Number(state.frame.padding || 0);
      const header = state.frame.windowBar ? 34 : 0;
      return { x: pad, y: pad + header };
    }

    function clientToImageCoords(clientX, clientY) {
      const snap = currentSnapshot();
      if (!snap.sourceCanvas || !state.lastFinalCanvas) return { x: 0, y: 0 };
      const rect = displayCanvas.getBoundingClientRect();
      const scaleX = state.lastFinalCanvas.width / rect.width;
      const scaleY = state.lastFinalCanvas.height / rect.height;
      const canvasX = (clientX - rect.left) * scaleX;
      const canvasY = (clientY - rect.top) * scaleY;
      const off = getFrameOffsets();
      return {
        x: Math.max(0, Math.min(snap.sourceCanvas.width, canvasX - off.x)),
        y: Math.max(0, Math.min(snap.sourceCanvas.height, canvasY - off.y))
      };
    }

    function updateHeaderAndStatus() {
      const snap = currentSnapshot();
      const hasImg = Boolean(snap.sourceCanvas);

      $('file-chip').classList.toggle('hidden', !hasImg);
      $('btn-replace-image').classList.toggle('hidden', !hasImg);
      $('btn-header-export').disabled = !hasImg;
      $('btn-export-download').disabled = !hasImg;
      $('btn-export-copy').disabled = !hasImg;
      $('btn-export-base64').disabled = !hasImg;
      $('btn-export-verify').disabled = !hasImg;
      $('btn-export-cert').disabled = !hasImg;
      $('btn-export-html').disabled = !hasImg;
      $('btn-export-md').disabled = !hasImg;
      if ($('btn-export-encrypt')) $('btn-export-encrypt').disabled = !hasImg;
      $('btn-compare').disabled = !hasImg;
      $('btn-undo').disabled = !(state.history && state.history.canUndo());
      $('btn-redo').disabled = !(state.history && state.history.canRedo());

      if (hasImg) {
        $('file-chip-name').textContent = state.fileName || 'clipboard-image.png';
        $('file-chip-dims').textContent = `${snap.sourceCanvas.width}×${snap.sourceCanvas.height}`;
      }

      const pill = $('header-status-pill');
      if (!hasImg || !state.metadataReport) {
        pill.classList.add('hidden');
      } else {
        pill.classList.remove('hidden', 'clean', 'medium', 'high');
        const rep = state.metadataReport;
        const count = rep.tags.length;
        if (count === 0) {
          pill.classList.add('clean');
          pill.innerHTML = `${ICONS.check}<span>0 Metadata Tags</span>`;
        } else {
          pill.classList.add(rep.riskLevel === 'high' ? 'high' : 'medium');
          pill.innerHTML = `${ICONS.alert}<span>${count} Metadata Tag${count === 1 ? '' : 's'}</span>`;
        }
      }

      $('status-zoom-pct').textContent = `${Math.round(state.zoom * 100)}%`;
      const toolMeta = TOOL_INFO[state.activeTool] || TOOL_INFO.select;
      $('status-tool-hint').textContent = `${toolMeta.name}: ${toolMeta.hint}`;
    }

    function fitToViewport() {
      const snap = currentSnapshot();
      if (!snap.sourceCanvas) return;
      const stage = $('viewport-stage');
      const pad = stage.clientWidth < 560 ? 28 : 56;
      const availW = Math.max(180, stage.clientWidth - pad);
      const availH = Math.max(180, stage.clientHeight - pad);
      const offsets = getFrameOffsets();
      const totalW = snap.sourceCanvas.width + offsets.x * 2;
      const totalH = snap.sourceCanvas.height + (state.frame.enabled ? state.frame.padding * 2 + (state.frame.windowBar ? 34 : 0) : 0);
      const fit = Math.min(1, availW / totalW, availH / totalH);
      state.autoFit = true;
      state.zoom = Math.max(0.12, Math.min(2, Number(fit.toFixed(2))));
      applyZoomDimensions();
    }

    function applyZoomDimensions() {
      if (!state.lastFinalCanvas) return;
      const w = Math.round(state.lastFinalCanvas.width * state.zoom);
      const h = Math.round(state.lastFinalCanvas.height * state.zoom);
      displayCanvas.style.width = `${w}px`;
      displayCanvas.style.height = `${h}px`;
      compareOriginalCanvas.style.width = `${w}px`;
      compareOriginalCanvas.style.height = `${h}px`;
      $('status-zoom-pct').textContent = `${Math.round(state.zoom * 100)}%`;
    }

    function drawOverlayGuides(ctx, snap, frameOff) {
      const selected = snap.layers.find((l) => l.id === state.selectedLayerId);
      if (selected && !selected.hidden) {
        ctx.save();
        ctx.translate(frameOff.x, frameOff.y);
        if (selected.type === 'arrow') {
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
          ctx.setLineDash([5, 4]);
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(selected.x1, selected.y1);
          ctx.lineTo(selected.x2, selected.y2);
          ctx.stroke();
        } else if (selected.type === 'step') {
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(selected.x, selected.y, (selected.radius || 18) + 5, 0, Math.PI * 2);
          ctx.stroke();
        } else if (selected.type === 'brush') {
          const b = getBrushBounds(selected);
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([5, 4]);
          ctx.strokeRect(b.x, b.y, b.width, b.height);
        } else if (selected.type === 'text') {
          const b = getTextCalloutBox(selected);
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([5, 4]);
          ctx.strokeRect(b.x - 3, b.y - 3, b.width + 6, b.height + 6);
        } else {
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([5, 4]);
          ctx.strokeRect(selected.x - 0.5, selected.y - 0.5, selected.width + 1, selected.height + 1);
        }

        ctx.setLineDash([]);
        for (const h of getLayerHandles(selected)) {
          ctx.fillStyle = '#0f172a';
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(h.x, h.y, 4.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
      }

      // Smart Snap hover reticle
      if (state.activeTool === 'snap' && state.snapPreview && !state.drag) {
        const sp = state.snapPreview;
        ctx.save();
        ctx.translate(frameOff.x, frameOff.y);
        ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 3]);
        ctx.fillRect(sp.x, sp.y, sp.width, sp.height);
        ctx.strokeRect(sp.x, sp.y, sp.width, sp.height);

        const label = `Click to Redact (${sp.width}×${sp.height})`;
        ctx.font = '600 11px Inter, system-ui, sans-serif';
        const tw = ctx.measureText(label).width + 12;
        const ly = sp.y > 24 ? sp.y - 22 : sp.y + sp.height + 4;
        ctx.setLineDash([]);
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(sp.x, ly, tw, 18);
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1;
        ctx.strokeRect(sp.x, ly, tw, 18);
        ctx.fillStyle = '#38bdf8';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, sp.x + 6, ly + 9);
        ctx.restore();
      }

      // Live draw preview
      if (state.drag && state.drag.mode === 'create' && state.drag.preview) {
        ctx.save();
        ctx.translate(frameOff.x, frameOff.y);
        const p = state.drag.preview;
        if (state.activeTool === 'arrow') {
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = state.toolSettings.strokeWidth;
          ctx.setLineDash([6, 4]);
          ctx.beginPath();
          ctx.moveTo(p.x1, p.y1);
          ctx.lineTo(p.x2, p.y2);
          ctx.stroke();
        } else if (state.activeTool === 'brush' && Array.isArray(p.points)) {
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.65)';
          ctx.lineWidth = (state.toolSettings.brushRadius || 18) * 2;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.beginPath();
          p.points.forEach((pt, idx) => {
            if (idx === 0) ctx.moveTo(pt.x, pt.y);
            else ctx.lineTo(pt.x, pt.y);
          });
          ctx.stroke();
        } else if (state.activeTool === 'ellipse') {
          ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([5, 4]);
          ctx.beginPath();
          ctx.ellipse(p.x + p.width / 2, p.y + p.height / 2, p.width / 2, p.height / 2, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        } else if (state.activeTool !== 'crop') {
          ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([5, 4]);
          ctx.fillRect(p.x, p.y, p.width, p.height);
          ctx.strokeRect(p.x, p.y, p.width, p.height);
        }
        ctx.restore();
      }

      if (state.showGrid) {
        ctx.save();
        ctx.translate(frameOff.x, frameOff.y);
        const w = snap.sourceCanvas.width;
        const h = snap.sourceCanvas.height;
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        for (let i = 1; i <= 2; i++) {
          const gx = (w * i) / 3;
          const gy = (h * i) / 3;
          ctx.beginPath();
          ctx.moveTo(gx, 0);
          ctx.lineTo(gx, h);
          ctx.moveTo(0, gy);
          ctx.lineTo(w, gy);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Auto-Scan detection candidates overlay
      if (state.scanCandidates && state.scanCandidates.length > 0 && !state.drag) {
        ctx.save();
        ctx.translate(frameOff.x, frameOff.y);
        state.scanCandidates.forEach((cand, idx) => {
          ctx.fillStyle = cand.kind === 'qr' ? 'rgba(239, 68, 68, 0.14)' : 'rgba(245, 158, 11, 0.14)';
          ctx.strokeStyle = cand.kind === 'qr' ? '#ef4444' : '#f59e0b';
          ctx.lineWidth = 2;
          ctx.setLineDash([4, 3]);
          ctx.fillRect(cand.x, cand.y, cand.width, cand.height);
          ctx.strokeRect(cand.x, cand.y, cand.width, cand.height);
          ctx.setLineDash([]);
          ctx.fillStyle = cand.kind === 'qr' ? '#ef4444' : '#f59e0b';
          ctx.fillRect(cand.x, Math.max(0, cand.y - 16), 24, 16);
          ctx.fillStyle = '#090b10';
          ctx.font = '700 10px Inter, system-ui, sans-serif';
          ctx.fillText(`#${idx + 1}`, cand.x + 4, Math.max(11, cand.y - 5));
        });
        ctx.restore();
      }

      // Crop overlay
      if (state.activeTool === 'crop') {
        const crop = state.cropDraft || {
          x: 0,
          y: 0,
          width: snap.sourceCanvas.width,
          height: snap.sourceCanvas.height
        };
        ctx.save();
        ctx.translate(frameOff.x, frameOff.y);
        const w = snap.sourceCanvas.width;
        const h = snap.sourceCanvas.height;

        ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
        ctx.fillRect(0, 0, w, crop.y);
        ctx.fillRect(0, crop.y + crop.height, w, h - (crop.y + crop.height));
        ctx.fillRect(0, crop.y, crop.x, crop.height);
        ctx.fillRect(crop.x + crop.width, crop.y, w - (crop.x + crop.width), crop.height);

        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2;
        ctx.strokeRect(crop.x, crop.y, crop.width, crop.height);

        // Rule of thirds lines
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
        ctx.lineWidth = 1;
        for (let i = 1; i <= 2; i++) {
          const gx = crop.x + (crop.width * i) / 3;
          const gy = crop.y + (crop.height * i) / 3;
          ctx.beginPath();
          ctx.moveTo(gx, crop.y);
          ctx.lineTo(gx, crop.y + crop.height);
          ctx.moveTo(crop.x, gy);
          ctx.lineTo(crop.x + crop.width, gy);
          ctx.stroke();
        }
        ctx.restore();

        $('crop-dims-label').textContent = `${Math.round(crop.width)} × ${Math.round(crop.height)} px`;
      }
    }

    function renderDisplay() {
      const snap = currentSnapshot();
      const hasImg = Boolean(snap.sourceCanvas);

      $('empty-vault').classList.toggle('hidden', hasImg);
      $('canvas-frame-wrap').classList.toggle('hidden', !hasImg);
      $('crop-bar').classList.toggle('hidden', !hasImg || state.activeTool !== 'crop');
      $('compare-mode-bar').classList.toggle('hidden', !hasImg || !state.compareMode);

      if (!hasImg) {
        updateHeaderAndStatus();
        return;
      }

      const sanitized = renderSanitizedImage(
        snap.sourceCanvas,
        snap.layers,
        state.exportSettings.watermark
      );

      let viewCanvas = sanitized;
      const activePlane = state.compareMode && state.compareStyle === 'steg'
        ? (state.lsbPlaneMode === 'off' ? 'all' : state.lsbPlaneMode)
        : state.lsbPlaneMode;

      if (activePlane && activePlane !== 'off') {
        const lsbCanvas = document.createElement('canvas');
        lsbCanvas.width = snap.sourceCanvas.width;
        lsbCanvas.height = snap.sourceCanvas.height;
        const lctx = lsbCanvas.getContext('2d');
        const imgData = getSourceImageData(snap.sourceCanvas);
        const lsbRgba = extractBitPlaneRgba(imgData.data, state.bitPlaneIndex || 0, activePlane);
        lctx.putImageData(new ImageData(lsbRgba, snap.sourceCanvas.width, snap.sourceCanvas.height), 0, 0);
        viewCanvas = lsbCanvas;
        $('compare-diff-stat').textContent = `Bit ${state.bitPlaneIndex || 0} Plane (${activePlane.toUpperCase()})`;
        $('compare-diff-stat').classList.remove('hidden');
      } else if (state.compareMode && state.compareStyle === 'ela') {
        const elaCanvas = document.createElement('canvas');
        elaCanvas.width = snap.sourceCanvas.width;
        elaCanvas.height = snap.sourceCanvas.height;
        const ectx = elaCanvas.getContext('2d');
        const imgData = getSourceImageData(snap.sourceCanvas);
        const elaRgba = computeErrorLevelRgba(imgData.data, snap.sourceCanvas.width, snap.sourceCanvas.height, 9);
        ectx.putImageData(new ImageData(elaRgba, snap.sourceCanvas.width, snap.sourceCanvas.height), 0, 0);
        viewCanvas = elaCanvas;
        $('compare-diff-stat').textContent = 'High-Pass ELA Map (9× gain)';
        $('compare-diff-stat').classList.remove('hidden');
      } else if (state.compareMode && state.compareStyle === 'diff') {
        const diff = renderPixelDiffCanvas(snap.sourceCanvas, sanitized);
        viewCanvas = diff.canvas;
        const pct = ((diff.changedPixels / Math.max(1, diff.totalPixels)) * 100).toFixed(1);
        $('compare-diff-stat').textContent = `${pct}% pixels altered`;
        $('compare-diff-stat').classList.remove('hidden');
      } else {
        $('compare-diff-stat').classList.add('hidden');
      }

      const finalCanvas = renderStudioFrame(viewCanvas, state.frame);

      state.lastSanitizedCanvas = sanitized;
      state.lastFinalCanvas = finalCanvas;

      displayCanvas.width = finalCanvas.width;
      displayCanvas.height = finalCanvas.height;
      displayCtx.clearRect(0, 0, finalCanvas.width, finalCanvas.height);
      displayCtx.drawImage(finalCanvas, 0, 0);

      if (!state.compareMode) {
        drawOverlayGuides(displayCtx, snap, getFrameOffsets());
      }

      // Compare curtain render
      const showCurtain = state.compareMode && state.compareStyle === 'curtain';
      const compareLayer = $('compare-layer');
      compareLayer.classList.toggle('hidden', !showCurtain);
      $('btn-compare').classList.toggle('active', state.compareMode);
      $('btn-compare-curtain').classList.toggle('active', state.compareStyle === 'curtain');
      $('btn-compare-diff').classList.toggle('active', state.compareStyle === 'diff');
      $('btn-compare-steg').classList.toggle('active', state.compareStyle === 'steg');
      if ($('btn-compare-ela')) $('btn-compare-ela').classList.toggle('active', state.compareStyle === 'ela');

      if (showCurtain) {
        const origFramed = renderStudioFrame(snap.sourceCanvas, state.frame);
        compareOriginalCanvas.width = origFramed.width;
        compareOriginalCanvas.height = origFramed.height;
        compareOriginalCtx.clearRect(0, 0, origFramed.width, origFramed.height);
        compareOriginalCtx.drawImage(origFramed, 0, 0);
        $('compare-original-clip').style.width = `${state.compareRatio * 100}%`;
        $('compare-divider').style.left = `${state.compareRatio * 100}%`;
      }

      applyZoomDimensions();
      updateHeaderAndStatus();
    }

    function updateLoupe(imgX, imgY) {
      const snap = currentSnapshot();
      if (!snap.sourceCanvas || !state.lastSanitizedCanvas) return;
      const box = $('loupe-box');
      box.classList.remove('hidden');

      const zoomFactor = 2.5;
      const sampleSpan = loupeCanvas.width / zoomFactor;
      const sx = Math.max(0, Math.min(snap.sourceCanvas.width - sampleSpan, imgX - sampleSpan / 2));
      const sy = Math.max(0, Math.min(snap.sourceCanvas.height - sampleSpan, imgY - sampleSpan / 2));

      loupeCtx.fillStyle = '#090b10';
      loupeCtx.fillRect(0, 0, loupeCanvas.width, loupeCanvas.height);
      loupeCtx.imageSmoothingEnabled = false;
      loupeCtx.drawImage(
        state.lastSanitizedCanvas,
        sx,
        sy,
        sampleSpan,
        sampleSpan,
        0,
        0,
        loupeCanvas.width,
        loupeCanvas.height
      );

      // Crosshair
      const cx = (imgX - sx) * zoomFactor;
      const cy = (imgY - sy) * zoomFactor;
      loupeCtx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
      loupeCtx.lineWidth = 1;
      loupeCtx.beginPath();
      loupeCtx.moveTo(cx, 0);
      loupeCtx.lineTo(cx, loupeCanvas.height);
      loupeCtx.moveTo(0, cy);
      loupeCtx.lineTo(loupeCanvas.width, cy);
      loupeCtx.stroke();

      $('loupe-coords').textContent = `${Math.round(imgX)}, ${Math.round(imgY)}`;
    }

    function hideLoupe() {
      $('loupe-box').classList.add('hidden');
    }

    function renderOfflineGpsSvg(svg, coords) {
      if (!svg) return;
      svg.innerHTML = '';
      if (!coords) return;

      const x = ((coords.lon + 180) / 360) * 360;
      const y = ((90 - coords.lat) / 180) * 180;
      const ns = 'http://www.w3.org/2000/svg';

      function addEl(tag, attrs) {
        const node = document.createElementNS(ns, tag);
        Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, String(v)));
        svg.appendChild(node);
        return node;
      }

      // Graticule grid lines (30° intervals)
      for (let gx = 30; gx < 360; gx += 30) {
        addEl('line', {
          x1: gx, y1: 0, x2: gx, y2: 180,
          stroke: gx === 180 ? 'rgba(56,189,248,0.22)' : 'rgba(255,255,255,0.05)',
          'stroke-width': gx === 180 ? 0.9 : 0.6
        });
      }
      for (let gy = 30; gy < 180; gy += 30) {
        addEl('line', {
          x1: 0, y1: gy, x2: 360, y2: gy,
          stroke: gy === 90 ? 'rgba(56,189,248,0.22)' : 'rgba(255,255,255,0.05)',
          'stroke-width': gy === 90 ? 0.9 : 0.6
        });
      }

      // Offline simplified world continent coastline polygons
      for (const poly of WORLD_CONTINENTS) {
        const ptsStr = poly
          .map(([lon, lat]) => `${(((lon + 180) / 360) * 360).toFixed(1)},${(((90 - lat) / 180) * 180).toFixed(1)}`)
          .join(' ');
        addEl('polygon', {
          points: ptsStr,
          fill: 'rgba(56, 189, 248, 0.08)',
          stroke: 'rgba(148, 163, 184, 0.34)',
          'stroke-width': 0.8
        });
      }

      // Nearest city context marker
      const nearest = findNearestCities(coords.lat, coords.lon, 1)[0];
      if (nearest) {
        const nx = ((nearest.lon + 180) / 360) * 360;
        const ny = ((90 - nearest.lat) / 180) * 180;
        addEl('circle', { cx: nx, cy: ny, r: 2.2, fill: '#38bdf8' });
      }

      // Crosshairs + radar rings around decoded GPS pin
      addEl('line', { x1: x, y1: 0, x2: x, y2: 180, stroke: 'rgba(239,68,68,0.48)', 'stroke-dasharray': '3 3', 'stroke-width': 1 });
      addEl('line', { x1: 0, y1: y, x2: 360, y2: y, stroke: 'rgba(239,68,68,0.48)', 'stroke-dasharray': '3 3', 'stroke-width': 1 });
      addEl('circle', { cx: x, cy: y, r: 22, fill: 'rgba(239,68,68,0.1)', stroke: 'rgba(239,68,68,0.45)', 'stroke-width': 1 });
      addEl('circle', { cx: x, cy: y, r: 11, fill: 'rgba(239,68,68,0.2)', stroke: 'rgba(239,68,68,0.7)', 'stroke-width': 1 });
      addEl('circle', { cx: x, cy: y, r: 4, fill: '#ef4444', stroke: '#ffffff', 'stroke-width': 1.5 });

      const label = addEl('text', {
        x: x > 220 ? x - 12 : x + 12,
        y: y < 22 ? y + 14 : y - 8,
        fill: '#fca5a5',
        'font-size': 9.5,
        'font-family': 'JetBrains Mono, Consolas, monospace',
        'text-anchor': x > 220 ? 'end' : 'start'
      });
      label.textContent = `${coords.lat.toFixed(2)}°, ${coords.lon.toFixed(2)}°`;
    }

    function renderScanCandidatesCard() {
      const card = $('scan-candidates-card');
      const list = $('scan-candidates-list');
      const listItems = state.scanCandidates || [];
      $('scan-count').textContent = String(listItems.length);
      card.classList.toggle('hidden', listItems.length === 0);
      list.innerHTML = '';

      listItems.forEach((cand, idx) => {
        const row = document.createElement('div');
        row.className = 'layer-row';
        const info = document.createElement('div');
        info.className = 'layer-info';
        const t = document.createElement('div');
        t.className = 'layer-name';
        t.textContent = `#${idx + 1} ${cand.kind === 'qr' ? 'QR / Matrix Code' : cand.kind === 'barcode' ? '1D Barcode' : 'Text Token'}`;
        const sub = document.createElement('div');
        sub.className = 'layer-sub';
        sub.textContent = `${cand.x},${cand.y} · ${cand.width}×${cand.height} px`;
        info.appendChild(t);
        info.appendChild(sub);

        const acts = document.createElement('div');
        acts.className = 'layer-actions';
        const applyBtn = document.createElement('button');
        applyBtn.type = 'button';
        applyBtn.className = 'secondary-btn';
        applyBtn.style.height = '24px';
        applyBtn.style.padding = '0 8px';
        applyBtn.textContent = 'Redact';
        applyBtn.addEventListener('click', () => {
          const layer = buildBoxLayer(cand.kind === 'qr' ? 'noise' : state.toolSettings.snapMode, cand);
          mutateLayers((next) => next.push(layer));
          state.scanCandidates = state.scanCandidates.filter((_, i) => i !== idx);
          renderScanCandidatesCard();
          renderDisplay();
        });
        acts.appendChild(applyBtn);
        row.appendChild(info);
        row.appendChild(acts);
        list.appendChild(row);
      });
    }

    function renderStegCard() {
      const card = $('steg-analysis-card');
      const steg = state.stegReport;
      if (!steg || !state.metadataReport) {
        card.classList.add('hidden');
        return;
      }
      card.classList.remove('hidden');
      const v = $('steg-verdict-badge');
      v.textContent = steg.verdict === 'clean' ? 'CLEAN' : steg.verdict === 'suspicious' ? 'REVIEW LSB' : 'EOF PAYLOAD';
      v.style.color = steg.verdict === 'clean' ? '#34d399' : steg.verdict === 'suspicious' ? '#fbbf24' : '#f87171';

      const grid = $('steg-metrics-grid');
      grid.innerHTML = '';
      const metrics = [
        ['File Entropy', `${state.fileEntropy} / 8.0`],
        ['LSB R/G/B', `${(steg.lsbRatioR * 100).toFixed(0)}/${(steg.lsbRatioG * 100).toFixed(0)}/${(steg.lsbRatioB * 100).toFixed(0)}%`],
        ['PoV Balance', String(steg.povBalanceScore)],
        ['Trailing EOF', steg.trailingBytes > 0 ? `${steg.trailingBytes} B ⚠` : '0 B']
      ];
      metrics.forEach(([label, val]) => {
        const kv = document.createElement('div');
        kv.className = 'steg-kv';
        const sp = document.createElement('span');
        sp.textContent = label;
        const st = document.createElement('strong');
        st.textContent = val;
        kv.appendChild(sp);
        kv.appendChild(st);
        grid.appendChild(kv);
      });

      document.querySelectorAll('#steg-plane-segmented .seg-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.stegPlane === state.lsbPlaneMode);
      });
      if ($('select-bit-plane')) {
        $('select-bit-plane').value = String(state.bitPlaneIndex || 0);
      }

      // Render live RGB + Luminance Histogram
      const histCanvas = $('forensics-hist-canvas');
      const snap = currentSnapshot();
      if (histCanvas && snap.sourceCanvas) {
        const imgData = getSourceImageData(snap.sourceCanvas);
        const hist = computeRgbHistogram(imgData.data);
        const ctx = histCanvas.getContext('2d');
        const hw = histCanvas.width;
        const hh = histCanvas.height;
        ctx.clearRect(0, 0, hw, hh);
        ctx.fillStyle = '#090b10';
        ctx.fillRect(0, 0, hw, hh);
        const channels = [
          [hist.r, 'rgba(239, 68, 68, 0.72)'],
          [hist.g, 'rgba(16, 185, 129, 0.72)'],
          [hist.b, 'rgba(56, 189, 248, 0.72)']
        ];
        const maxVal = Math.max(1, hist.maxBin);
        channels.forEach(([arr, stroke]) => {
          ctx.strokeStyle = stroke;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          for (let bin = 0; bin < 256; bin++) {
            const x = (bin / 255) * hw;
            const y = hh - (Math.sqrt(arr[bin]) / Math.sqrt(maxVal)) * (hh - 6) - 2;
            if (bin === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
        });
      }
    }

    function renderForensicsPanel() {
      const rep = state.metadataReport;
      const fmtBadge = $('forensics-format-badge');
      const banner = $('forensics-risk-banner');
      const list = $('forensics-tags-list');
      const actions = $('forensics-actions');
      const proofNote = $('lossless-proof-note');
      const hashRow = $('forensics-hash-row');
      const mapWrap = $('forensics-byte-map-wrap');
      const gpsCard = $('forensics-gps-card');
      const xmpBtn = $('btn-view-xmp');

      list.innerHTML = '';
      if (!rep) {
        fmtBadge.textContent = '—';
        banner.className = 'risk-banner clean';
        banner.innerHTML = '<div class="risk-banner-head"><span>No Image Loaded</span></div><div class="risk-banner-sub">Load or paste an image to inspect binary EXIF, XMP, and PNG text chunks.</div>';
        actions.classList.add('hidden');
        proofNote.classList.add('hidden');
        hashRow.classList.add('hidden');
        mapWrap.classList.add('hidden');
        gpsCard.classList.add('hidden');
        xmpBtn.classList.add('hidden');
        $('scan-candidates-card').classList.add('hidden');
        $('steg-analysis-card').classList.add('hidden');
        return;
      }

      fmtBadge.textContent = `${rep.format.toUpperCase()} · ${formatBytes(rep.byteLength)}`;
      banner.className = `risk-banner ${rep.riskLevel}`;
      const head = document.createElement('div');
      head.className = 'risk-banner-head';
      const sub = document.createElement('div');
      sub.className = 'risk-banner-sub';

      if (rep.tags.length === 0) {
        head.textContent = 'Clean: 0 Metadata Tags Found';
        sub.textContent = 'No EXIF, GPS coordinates, XMP, or PNG text metadata detected in source file.';
        actions.classList.add('hidden');
      } else {
        const hasGps = Boolean(rep.gpsCoordinates);
        head.textContent = hasGps
          ? `HIGH RISK: GPS + ${rep.tags.length} Tags`
          : `${rep.riskLevel.toUpperCase()}: ${rep.tags.length} Metadata Tag${rep.tags.length === 1 ? '' : 's'}`;
        sub.textContent = `${formatBytes(rep.metadataByteCount)} of embedded metadata in ${rep.segments.map((s) => s.type).join(', ') || 'headers'}. Canvas exports strip all metadata automatically.`;
        actions.classList.remove('hidden');
      }
      banner.innerHTML = '';
      banner.appendChild(head);
      banner.appendChild(sub);

      if (state.sourceSha256) {
        hashRow.classList.remove('hidden');
        $('forensics-sha256').textContent = state.sourceSha256;
        $('forensics-sha256').title = state.sourceSha256;
      } else {
        hashRow.classList.add('hidden');
      }

      // Binary File Segment Map
      if (rep.byteMap && rep.byteMap.length > 0) {
        mapWrap.classList.remove('hidden');
        const mapEl = $('forensics-byte-map');
        const legEl = $('forensics-byte-legend');
        mapEl.innerHTML = '';
        legEl.innerHTML = '';

        let privacySum = 0;
        let imageSum = 0;
        let safeSum = 0;
        for (const seg of rep.byteMap) {
          const d = document.createElement('div');
          d.className = `byte-seg ${seg.kind}`;
          d.style.flexGrow = String(Math.max(1, Math.round(Math.sqrt(seg.bytes))));
          d.title = `${seg.label}: ${formatBytes(seg.bytes)} (offset ${seg.start}..${seg.end})`;
          mapEl.appendChild(d);
          if (seg.kind === 'privacy') privacySum += seg.bytes;
          else if (seg.kind === 'image') imageSum += seg.bytes;
          else safeSum += seg.bytes;
        }
        const legendParts = [
          { cls: 'privacy', text: `Metadata ${formatBytes(privacySum)}`, color: '#ef4444' },
          { cls: 'image', text: `Pixels ${formatBytes(imageSum)}`, color: '#38bdf8' },
          { cls: 'safe', text: `Headers ${formatBytes(safeSum)}`, color: '#475569' }
        ];
        legendParts.forEach((p) => {
          const sp = document.createElement('span');
          const dot = document.createElement('span');
          dot.className = 'legend-dot';
          dot.style.background = p.color;
          sp.appendChild(dot);
          sp.appendChild(document.createTextNode(p.text));
          legEl.appendChild(sp);
        });
      } else {
        mapWrap.classList.add('hidden');
      }

      xmpBtn.classList.toggle('hidden', !rep.rawXmp);

      // Offline GPS Coordinate Plotter + Nearest City Lookup
      if (rep.gpsCoordinates) {
        gpsCard.classList.remove('hidden');
        $('gps-coords-short').textContent = `${rep.gpsCoordinates.lat.toFixed(4)}, ${rep.gpsCoordinates.lon.toFixed(4)}`;
        const nearest = findNearestCities(rep.gpsCoordinates.lat, rep.gpsCoordinates.lon, 1)[0];
        $('gps-nearest-city').textContent = nearest
          ? `Nearest City: ${nearest.name}, ${nearest.country} (~${nearest.distanceKm} km)`
          : '';
        renderOfflineGpsSvg($('gps-world-svg'), rep.gpsCoordinates);
      } else {
        gpsCard.classList.add('hidden');
      }

      if (state.losslessScrubResult) {
        proofNote.classList.remove('hidden');
        proofNote.textContent = `Verified lossless scrub: ${state.losslessScrubResult.removedCount} tags removed (${formatBytes(state.losslessScrubResult.strippedBytes)} stripped), 0 tags remain.`;
      } else {
        proofNote.classList.add('hidden');
      }

      for (const tag of rep.tags) {
        const item = document.createElement('div');
        item.className = 'meta-item';

        const top = document.createElement('div');
        top.className = 'meta-item-top';

        const k = document.createElement('span');
        k.className = 'meta-key';
        k.textContent = tag.key;

        const cat = document.createElement('span');
        cat.className = `meta-cat ${tag.risk}`;
        cat.textContent = tag.category;

        top.appendChild(k);
        top.appendChild(cat);

        const v = document.createElement('div');
        v.className = 'meta-val';
        v.textContent = tag.value;

        item.appendChild(top);
        item.appendChild(v);
        list.appendChild(item);
      }

      renderScanCandidatesCard();
      renderStegCard();
    }

    function describeLayer(layer) {
      const names = {
        pixelate: 'Block Pixelate',
        solid: 'Solid Blackout',
        noise: 'Crypto Noise',
        brush: `Brush (${layer.mode || 'pixelate'})`,
        ellipse: `Ellipse (${layer.mode || 'pixelate'})`,
        blur: 'Gaussian Blur',
        highlight: 'Highlight Box',
        spotlight: 'Spotlight Focus',
        arrow: 'Callout Arrow',
        text: `Text: "${String(layer.text || 'Note').slice(0, 16)}"`,
        step: `Step #${layer.step || 1}`
      };
      const title = names[layer.type] || layer.type;
      let detail = '';
      if (layer.type === 'arrow') {
        detail = `(${Math.round(layer.x1)},${Math.round(layer.y1)}) → (${Math.round(layer.x2)},${Math.round(layer.y2)})`;
      } else if (layer.type === 'step' || layer.type === 'text') {
        detail = `at (${Math.round(layer.x)}, ${Math.round(layer.y)})`;
      } else if (layer.type === 'brush') {
        detail = `${(layer.points || []).length} pts · r=${layer.radius || 18}px`;
      } else {
        detail = `${Math.round(layer.width)}×${Math.round(layer.height)} px`;
      }
      return { title, detail };
    }

    function renderLayersList() {
      const snap = currentSnapshot();
      const layers = snap.layers || [];
      $('layer-count').textContent = String(layers.length);
      const container = $('layers-list');
      container.innerHTML = '';

      if (layers.length === 0) {
        const empty = document.createElement('div');
        empty.style.color = 'var(--text-muted)';
        empty.style.fontSize = '12px';
        empty.textContent = 'No layers yet. Try Magic Line Snap (L), Pixelate (P), or Brush (F).';
        container.appendChild(empty);
        return;
      }

      for (let i = layers.length - 1; i >= 0; i--) {
        const layer = layers[i];
        const row = document.createElement('div');
        row.className = `layer-row ${layer.id === state.selectedLayerId ? 'selected' : ''}`;
        row.addEventListener('click', () => {
          state.selectedLayerId = layer.id;
          setActiveTool('select');
          renderDisplay();
          renderLayersList();
        });

        const info = document.createElement('div');
        info.className = 'layer-info';
        const { title, detail } = describeLayer(layer);
        const nameEl = document.createElement('div');
        nameEl.className = 'layer-name';
        nameEl.textContent = title;
        const subEl = document.createElement('div');
        subEl.className = 'layer-sub';
        subEl.textContent = detail;
        info.appendChild(nameEl);
        info.appendChild(subEl);

        const acts = document.createElement('div');
        acts.className = 'layer-actions';

        if (i < layers.length - 1) {
          const upBtn = document.createElement('button');
          upBtn.className = 'mini-btn';
          upBtn.type = 'button';
          upBtn.title = 'Bring forward';
          upBtn.appendChild(makeSvgEl('arrowUp'));
          upBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            mutateLayers((next) => {
              const idx = next.findIndex((l) => l.id === layer.id);
              if (idx >= 0 && idx < next.length - 1) {
                [next[idx], next[idx + 1]] = [next[idx + 1], next[idx]];
              }
            });
          });
          acts.appendChild(upBtn);
        }

        if (i > 0) {
          const dnBtn = document.createElement('button');
          dnBtn.className = 'mini-btn';
          dnBtn.type = 'button';
          dnBtn.title = 'Send backward';
          dnBtn.appendChild(makeSvgEl('arrowDown'));
          dnBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            mutateLayers((next) => {
              const idx = next.findIndex((l) => l.id === layer.id);
              if (idx > 0) {
                [next[idx], next[idx - 1]] = [next[idx - 1], next[idx]];
              }
            });
          });
          acts.appendChild(dnBtn);
        }

        const dupBtn = document.createElement('button');
        dupBtn.className = 'mini-btn';
        dupBtn.type = 'button';
        dupBtn.title = 'Duplicate layer (Ctrl+D)';
        dupBtn.appendChild(makeSvgEl('duplicate'));
        dupBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          duplicateLayerById(layer.id);
        });
        acts.appendChild(dupBtn);

        const visBtn = document.createElement('button');
        visBtn.className = 'mini-btn';
        visBtn.type = 'button';
        visBtn.title = layer.hidden ? 'Show layer' : 'Hide layer';
        visBtn.appendChild(makeSvgEl(layer.hidden ? 'eyeOff' : 'eye'));
        visBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          mutateLayers((next) => {
            const target = next.find((l) => l.id === layer.id);
            if (target) target.hidden = !target.hidden;
          });
        });

        const delBtn = document.createElement('button');
        delBtn.className = 'mini-btn danger';
        delBtn.type = 'button';
        delBtn.title = 'Delete layer';
        delBtn.appendChild(makeSvgEl('trash'));
        delBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          deleteLayerById(layer.id);
        });

        acts.appendChild(visBtn);
        acts.appendChild(delBtn);
        row.appendChild(info);
        row.appendChild(acts);
        container.appendChild(row);
      }
    }

    function renderToolControls() {
      const info = TOOL_INFO[state.activeTool] || TOOL_INFO.select;
      $('active-tool-badge').textContent = info.name;
      const secNote = $('tool-security-note');
      secNote.textContent = info.note;
      secNote.className = `security-note ${info.safe ? 'safe' : 'warn'}`;

      const selected = currentSnapshot().layers.find((l) => l.id === state.selectedLayerId);
      const effectiveType = state.activeTool === 'select' && selected ? selected.type : state.activeTool;

      $('ctrl-snap-mode').classList.toggle('hidden', effectiveType !== 'snap');
      $('ctrl-brush-mode').classList.toggle('hidden', effectiveType !== 'brush' && effectiveType !== 'ellipse');
      $('ctrl-brush-radius').classList.toggle('hidden', effectiveType !== 'brush');
      $('ctrl-text-callout').classList.toggle('hidden', effectiveType !== 'text');

      const maskMode = selected ? selected.mode : state.toolSettings.brushMode;
      const safetyBadge = $('tool-safety-badge');
      if (safetyBadge) {
        let sLabel = 'Selection';
        let sKind = 'reversible';
        if (['pixelate', 'solid', 'noise', 'snap', 'crop'].includes(effectiveType)) {
          sLabel = effectiveType === 'crop' ? 'Irreversible Crop' : 'Irreversible';
          sKind = 'irreversible';
        } else if (effectiveType === 'brush' || effectiveType === 'ellipse') {
          if (maskMode === 'blur') {
            sLabel = 'Reversible Blur';
            sKind = 'reversible';
          } else {
            sLabel = 'Irreversible';
            sKind = 'irreversible';
          }
        } else if (effectiveType === 'blur') {
          sLabel = 'Reversible (Caution)';
          sKind = 'reversible';
        } else if (['highlight', 'spotlight', 'arrow', 'text', 'step'].includes(effectiveType)) {
          sLabel = 'Annotation';
          sKind = 'reversible';
        } else if (effectiveType === 'eyedropper') {
          sLabel = 'Utility';
          sKind = 'reversible';
        }
        safetyBadge.textContent = sLabel;
        safetyBadge.className = `safety-badge ${sKind}`;
      }
      const showBlock =
        effectiveType === 'pixelate' ||
        (effectiveType === 'snap' && state.toolSettings.snapMode === 'pixelate') ||
        ((effectiveType === 'brush' || effectiveType === 'ellipse') && maskMode === 'pixelate');
      const showBlur =
        effectiveType === 'blur' ||
        ((effectiveType === 'brush' || effectiveType === 'ellipse') && maskMode === 'blur');
      const showColor =
        ['solid', 'highlight', 'spotlight', 'arrow', 'step', 'text'].includes(effectiveType) ||
        (effectiveType === 'snap' && state.toolSettings.snapMode === 'solid') ||
        ((effectiveType === 'brush' || effectiveType === 'ellipse') && maskMode === 'solid');

      $('ctrl-block-size').classList.toggle('hidden', !showBlock);
      $('ctrl-blur-radius').classList.toggle('hidden', !showBlur);
      $('ctrl-stroke-width').classList.toggle('hidden', effectiveType !== 'highlight' && effectiveType !== 'spotlight' && effectiveType !== 'arrow');
      $('ctrl-color-swatches').classList.toggle('hidden', !showColor);

      document.querySelectorAll('#snap-mode-segmented .seg-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.snapMode === state.toolSettings.snapMode);
      });
      const brushModeVal = selected && (selected.type === 'brush' || selected.type === 'ellipse')
        ? selected.mode
        : state.toolSettings.brushMode;
      document.querySelectorAll('#brush-mode-segmented .seg-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.brushMode === brushModeVal);
      });
      const brushRadiusVal = selected && selected.type === 'brush' ? selected.radius : state.toolSettings.brushRadius;
      $('range-brush-radius').value = brushRadiusVal;
      $('val-brush-radius').textContent = `${brushRadiusVal} px`;

      if (effectiveType === 'text') {
        $('input-text-callout').value = selected && selected.type === 'text' ? selected.text : state.toolSettings.textLabel;
        const textSz = selected && selected.type === 'text' ? selected.fontSize : state.toolSettings.textSize;
        $('range-text-size').value = textSz;
        $('val-text-size').textContent = `${textSz} px`;
      }

      const blockVal = selected && (selected.type === 'pixelate' || selected.type === 'brush') && selected.blockSize
        ? selected.blockSize
        : state.toolSettings.blockSize;
      $('range-block-size').value = blockVal;
      $('val-block-size').textContent = `${blockVal} px`;

      const blurVal = selected && (selected.type === 'blur' || selected.type === 'brush') && selected.blurRadius
        ? selected.blurRadius
        : state.toolSettings.blurRadius;
      $('range-blur-radius').value = blurVal;
      $('val-blur-radius').textContent = `${blurVal} px`;

      const strokeVal = selected && (selected.type === 'arrow' || selected.type === 'highlight')
        ? selected.strokeWidth
        : state.toolSettings.strokeWidth;
      $('range-stroke-width').value = strokeVal;
      $('val-stroke-width').textContent = `${strokeVal} px`;

      const activeColor = selected && selected.color
        ? selected.color
        : effectiveType === 'solid' ||
          (effectiveType === 'snap' && state.toolSettings.snapMode === 'solid') ||
          ((effectiveType === 'brush' || effectiveType === 'ellipse') && maskMode === 'solid')
        ? state.toolSettings.solidColor
        : state.toolSettings.calloutColor;

      const swatchRoot = $('color-swatches');
      swatchRoot.innerHTML = '';
      COLOR_SWATCHES.forEach((hex) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `swatch-btn ${activeColor === hex ? 'active' : ''}`;
        b.style.background = hex;
        b.title = hex;
        b.addEventListener('click', () => {
          const isSolidMask =
            effectiveType === 'solid' ||
            effectiveType === 'snap' ||
            effectiveType === 'brush' ||
            effectiveType === 'ellipse';
          if (isSolidMask) state.toolSettings.solidColor = hex;
          else state.toolSettings.calloutColor = hex;
          if (selected) {
            mutateLayers((next) => {
              const target = next.find((l) => l.id === selected.id);
              if (target) target.color = hex;
            });
          } else {
            renderToolControls();
          }
        });
        swatchRoot.appendChild(b);
      });
    }

    function renderFrameControls() {
      $('toggle-frame').checked = state.frame.enabled;
      $('frame-controls').classList.toggle('hidden', !state.frame.enabled);
      $('range-frame-padding').value = state.frame.padding;
      $('val-frame-padding').textContent = `${state.frame.padding} px`;
      $('range-frame-radius').value = state.frame.radius;
      $('val-frame-radius').textContent = `${state.frame.radius} px`;
      $('toggle-frame-bar').checked = state.frame.windowBar;

      const grid = $('backdrop-grid');
      grid.innerHTML = '';
      Object.entries(STUDIO_BACKDROPS).forEach(([key, cfg]) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `backdrop-btn ${cfg.lightText === false ? 'light-swatch' : ''} ${state.frame.backdrop === key ? 'active' : ''}`.trim();
        b.style.background = cfg.swatch;
        b.textContent = cfg.label.split(' ')[0];
        b.title = cfg.label;
        b.addEventListener('click', () => {
          state.frame.backdrop = key;
          renderFrameControls();
          renderDisplay();
        });
        grid.appendChild(b);
      });
    }

    function mutateLayers(mutator) {
      if (!state.history) return;
      const snap = currentSnapshot();
      const nextLayers = JSON.parse(JSON.stringify(snap.layers));
      mutator(nextLayers);
      state.history.push({ sourceCanvas: snap.sourceCanvas, layers: nextLayers });
      $('export-verify-box').classList.add('hidden');
      renderDisplay();
      renderLayersList();
      renderToolControls();
    }

    function deleteLayerById(id) {
      mutateLayers((next) => {
        const idx = next.findIndex((l) => l.id === id);
        if (idx >= 0) next.splice(idx, 1);
      });
      if (state.selectedLayerId === id) {
        state.selectedLayerId = null;
        renderToolControls();
      }
    }

    function duplicateLayerById(id) {
      const snap = currentSnapshot();
      if (!snap.sourceCanvas) return;
      const target = snap.layers.find((l) => l.id === id);
      if (!target) return;
      const newId = state.nextId++;
      const copy = duplicateLayer(target, newId, snap.sourceCanvas.width, snap.sourceCanvas.height);
      mutateLayers((next) => next.push(copy));
      state.selectedLayerId = newId;
      renderLayersList();
      renderToolControls();
    }

    function buildBoxLayer(type, box) {
      const id = state.nextId++;
      const layer = {
        id,
        type,
        x: box.x,
        y: box.y,
        width: box.width,
        height: box.height
      };
      if (type === 'pixelate') layer.blockSize = state.toolSettings.blockSize;
      if (type === 'blur') layer.blurRadius = state.toolSettings.blurRadius;
      if (type === 'noise') layer.cellSize = 4;
      if (type === 'solid') layer.color = state.toolSettings.solidColor;
      if (type === 'ellipse') {
        layer.mode = state.toolSettings.brushMode;
        layer.blockSize = state.toolSettings.blockSize;
        layer.blurRadius = state.toolSettings.blurRadius;
        layer.cellSize = 4;
        layer.color = state.toolSettings.solidColor;
      }
      if (type === 'highlight' || type === 'spotlight') {
        layer.color = state.toolSettings.calloutColor === '#000000' ? '#38bdf8' : state.toolSettings.calloutColor;
        layer.strokeWidth = state.toolSettings.strokeWidth;
      }
      return layer;
    }

    function getSourceImageData(sourceCanvas) {
      if (state.cachedSourceRef !== sourceCanvas || !state.cachedSourceImageData) {
        state.cachedSourceRef = sourceCanvas;
        state.cachedSourceImageData = sourceCanvas
          .getContext('2d', { willReadFrequently: true })
          .getImageData(0, 0, sourceCanvas.width, sourceCanvas.height);
      }
      return state.cachedSourceImageData;
    }

    function setActiveTool(tool) {
      state.activeTool = tool;
      state.snapPreview = null;
      if (tool !== 'crop') state.cropDraft = null;
      if (tool === 'crop' && state.compareMode) state.compareMode = false;
      document.querySelectorAll('.tool-btn[data-tool]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.tool === tool);
      });
      renderToolControls();
      renderDisplay();
    }

    function setActiveTab(tab) {
      state.activeTab = tab;
      document.querySelectorAll('.inspector-tab').forEach((btn) => {
        const isActive = btn.dataset.tab === tab;
        btn.classList.toggle('active', isActive);
        btn.setAttribute('aria-selected', String(isActive));
      });
      $('tab-forensics').classList.toggle('hidden', tab !== 'forensics');
      $('tab-tool').classList.toggle('hidden', tab !== 'tool');
      $('tab-export').classList.toggle('hidden', tab !== 'export');
    }

    function setMode(mode) {
      state.mode = mode;
      const isEditor = mode === 'editor';
      const isVault = mode === 'vault';
      const isDlp = mode === 'dlp';
      const isBatch = mode === 'batch';
      $('mode-editor-btn').classList.toggle('active', isEditor);
      $('mode-editor-btn').setAttribute('aria-selected', String(isEditor));
      $('mode-vault-btn').classList.toggle('active', isVault);
      $('mode-vault-btn').setAttribute('aria-selected', String(isVault));
      if ($('mode-dlp-btn')) {
        $('mode-dlp-btn').classList.toggle('active', isDlp);
        $('mode-dlp-btn').setAttribute('aria-selected', String(isDlp));
      }
      $('mode-batch-btn').classList.toggle('active', isBatch);
      $('mode-batch-btn').setAttribute('aria-selected', String(isBatch));
      $('view-editor').classList.toggle('hidden', !isEditor);
      $('view-vault').classList.toggle('hidden', !isVault);
      if ($('view-dlp')) $('view-dlp').classList.toggle('hidden', !isDlp);
      $('view-batch').classList.toggle('hidden', !isBatch);
      if (isEditor) {
        renderDisplay();
        if (state.autoFit) requestAnimationFrame(() => fitToViewport());
      }
    }

    function saveActiveDocState() {
      if (state.activeDocId == null) return;
      const doc = state.documents.find((d) => d.id === state.activeDocId);
      if (!doc) return;
      doc.fileName = state.fileName;
      doc.rawBytes = state.rawBytes;
      doc.rawFormat = state.rawFormat;
      doc.sourceSha256 = state.sourceSha256;
      doc.fileEntropy = state.fileEntropy;
      doc.metadataReport = state.metadataReport;
      doc.stegReport = state.stegReport;
      doc.lsbPlaneMode = state.lsbPlaneMode;
      doc.scanCandidates = state.scanCandidates;
      doc.losslessScrubResult = state.losslessScrubResult;
      doc.history = state.history;
      doc.selectedLayerId = state.selectedLayerId;
      doc.cropDraft = state.cropDraft;
      doc.compareMode = state.compareMode;
    }

    function loadDocRecord(doc, precomputedImageData = null) {
      state.activeDocId = doc.id;
      state.fileName = doc.fileName;
      state.rawBytes = doc.rawBytes;
      state.rawFormat = doc.rawFormat;
      state.sourceSha256 = doc.sourceSha256;
      state.fileEntropy = doc.fileEntropy;
      state.metadataReport = doc.metadataReport;
      state.stegReport = doc.stegReport;
      state.lsbPlaneMode = doc.lsbPlaneMode || 'off';
      state.scanCandidates = doc.scanCandidates || [];
      state.losslessScrubResult = doc.losslessScrubResult || null;
      state.history = doc.history;
      state.selectedLayerId = doc.selectedLayerId || null;
      state.cropDraft = doc.cropDraft || null;
      state.snapPreview = null;
      const snap = doc.history ? doc.history.current() : { sourceCanvas: null };
      state.cachedSourceRef = precomputedImageData ? snap.sourceCanvas : null;
      state.cachedSourceImageData = precomputedImageData;
      state.compareMode = Boolean(doc.compareMode);
      $('export-verify-box').classList.add('hidden');
    }

    function renderDocTabsBar() {
      const bar = $('doc-tabs-bar');
      if (!bar) return;
      if (state.documents.length === 0) {
        bar.classList.add('hidden');
        bar.innerHTML = '';
        return;
      }
      bar.classList.remove('hidden');
      bar.innerHTML = '';
      state.documents.forEach((doc) => {
        const tab = document.createElement('div');
        tab.className = `doc-tab${doc.id === state.activeDocId ? ' active' : ''}`;
        tab.setAttribute('role', 'tab');
        tab.setAttribute('aria-selected', String(doc.id === state.activeDocId));

        const titleSpan = document.createElement('span');
        titleSpan.textContent = doc.fileName;
        const count = doc.metadataReport ? doc.metadataReport.tags.length : 0;
        if (count > 0) {
          titleSpan.title = `${doc.fileName} (${count} metadata tags)`;
        }

        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'doc-tab-close';
        closeBtn.setAttribute('aria-label', `Close ${doc.fileName}`);
        closeBtn.textContent = '×';
        closeBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          closeDocTab(doc.id);
        });

        tab.appendChild(titleSpan);
        tab.appendChild(closeBtn);
        tab.addEventListener('click', () => switchDocTab(doc.id));
        bar.appendChild(tab);
      });
    }

    function switchDocTab(docId) {
      if (docId === state.activeDocId) return;
      saveActiveDocState();
      const target = state.documents.find((d) => d.id === docId);
      if (!target) return;
      loadDocRecord(target);
      renderDocTabsBar();
      renderForensicsPanel();
      renderLayersList();
      renderToolControls();
      renderDisplay();
      requestAnimationFrame(() => fitToViewport());
    }

    function closeDocTab(docId) {
      const idx = state.documents.findIndex((d) => d.id === docId);
      if (idx === -1) return;
      const [removed] = state.documents.splice(idx, 1);
      if (removed.rawBytes && typeof removed.rawBytes.fill === 'function') {
        removed.rawBytes.fill(0);
      }

      if (state.documents.length === 0) {
        state.activeDocId = null;
        state.fileName = '';
        state.rawBytes = null;
        state.rawFormat = 'unknown';
        state.sourceSha256 = '';
        state.fileEntropy = 0;
        state.metadataReport = null;
        state.stegReport = null;
        state.lsbPlaneMode = 'off';
        state.scanCandidates = [];
        state.losslessScrubResult = null;
        state.history = null;
        state.selectedLayerId = null;
        state.cropDraft = null;
        state.snapPreview = null;
        state.cachedSourceRef = null;
        state.cachedSourceImageData = null;
        state.lastSanitizedCanvas = null;
        state.lastFinalCanvas = null;
        state.compareMode = false;
        displayCtx.clearRect(0, 0, displayCanvas.width, displayCanvas.height);
      } else if (state.activeDocId === docId) {
        const nextDoc = state.documents[Math.max(0, idx - 1)];
        loadDocRecord(nextDoc);
      }

      renderDocTabsBar();
      renderForensicsPanel();
      renderLayersList();
      renderToolControls();
      renderDisplay();
      if (state.documents.length > 0 && state.autoFit) {
        requestAnimationFrame(() => fitToViewport());
      }
    }

    function decodeBytesToCanvas(bytes, mime) {
      return new Promise((resolve, reject) => {
        const blob = new Blob([bytes], { type: mime || 'image/png' });
        const url = URL.createObjectURL(blob);
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          canvas.width = img.naturalWidth;
          canvas.height = img.naturalHeight;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0);
          URL.revokeObjectURL(url);
          resolve(canvas);
        };
        img.onerror = () => {
          URL.revokeObjectURL(url);
          reject(new Error('Could not decode image file.'));
        };
        img.src = url;
      });
    }

    async function loadSingleImageBytes(name, mime, bytes) {
      try {
        if (bytes.length > 25 * 1024 * 1024) {
          showToast(`Large image (${formatBytes(bytes.length)}): heavy forensic passes remain 100% local.`, 'warn');
        }
        saveActiveDocState();
        let canvas;
        try {
          canvas = await decodeBytesToCanvas(bytes, mime);
        } catch (decodeErr) {
          const heifFmt = detectHeifFamilyFormat ? detectHeifFamilyFormat(bytes) : 'unknown';
          if ((heifFmt !== 'unknown' || /\.(heic|heif|avif)$/i.test(name)) && vaultView) {
            setMode('vault');
            await vaultView.inspectBytes(name, mime || 'image/heic', bytes);
            showToast(`Browser cannot natively render ${heifFmt !== 'unknown' ? heifFmt.toUpperCase() : 'HEIC'} pixels on canvas — opened lossless HEIC Vault scrubber instead.`, 'warn');
            return;
          }
          const rawRep = inspectImageMetadata(bytes);
          if ((rawRep.format === 'tiff' || rawRep.format === 'bmp') && vaultView) {
            setMode('vault');
            await vaultView.inspectBytes(name, mime || 'image/tiff', bytes);
            showToast(`Browser could not decode ${rawRep.format.toUpperCase()} directly on canvas — opened Binary Vault inspector.`, 'warn');
            return;
          }
          throw decodeErr;
        }

        if (canvas.width * canvas.height > 16000000 || Math.max(canvas.width, canvas.height) > 6000) {
          showToast(`High resolution (${canvas.width}×${canvas.height}): use Export Scale Cap to shrink output or trim memory.`, 'warn');
        }

        const entropyPromise = forensicWorkerClient
          ? forensicWorkerClient.computeEntropyAsync(bytes)
          : Promise.resolve(computeByteEntropy(bytes));
        const [hash, fileEntropy] = await Promise.all([sha256Hex(bytes), entropyPromise]);
        const report = inspectImageMetadata(bytes);
        const imgData = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
        const stegReport = analyzeLsbSteganalysis(imgData.data, canvas.width, canvas.height, report.trailingBytes || 0);

        const doc = {
          id: state.docNextId++,
          fileName: name,
          rawBytes: bytes,
          rawFormat: report.format,
          sourceSha256: hash,
          fileEntropy,
          metadataReport: report,
          stegReport,
          lsbPlaneMode: 'off',
          scanCandidates: [],
          losslessScrubResult: null,
          history: new HistoryStack({ sourceCanvas: canvas, layers: [] }),
          selectedLayerId: null,
          cropDraft: null,
          compareMode: false
        };
        state.documents.push(doc);
        loadDocRecord(doc, imgData);

        setMode('editor');
        renderDocTabsBar();
        renderForensicsPanel();
        renderLayersList();
        renderToolControls();
        renderDisplay();
        requestAnimationFrame(() => fitToViewport());

        if (report.animated) {
          showToast(`Animated ${report.format.toUpperCase()} loaded: Studio exports frame 1; use Doc Vault or Batch to scrub all frames losslessly.`, 'warn');
        } else if (report.tags.length > 0) {
          showToast(`Detected ${report.tags.length} metadata tag${report.tags.length === 1 ? '' : 's'} in ${name}`, 'warn');
        } else {
          showToast(`Loaded ${name} cleanly`, 'success');
        }
      } catch (err) {
        showToast(err.message || 'Unsupported image format', 'error');
      }
    }

    function panicWipe() {
      if (state.rawBytes && typeof state.rawBytes.fill === 'function') {
        state.rawBytes.fill(0);
      }
      state.documents.forEach((doc) => {
        if (doc.rawBytes && typeof doc.rawBytes.fill === 'function') doc.rawBytes.fill(0);
        if (doc.history && typeof doc.history.clear === 'function') doc.history.clear();
      });
      if (state.history && typeof state.history.clear === 'function') {
        state.history.clear();
      }
      state.batchItems.forEach((item) => {
        if (item.rawBytes && typeof item.rawBytes.fill === 'function') item.rawBytes.fill(0);
        if (item.scrubResult && item.scrubResult.bytes && typeof item.scrubResult.bytes.fill === 'function') {
          item.scrubResult.bytes.fill(0);
        }
        if (item.thumbUrl) URL.revokeObjectURL(item.thumbUrl);
      });

      state.documents = [];
      state.activeDocId = null;
      state.fileName = '';
      state.rawBytes = null;
      state.rawFormat = 'unknown';
      state.sourceSha256 = '';
      state.fileEntropy = 0;
      state.metadataReport = null;
      state.stegReport = null;
      state.lsbPlaneMode = 'off';
      state.scanCandidates = [];
      state.losslessScrubResult = null;
      state.history = null;
      state.selectedLayerId = null;
      state.cropDraft = null;
      state.snapPreview = null;
      state.cachedSourceRef = null;
      state.cachedSourceImageData = null;
      state.lastSanitizedCanvas = null;
      state.lastFinalCanvas = null;
      state.compareMode = false;
      state.batchItems = [];

      displayCtx.clearRect(0, 0, displayCanvas.width, displayCanvas.height);
      compareOriginalCtx.clearRect(0, 0, compareOriginalCanvas.width, compareOriginalCanvas.height);
      loupeCtx.clearRect(0, 0, loupeCanvas.width, loupeCanvas.height);
      $('export-verify-box').classList.add('hidden');
      $('xmp-modal').classList.add('hidden');
      $('palette-modal').classList.add('hidden');
      if ($('trust-modal')) $('trust-modal').classList.add('hidden');
      if (vaultView) vaultView.wipe();
      if (dlpView) dlpView.wipe();
      if (cryptoModal) cryptoModal.wipe();

      setMode('editor');
      renderDocTabsBar();
      renderForensicsPanel();
      renderLayersList();
      renderBatchView();
      renderDisplay();
      showToast('Memory shredded: all image, document, DLP & batch buffers cleared', 'success');
    }

    function isSupportedVaultOrBatchFile(f) {
      return Boolean(
        f &&
          (f.type.startsWith('image/') ||
            f.type === 'application/pdf' ||
            f.type.startsWith('video/') ||
            f.type.startsWith('audio/') ||
            /\.(png|jpe?g|webp|gif|bmp|tif|tiff|heic|heif|avif|svg|pdf|docx|xlsx|pptx|zip|odt|ods|mp4|mov|m4a|wav|mp3|csv|json|txt|env|log)$/i.test(f.name))
      );
    }

    async function loadFilesFromInput(files, forceBatch = false) {
      const arr = Array.from(files || []).filter(isSupportedVaultOrBatchFile);
      if (arr.length === 0) {
        showToast('Unsupported file format.', 'warn');
        return;
      }

      if (forceBatch || arr.length > 1 || state.mode === 'batch') {
        setMode('batch');
        await addFilesToBatch(arr);
      } else {
        const f = arr[0];
        if (/\.(csv|json|txt|env|log)$/i.test(f.name) && dlpView) {
          const text = await f.text();
          setMode('dlp');
          dlpView.loadText(text, f.name);
          showToast(`Loaded ${f.name} into Secrets & PII Scanner`, 'info');
          return;
        }
        const bytes = new Uint8Array(await f.arrayBuffer());
        const heifFmt = detectHeifFamilyFormat ? detectHeifFamilyFormat(bytes) : 'unknown';
        const isContainerOrDoc =
          /\.(svg|pdf|docx|xlsx|pptx|zip|odt|ods|mp4|mov|m4a|wav|mp3)$/i.test(f.name) ||
          f.type === 'image/svg+xml' ||
          f.type === 'application/pdf' ||
          f.type.startsWith('video/') ||
          f.type.startsWith('audio/') ||
          isZipBytes(bytes) ||
          isPdfBytes(bytes) ||
          isSvgBytes(bytes) ||
          (heifFmt === 'unknown' && detectMediaFormat(bytes) !== 'unknown');

        if ((state.mode === 'vault' || isContainerOrDoc || (heifFmt !== 'unknown' && state.mode === 'vault')) && vaultView) {
          setMode('vault');
          await vaultView.inspectBytes(f.name, f.type, bytes);
        } else {
          await loadSingleImageBytes(f.name, f.type, bytes);
        }
      }
    }

    // --- Export & Batch Delegation + Assistive Canvas Helpers ---

    function downloadBytes(bytes, filename, mime) {
      if (exportController) {
        exportController.downloadBytes(bytes, filename, mime);
        return;
      }
      const blob = new Blob([bytes], { type: mime || 'application/octet-stream' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    }

    function cleanExportFilename(origName, mime) {
      return exportController
        ? exportController.cleanExportFilename(origName, mime)
        : `${(origName || 'sanitized-image').replace(/\.[^.]+$/, '')}-clean.png`;
    }

    function renderCleanExportBlob() {
      return exportController.renderCleanExportBlob();
    }

    function runExportAudit(triggerDownload) {
      return exportController && exportController.runExportAudit(triggerDownload);
    }

    function downloadHtmlForensicReport() {
      return exportController && exportController.downloadHtmlForensicReport();
    }

    function copyMarkdownSummary() {
      return exportController && exportController.copyMarkdownSummary();
    }

    function copyBase64DataUri() {
      return exportController && exportController.copyBase64DataUri();
    }

    function downloadAuditCertificate() {
      return exportController && exportController.downloadAuditCertificate();
    }

    function copyCleanPngToClipboard() {
      return exportController && exportController.copyCleanPngToClipboard();
    }

    function addBytesToBatch(name, mime, bytes) {
      return batchView && batchView.addBytesToBatch(name, mime, bytes);
    }

    function addFilesToBatch(files) {
      return batchView && batchView.addFilesToBatch(files);
    }

    function renderBatchView() {
      if (batchView) batchView.renderBatchView();
    }

    function insertCenteredKeyboardBox() {
      const snap = currentSnapshot();
      if (!snap.sourceCanvas) {
        showToast('Open an image in Redact Studio first to place a keyboard box.', 'warn');
        return;
      }
      const w = Math.max(40, Math.round(snap.sourceCanvas.width * 0.26));
      const h = Math.max(24, Math.round(snap.sourceCanvas.height * 0.14));
      const stagger = ((snap.layers ? snap.layers.length : 0) % 5) * 18;
      const box = clampRect(
        {
          x: Math.round((snap.sourceCanvas.width - w) / 2) + stagger,
          y: Math.round((snap.sourceCanvas.height - h) / 2) + stagger,
          width: w,
          height: h
        },
        snap.sourceCanvas.width,
        snap.sourceCanvas.height
      );
      const toolType = ['pixelate', 'solid', 'noise', 'blur', 'ellipse', 'highlight'].includes(state.activeTool)
        ? state.activeTool
        : state.toolSettings.snapMode || 'pixelate';
      const layer = buildBoxLayer(toolType, box);
      mutateLayers((next) => next.push(layer));
      state.selectedLayerId = layer.id;
      setActiveTool('select');
      renderLayersList();
      renderToolControls();
      showToast(`Placed ${TOOL_INFO[toolType].name} box (${layer.width}×${layer.height} px) — use Arrow keys to move`, 'success');
    }

    async function runFaceDetect() {
      const snap = currentSnapshot();
      if (!snap.sourceCanvas) {
        showToast('Load an image in Redact Studio first.', 'warn');
        return;
      }
      if (!detectOfflineFaces) {
        showToast('Offline face detector module unavailable.', 'warn');
        return;
      }
      const res = await detectOfflineFaces(snap.sourceCanvas);
      if (!res.supported) {
        showToast('Browser native FaceDetector API unavailable here — use the Ellipse Mask (O) tool manually.', 'warn');
        return;
      }
      if (!res.faces.length) {
        showToast('Browser FaceDetector found 0 faces in this image.', 'info');
        return;
      }
      state.scanCandidates = res.faces;
      setActiveTab('forensics');
      renderScanCandidatesCard();
      renderDisplay();
      showToast(`Browser FaceDetector flagged ${res.faces.length} region(s) — click Redact All or review manually.`, 'warn');
    }

    // --- Canvas Pointer Events ---

    function bindCanvasEvents() {
      displayCanvas.addEventListener('pointerdown', (e) => {
        const snap = currentSnapshot();
        if (!snap.sourceCanvas || state.compareMode) return;
        displayCanvas.setPointerCapture(e.pointerId);
        const pt = clientToImageCoords(e.clientX, e.clientY);

        if (state.activeTool === 'eyedropper') {
          const px = Math.max(0, Math.min(snap.sourceCanvas.width - 1, Math.round(pt.x)));
          const py = Math.max(0, Math.min(snap.sourceCanvas.height - 1, Math.round(pt.y)));
          const imgData = getSourceImageData(snap.sourceCanvas);
          const idx = (py * snap.sourceCanvas.width + px) * 4;
          const toHex = (n) => n.toString(16).padStart(2, '0');
          const hex = `#${toHex(imgData.data[idx])}${toHex(imgData.data[idx + 1])}${toHex(imgData.data[idx + 2])}`;
          state.toolSettings.solidColor = hex;
          state.toolSettings.calloutColor = hex;
          if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
            navigator.clipboard.writeText(hex).catch(() => {});
          }
          setActiveTool('solid');
          showToast(`Sampled ${hex.toUpperCase()} into active fill color (switched to Solid)`, 'success');
          return;
        }

        if (state.activeTool === 'snap') {
          const imgData = getSourceImageData(snap.sourceCanvas);
          const box = findSmartSnapRect(
            imgData.data,
            snap.sourceCanvas.width,
            snap.sourceCanvas.height,
            pt.x,
            pt.y
          );
          if (!box) {
            showToast('No text line or token detected at cursor. Try clicking directly over text.', 'warn');
            return;
          }
          const layer = buildBoxLayer(state.toolSettings.snapMode, box);
          mutateLayers((next) => next.push(layer));
          state.selectedLayerId = layer.id;
          state.snapPreview = null;
          renderLayersList();
          renderToolControls();
          return;
        }

        if (state.activeTool === 'text') {
          const id = state.nextId++;
          mutateLayers((next) => {
            next.push({
              id,
              type: 'text',
              x: Math.round(pt.x),
              y: Math.round(pt.y),
              text: state.toolSettings.textLabel || 'API KEY REDACTED',
              fontSize: state.toolSettings.textSize,
              color: state.toolSettings.calloutColor === '#000000' ? '#6366f1' : state.toolSettings.calloutColor
            });
          });
          state.selectedLayerId = id;
          renderLayersList();
          renderToolControls();
          return;
        }

        if (state.activeTool === 'step') {
          const existingSteps = snap.layers.filter((l) => l.type === 'step');
          const nextNum = existingSteps.reduce((m, l) => Math.max(m, l.step || 0), 0) + 1;
          const id = state.nextId++;
          mutateLayers((next) => {
            next.push({
              id,
              type: 'step',
              x: Math.round(pt.x),
              y: Math.round(pt.y),
              step: nextNum,
              radius: 18,
              color: state.toolSettings.calloutColor === '#000000' ? '#6366f1' : state.toolSettings.calloutColor
            });
          });
          state.selectedLayerId = id;
          renderLayersList();
          return;
        }

        if (state.activeTool === 'select') {
          const selected = snap.layers.find((l) => l.id === state.selectedLayerId);
          if (selected) {
            const handle = hitTestHandle(selected, pt.x, pt.y, 12);
            if (handle) {
              state.drag = {
                mode: 'resize',
                layerId: selected.id,
                handleId: handle.id,
                workingLayers: JSON.parse(JSON.stringify(snap.layers))
              };
              return;
            }
          }

          const hit = hitTestLayer(snap.layers, pt.x, pt.y, 10);
          state.selectedLayerId = hit ? hit.id : null;
          if (hit) {
            state.drag = {
              mode: 'move',
              layerId: hit.id,
              startPt: pt,
              origLayer: JSON.parse(JSON.stringify(hit)),
              workingLayers: JSON.parse(JSON.stringify(snap.layers))
            };
          } else {
            state.drag = null;
          }
          renderDisplay();
          renderLayersList();
          renderToolControls();
          return;
        }

        // Create redaction, brush, highlight, arrow, or crop box
        state.drag = {
          mode: 'create',
          startPt: pt,
          preview:
            state.activeTool === 'brush'
              ? { points: [{ x: Math.round(pt.x), y: Math.round(pt.y) }] }
              : null
        };
        updateLoupe(pt.x, pt.y);
      });

      displayCanvas.addEventListener('pointerleave', () => {
        if (state.snapPreview) {
          state.snapPreview = null;
          renderDisplay();
        }
      });

      displayCanvas.addEventListener('pointermove', (e) => {
        const snap = currentSnapshot();
        if (!snap.sourceCanvas) return;
        const pt = clientToImageCoords(e.clientX, e.clientY);
        $('status-cursor-coords').textContent = `${Math.round(pt.x)}, ${Math.round(pt.y)} px`;

        if (!state.drag) {
          if (state.activeTool === 'snap' && !state.compareMode) {
            const imgData = getSourceImageData(snap.sourceCanvas);
            state.snapPreview = findSmartSnapRect(
              imgData.data,
              snap.sourceCanvas.width,
              snap.sourceCanvas.height,
              pt.x,
              pt.y
            );
            renderDisplay();
          }
          return;
        }

        if (state.drag.mode === 'move') {
          const dx = pt.x - state.drag.startPt.x;
          const dy = pt.y - state.drag.startPt.y;
          const idx = state.drag.workingLayers.findIndex((l) => l.id === state.drag.layerId);
          if (idx >= 0) {
            state.drag.workingLayers[idx] = nudgeLayer(
              state.drag.origLayer,
              dx,
              dy,
              snap.sourceCanvas.width,
              snap.sourceCanvas.height
            );
          }
          // Live preview without committing history until pointerup
          const sanitized = renderSanitizedImage(snap.sourceCanvas, state.drag.workingLayers, state.exportSettings.watermark);
          const finalCanvas = renderStudioFrame(sanitized, state.frame);
          state.lastSanitizedCanvas = sanitized;
          state.lastFinalCanvas = finalCanvas;
          displayCanvas.width = finalCanvas.width;
          displayCanvas.height = finalCanvas.height;
          displayCtx.drawImage(finalCanvas, 0, 0);
          drawOverlayGuides(displayCtx, { sourceCanvas: snap.sourceCanvas, layers: state.drag.workingLayers }, getFrameOffsets());
          return;
        }

        if (state.drag.mode === 'resize') {
          const idx = state.drag.workingLayers.findIndex((l) => l.id === state.drag.layerId);
          if (idx >= 0) {
            state.drag.workingLayers[idx] = applyHandleDrag(
              state.drag.workingLayers[idx],
              state.drag.handleId,
              pt.x,
              pt.y,
              snap.sourceCanvas.width,
              snap.sourceCanvas.height
            );
            const sanitized = renderSanitizedImage(snap.sourceCanvas, state.drag.workingLayers, state.exportSettings.watermark);
            const finalCanvas = renderStudioFrame(sanitized, state.frame);
            state.lastSanitizedCanvas = sanitized;
            state.lastFinalCanvas = finalCanvas;
            displayCanvas.width = finalCanvas.width;
            displayCanvas.height = finalCanvas.height;
            displayCtx.drawImage(finalCanvas, 0, 0);
            drawOverlayGuides(displayCtx, { sourceCanvas: snap.sourceCanvas, layers: state.drag.workingLayers }, getFrameOffsets());
          }
          return;
        }

        if (state.drag.mode === 'create') {
          updateLoupe(pt.x, pt.y);
          if (state.activeTool === 'brush') {
            const pts = state.drag.preview.points;
            const last = pts[pts.length - 1];
            if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 3) {
              pts.push({ x: Math.round(pt.x), y: Math.round(pt.y) });
            }
          } else if (state.activeTool === 'arrow') {
            state.drag.preview = {
              x1: Math.round(state.drag.startPt.x),
              y1: Math.round(state.drag.startPt.y),
              x2: Math.round(pt.x),
              y2: Math.round(pt.y)
            };
          } else {
            const box = clampRect(
              normalizeRect(state.drag.startPt.x, state.drag.startPt.y, pt.x, pt.y),
              snap.sourceCanvas.width,
              snap.sourceCanvas.height
            );
            state.drag.preview = box;
            if (state.activeTool === 'crop') {
              state.cropDraft = box;
            }
          }
          renderDisplay();
        }
      });

      function finishDrag() {
        hideLoupe();
        if (!state.drag) return;
        const drag = state.drag;
        state.drag = null;
        const snap = currentSnapshot();
        if (!snap.sourceCanvas) return;

        if (drag.mode === 'move' || drag.mode === 'resize') {
          state.history.push({ sourceCanvas: snap.sourceCanvas, layers: drag.workingLayers });
          renderDisplay();
          renderLayersList();
          return;
        }

        if (drag.mode === 'create' && drag.preview) {
          const p = drag.preview;
          if (state.activeTool === 'crop') {
            if (p.width < 12 || p.height < 12) {
              state.cropDraft = null;
            }
            renderDisplay();
            return;
          }

          if (state.activeTool === 'brush' && Array.isArray(p.points)) {
            const id = state.nextId++;
            const layer = {
              id,
              type: 'brush',
              mode: state.toolSettings.brushMode,
              radius: state.toolSettings.brushRadius,
              blockSize: state.toolSettings.blockSize,
              blurRadius: state.toolSettings.blurRadius,
              cellSize: 4,
              color: state.toolSettings.solidColor,
              points: p.points
            };
            mutateLayers((next) => next.push(layer));
            state.selectedLayerId = id;
            renderLayersList();
            renderToolControls();
            return;
          }

          if (state.activeTool === 'arrow') {
            if (Math.hypot(p.x2 - p.x1, p.y2 - p.y1) >= 12) {
              const id = state.nextId++;
              mutateLayers((next) => {
                next.push({
                  id,
                  type: 'arrow',
                  x1: p.x1,
                  y1: p.y1,
                  x2: p.x2,
                  y2: p.y2,
                  strokeWidth: state.toolSettings.strokeWidth,
                  color: state.toolSettings.calloutColor === '#000000' ? '#f43f5e' : state.toolSettings.calloutColor
                });
              });
              state.selectedLayerId = id;
              renderLayersList();
            } else {
              renderDisplay();
            }
            return;
          }

          if (p.width >= 6 && p.height >= 6) {
            const layer = buildBoxLayer(state.activeTool, p);
            mutateLayers((next) => next.push(layer));
            state.selectedLayerId = layer.id;
            renderLayersList();
            renderToolControls();
          } else {
            renderDisplay();
          }
        }
      }

      displayCanvas.addEventListener('pointerup', finishDrag);
      displayCanvas.addEventListener('pointercancel', finishDrag);

      // Compare curtain drag
      const divider = $('compare-divider');
      let draggingCompare = false;
      divider.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        draggingCompare = true;
        divider.setPointerCapture(e.pointerId);
      });
      divider.addEventListener('pointermove', (e) => {
        if (!draggingCompare) return;
        const rect = displayCanvas.getBoundingClientRect();
        const ratio = Math.max(0.04, Math.min(0.96, (e.clientX - rect.left) / rect.width));
        state.compareRatio = ratio;
        $('compare-original-clip').style.width = `${ratio * 100}%`;
        divider.style.left = `${ratio * 100}%`;
      });
      divider.addEventListener('pointerup', () => {
        draggingCompare = false;
      });
    }

    function runAutoScan() {
      const snap = currentSnapshot();
      if (!snap.sourceCanvas) {
        showToast('Load a screenshot or photo in Redact Studio first.', 'warn');
        return;
      }
      const imgData = getSourceImageData(snap.sourceCanvas);
      const qrCands = detectQrFinderCandidates(imgData.data, snap.sourceCanvas.width, snap.sourceCanvas.height);
      const barcodeCands = detectBarcodeCandidates(imgData.data, snap.sourceCanvas.width, snap.sourceCanvas.height);
      const textCands = scanTextRowCandidates(imgData.data, snap.sourceCanvas.width, snap.sourceCanvas.height, {
        maxResults: 14
      });
      state.scanCandidates = [...qrCands, ...barcodeCands, ...textCands];
      setActiveTab('forensics');
      renderScanCandidatesCard();
      renderDisplay();
      if (state.scanCandidates.length > 0) {
        showToast(
          `Heuristic scan flagged ${qrCands.length} QR, ${barcodeCands.length} barcode & ${textCands.length} possible text region(s) — verify visually`,
          'warn'
        );
      } else {
        showToast('Heuristic scan found 0 QR codes, barcodes, or high-contrast possible text lines', 'success');
      }
    }

    function bindUiControls() {
      // Mode tabs
      $('mode-editor-btn').addEventListener('click', () => setMode('editor'));
      $('mode-vault-btn').addEventListener('click', () => setMode('vault'));
      if ($('mode-dlp-btn')) $('mode-dlp-btn').addEventListener('click', () => setMode('dlp'));
      $('mode-batch-btn').addEventListener('click', () => setMode('batch'));
      $('btn-open-batch-from-vault').addEventListener('click', () => setMode('batch'));
      $('btn-cmd-palette').addEventListener('click', () => {
        if (commandPalette) commandPalette.open();
      });
      if ($('btn-open-crypto')) {
        $('btn-open-crypto').addEventListener('click', () => {
          if (cryptoModal) cryptoModal.open('encrypt');
        });
      }
      if ($('btn-toggle-grid')) {
        $('btn-toggle-grid').addEventListener('click', () => {
          state.showGrid = !state.showGrid;
          $('btn-toggle-grid').classList.toggle('active', state.showGrid);
          renderDisplay();
        });
      }

      // Inspector tabs
      document.querySelectorAll('.inspector-tab').forEach((btn) => {
        btn.addEventListener('click', () => setActiveTab(btn.dataset.tab));
      });

      // Tool rail
      document.querySelectorAll('.tool-btn[data-tool]').forEach((btn) => {
        btn.addEventListener('click', () => setActiveTool(btn.dataset.tool));
      });

      // Zoom buttons
      $('btn-zoom-in').addEventListener('click', () => {
        state.autoFit = false;
        state.zoom = Math.min(4, Number((state.zoom + 0.15).toFixed(2)));
        applyZoomDimensions();
      });
      $('btn-zoom-out').addEventListener('click', () => {
        state.autoFit = false;
        state.zoom = Math.max(0.12, Number((state.zoom - 0.15).toFixed(2)));
        applyZoomDimensions();
      });
      $('btn-zoom-fit').addEventListener('click', fitToViewport);

      // Wheel zoom on viewport
      $('viewport-stage').addEventListener(
        'wheel',
        (e) => {
          if (!currentSnapshot().sourceCanvas) return;
          e.preventDefault();
          const delta = e.deltaY < 0 ? 0.1 : -0.1;
          state.autoFit = false;
          state.zoom = Math.max(0.12, Math.min(4, Number((state.zoom + delta).toFixed(2))));
          applyZoomDimensions();
        },
        { passive: false }
      );

      // Auto-refit canvas cleanly on viewport resize
      if (typeof ResizeObserver !== 'undefined') {
        const ro = new ResizeObserver(() => {
          if (state.mode === 'editor' && state.autoFit && currentSnapshot().sourceCanvas) {
            fitToViewport();
          }
        });
        ro.observe($('viewport-stage'));
      }

      // File open controls
      $('btn-open-single').addEventListener('click', () => $('file-input-single').click());
      $('btn-replace-image').addEventListener('click', () => $('file-input-single').click());
      $('file-input-single').addEventListener('change', (e) => {
        if (e.target.files.length) loadFilesFromInput(e.target.files, false);
        e.target.value = '';
      });

      if ($('btn-fast-scrub') && $('file-input-fast-scrub')) {
        $('btn-fast-scrub').addEventListener('click', () => $('file-input-fast-scrub').click());
        $('file-input-fast-scrub').addEventListener('change', async (e) => {
          const f = e.target.files && e.target.files[0];
          if (f && exportController) await exportController.fastScrubFile(f);
          e.target.value = '';
        });
      }

      if ($('btn-dismiss-tour') && $('tour-banner')) {
        $('btn-dismiss-tour').addEventListener('click', () => {
          $('tour-banner').classList.add('hidden');
          if (savePrefs) savePrefs({ tourDismissed: true });
        });
      }

      if ($('btn-theme-toggle')) {
        $('btn-theme-toggle').addEventListener('click', () => {
          const order = ['dark', 'light', 'auto'];
          const next = order[(order.indexOf(currentThemePref) + 1) % order.length];
          if (savePrefs) savePrefs({ theme: next });
          applyTheme(next);
          showToast(`Theme switched to ${next} (local only)`, 'info');
        });
      }

      if ($('btn-kbd-add-box')) {
        $('btn-kbd-add-box').addEventListener('click', insertCenteredKeyboardBox);
      }
      if ($('btn-detect-faces')) {
        $('btn-detect-faces').addEventListener('click', runFaceDetect);
      }

      if ($('btn-footer-trust') && $('trust-modal')) {
        $('btn-footer-trust').addEventListener('click', () => $('trust-modal').classList.remove('hidden'));
      }
      if ($('btn-close-trust') && $('trust-modal')) {
        $('btn-close-trust').addEventListener('click', () => $('trust-modal').classList.add('hidden'));
      }
      if ($('btn-trust-done') && $('trust-modal')) {
        $('btn-trust-done').addEventListener('click', () => $('trust-modal').classList.add('hidden'));
      }
      if ($('trust-modal')) {
        $('trust-modal').addEventListener('click', (e) => {
          if (e.target === $('trust-modal')) $('trust-modal').classList.add('hidden');
        });
      }

      $('btn-batch-add').addEventListener('click', () => $('file-input-batch').click());
      $('file-input-batch').addEventListener('change', (e) => {
        if (e.target.files.length) loadFilesFromInput(e.target.files, true);
        e.target.value = '';
      });

      // Demo buttons
      $('btn-demo-screenshot').addEventListener('click', async () => {
        const sample = await createDemoScreenshotSample();
        await loadSingleImageBytes(sample.name, sample.mime, sample.bytes);
      });
      $('btn-demo-photo').addEventListener('click', async () => {
        const sample = await createDemoGpsPhotoSample();
        await loadSingleImageBytes(sample.name, sample.mime, sample.bytes);
      });

      // Header undo/redo/compare/shortcuts/export
      $('btn-undo').addEventListener('click', () => {
        if (state.history && state.history.undo()) {
          state.selectedLayerId = null;
          renderDisplay();
          renderLayersList();
          renderToolControls();
        }
      });
      $('btn-redo').addEventListener('click', () => {
        if (state.history && state.history.redo()) {
          state.selectedLayerId = null;
          renderDisplay();
          renderLayersList();
          renderToolControls();
        }
      });
      $('btn-compare').addEventListener('click', () => {
        if (state.activeTool === 'crop') setActiveTool('select');
        state.compareMode = !state.compareMode;
        if (!state.compareMode && state.compareStyle === 'steg') {
          state.lsbPlaneMode = 'off';
          renderStegCard();
        }
        renderDisplay();
      });
      $('btn-compare-curtain').addEventListener('click', () => {
        state.compareStyle = 'curtain';
        state.lsbPlaneMode = 'off';
        renderStegCard();
        renderDisplay();
      });
      $('btn-compare-diff').addEventListener('click', () => {
        state.compareStyle = 'diff';
        state.lsbPlaneMode = 'off';
        renderStegCard();
        renderDisplay();
      });
      $('btn-compare-steg').addEventListener('click', () => {
        state.compareStyle = 'steg';
        if (state.lsbPlaneMode === 'off') state.lsbPlaneMode = 'all';
        renderStegCard();
        renderDisplay();
      });
      if ($('btn-compare-ela')) {
        $('btn-compare-ela').addEventListener('click', () => {
          state.compareStyle = 'ela';
          state.lsbPlaneMode = 'off';
          renderStegCard();
          renderDisplay();
        });
      }
      $('btn-header-export').addEventListener('click', () => runExportAudit(true));
      $('btn-panic-wipe').addEventListener('click', panicWipe);

      $('btn-shortcuts').addEventListener('click', () => $('shortcuts-modal').classList.remove('hidden'));
      $('btn-close-shortcuts').addEventListener('click', () => $('shortcuts-modal').classList.add('hidden'));
      $('shortcuts-modal').addEventListener('click', (e) => {
        if (e.target === $('shortcuts-modal')) $('shortcuts-modal').classList.add('hidden');
      });

      $('btn-view-xmp').addEventListener('click', () => {
        if (!state.metadataReport || !state.metadataReport.rawXmp) return;
        $('xmp-raw-pre').textContent = state.metadataReport.rawXmp;
        $('xmp-modal').classList.remove('hidden');
      });
      $('btn-close-xmp').addEventListener('click', () => $('xmp-modal').classList.add('hidden'));
      $('xmp-modal').addEventListener('click', (e) => {
        if (e.target === $('xmp-modal')) $('xmp-modal').classList.add('hidden');
      });

      // Crop apply/cancel
      $('btn-crop-apply').addEventListener('click', () => {
        const snap = currentSnapshot();
        if (!snap.sourceCanvas || !state.cropDraft || state.cropDraft.width < 12 || state.cropDraft.height < 12) {
          showToast('Drag a crop box on the image first.', 'warn');
          return;
        }
        const crop = clampRect(state.cropDraft, snap.sourceCanvas.width, snap.sourceCanvas.height);
        const cropped = document.createElement('canvas');
        cropped.width = crop.width;
        cropped.height = crop.height;
        cropped.getContext('2d').drawImage(snap.sourceCanvas, crop.x, crop.y, crop.width, crop.height, 0, 0, crop.width, crop.height);

        const remapped = remapLayersForCrop(snap.layers, crop);
        state.history.push({ sourceCanvas: cropped, layers: remapped });
        state.cropDraft = null;
        state.selectedLayerId = null;
        setActiveTool('select');
        fitToViewport();
        renderLayersList();
        showToast(`Cropped to ${crop.width}×${crop.height} px`, 'success');
      });
      $('btn-crop-cancel').addEventListener('click', () => {
        state.cropDraft = null;
        setActiveTool('select');
      });

      // Forensics lossless scrub & clear layers
      $('btn-lossless-scrub').addEventListener('click', () => {
        if (!state.rawBytes) return;
        const result = scrubImageMetadata(state.rawBytes, { preserveColorProfile: true });
        state.losslessScrubResult = result;
        renderForensicsPanel();
        const ext = result.format === 'png' ? 'png' : result.format === 'webp' ? 'webp' : result.format === 'gif' ? 'gif' : 'jpg';
        const outName = `${(state.fileName || 'image').replace(/\.[^.]+$/, '')}-scrubbed.${ext}`;
        downloadBytes(result.bytes, outName, `image/${ext === 'jpg' ? 'jpeg' : ext}`);
        showToast(`Lossless scrub complete: ${result.removedCount} tags removed`, 'success');
      });

      $('btn-send-to-vault').addEventListener('click', async () => {
        if (!state.rawBytes || !vaultView) return;
        const mimeMap = {
          png: 'image/png',
          webp: 'image/webp',
          gif: 'image/gif',
          bmp: 'image/bmp',
          tiff: 'image/tiff',
          heic: 'image/heic',
          avif: 'image/avif'
        };
        const mime = mimeMap[state.rawFormat] || 'image/jpeg';
        setMode('vault');
        await vaultView.inspectBytes(state.fileName || 'image', mime, state.rawBytes);
      });

      $('btn-auto-scan').addEventListener('click', runAutoScan);
      $('btn-accept-all-scans').addEventListener('click', () => {
        if (!state.scanCandidates.length) return;
        const cands = state.scanCandidates.slice();
        mutateLayers((next) => {
          cands.forEach((cand) => {
            next.push(buildBoxLayer(cand.kind === 'qr' ? 'noise' : state.toolSettings.snapMode, cand));
          });
        });
        state.scanCandidates = [];
        renderScanCandidatesCard();
        renderDisplay();
        showToast(`Redacted ${cands.length} auto-detected region${cands.length === 1 ? '' : 's'}`, 'success');
      });
      $('btn-dismiss-scans').addEventListener('click', () => {
        state.scanCandidates = [];
        renderScanCandidatesCard();
        renderDisplay();
      });

      document.querySelectorAll('#steg-plane-segmented .seg-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.lsbPlaneMode = btn.dataset.stegPlane;
          if (state.lsbPlaneMode === 'off' && state.compareStyle === 'steg') {
            state.compareStyle = 'curtain';
          }
          renderStegCard();
          renderDisplay();
        });
      });
      if ($('select-bit-plane')) {
        $('select-bit-plane').addEventListener('change', (e) => {
          state.bitPlaneIndex = Number(e.target.value) || 0;
          if (state.lsbPlaneMode === 'off') state.lsbPlaneMode = 'all';
          renderStegCard();
          renderDisplay();
        });
      }

      $('btn-save-template').addEventListener('click', () => {
        const snap = currentSnapshot();
        if (!snap.sourceCanvas || !snap.layers.length) {
          showToast('Add at least one redaction or annotation layer first.', 'warn');
          return;
        }
        const tpl = serializeRedactionTemplate(snap.layers, snap.sourceCanvas.width, snap.sourceCanvas.height);
        const jsonBytes = new TextEncoder().encode(JSON.stringify(tpl, null, 2));
        const base = (state.fileName || 'nulltrace').replace(/\.[^.]+$/, '');
        downloadBytes(jsonBytes, `${base}-redaction-template.json`, 'application/json');
        showToast(`Saved ${tpl.items.length}-layer redaction template (.json)`, 'success');
      });
      $('btn-load-template').addEventListener('click', () => {
        if (!currentSnapshot().sourceCanvas) {
          showToast('Load a target image first before applying a template.', 'warn');
          return;
        }
        $('file-input-template').click();
      });
      $('file-input-template').addEventListener('change', async (e) => {
        const f = e.target.files && e.target.files[0];
        e.target.value = '';
        if (!f) return;
        try {
          const snap = currentSnapshot();
          if (!snap.sourceCanvas) throw new Error('Load a target image first.');
          const text = await f.text();
          const tpl = JSON.parse(text);
          const applied = applyRedactionTemplate(tpl, snap.sourceCanvas.width, snap.sourceCanvas.height, state.nextId);
          if (!applied.length) throw new Error('Template contains 0 valid layers.');
          state.nextId += applied.length;
          mutateLayers((next) => {
            applied.forEach((l) => next.push(l));
          });
          renderLayersList();
          renderToolControls();
          showToast(`Applied ${applied.length} template layer${applied.length === 1 ? '' : 's'}`, 'success');
        } catch (err) {
          showToast(err.message || 'Invalid template JSON file', 'error');
        }
      });

      $('btn-clear-layers').addEventListener('click', () => {
        if (!currentSnapshot().layers.length) return;
        state.selectedLayerId = null;
        mutateLayers((next) => {
          next.length = 0;
        });
      });

      // Quick Studio Presets
      function syncExportFormatUi() {
        document.querySelectorAll('#format-segmented .seg-btn').forEach((b) => {
          b.classList.toggle('active', b.dataset.format === state.exportSettings.mime);
        });
        $('ctrl-export-quality').classList.toggle('hidden', state.exportSettings.mime === 'image/png');
      }

      $('preset-bug-report').addEventListener('click', () => {
        state.frame.enabled = true;
        state.frame.backdrop = 'obsidian';
        state.frame.windowBar = true;
        state.exportSettings.watermark.enabled = false;
        $('toggle-watermark').checked = false;
        $('watermark-controls').classList.add('hidden');
        state.exportSettings.mime = 'image/png';
        syncExportFormatUi();
        setActiveTool('snap');
        renderFrameControls();
        renderDisplay();
        showToast('Applied Bug Report preset (Studio Frame + Magic Line Snap)', 'info');
      });
      $('preset-strict-secret').addEventListener('click', () => {
        state.frame.enabled = false;
        state.exportSettings.watermark.enabled = false;
        $('toggle-watermark').checked = false;
        $('watermark-controls').classList.add('hidden');
        state.exportSettings.mime = 'image/png';
        syncExportFormatUi();
        setActiveTool('noise');
        renderFrameControls();
        renderDisplay();
        showToast('Applied Strict Secret preset (Crypto Noise + Raw PNG)', 'info');
      });
      $('preset-social-clean').addEventListener('click', () => {
        state.frame.enabled = false;
        state.exportSettings.watermark.enabled = true;
        $('toggle-watermark').checked = true;
        $('watermark-controls').classList.remove('hidden');
        renderFrameControls();
        renderDisplay();
        showToast('Applied Confidential Watermark preset', 'info');
      });

      // Snap, Brush & Text settings
      document.querySelectorAll('#snap-mode-segmented .seg-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.toolSettings.snapMode = btn.dataset.snapMode;
          if (savePrefs) savePrefs({ snapMode: state.toolSettings.snapMode });
          renderToolControls();
        });
      });

      document.querySelectorAll('#brush-mode-segmented .seg-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.toolSettings.brushMode = btn.dataset.brushMode;
          const selected = currentSnapshot().layers.find((l) => l.id === state.selectedLayerId);
          if (selected && (selected.type === 'brush' || selected.type === 'ellipse')) {
            mutateLayers((next) => {
              const target = next.find((l) => l.id === selected.id);
              if (target) target.mode = btn.dataset.brushMode;
            });
          } else {
            renderToolControls();
          }
        });
      });

      $('range-brush-radius').addEventListener('input', (e) => {
        const val = Number(e.target.value);
        state.toolSettings.brushRadius = val;
        $('val-brush-radius').textContent = `${val} px`;
        const selected = currentSnapshot().layers.find((l) => l.id === state.selectedLayerId);
        if (selected && selected.type === 'brush') {
          mutateLayers((next) => {
            const target = next.find((l) => l.id === selected.id);
            if (target) target.radius = val;
          });
        }
      });

      $('input-text-callout').addEventListener('input', (e) => {
        state.toolSettings.textLabel = e.target.value;
        const selected = currentSnapshot().layers.find((l) => l.id === state.selectedLayerId);
        if (selected && selected.type === 'text') {
          mutateLayers((next) => {
            const target = next.find((l) => l.id === selected.id);
            if (target) target.text = e.target.value || 'Note';
          });
        }
      });

      $('range-text-size').addEventListener('input', (e) => {
        const val = Number(e.target.value);
        state.toolSettings.textSize = val;
        $('val-text-size').textContent = `${val} px`;
        const selected = currentSnapshot().layers.find((l) => l.id === state.selectedLayerId);
        if (selected && selected.type === 'text') {
          mutateLayers((next) => {
            const target = next.find((l) => l.id === selected.id);
            if (target) target.fontSize = val;
          });
        }
      });

      // Tool settings sliders
      $('range-block-size').addEventListener('input', (e) => {
        const val = Number(e.target.value);
        state.toolSettings.blockSize = val;
        $('val-block-size').textContent = `${val} px`;
        const selected = currentSnapshot().layers.find((l) => l.id === state.selectedLayerId);
        if (selected && (selected.type === 'pixelate' || selected.type === 'brush' || selected.type === 'ellipse')) {
          mutateLayers((next) => {
            const target = next.find((l) => l.id === selected.id);
            if (target) target.blockSize = val;
          });
        }
      });

      $('range-blur-radius').addEventListener('input', (e) => {
        const val = Number(e.target.value);
        state.toolSettings.blurRadius = val;
        $('val-blur-radius').textContent = `${val} px`;
        const selected = currentSnapshot().layers.find((l) => l.id === state.selectedLayerId);
        if (selected && (selected.type === 'blur' || selected.type === 'brush' || selected.type === 'ellipse')) {
          mutateLayers((next) => {
            const target = next.find((l) => l.id === selected.id);
            if (target) target.blurRadius = val;
          });
        }
      });

      $('range-stroke-width').addEventListener('input', (e) => {
        const val = Number(e.target.value);
        state.toolSettings.strokeWidth = val;
        $('val-stroke-width').textContent = `${val} px`;
        const selected = currentSnapshot().layers.find((l) => l.id === state.selectedLayerId);
        if (selected && (selected.type === 'arrow' || selected.type === 'highlight')) {
          mutateLayers((next) => {
            const target = next.find((l) => l.id === selected.id);
            if (target) target.strokeWidth = val;
          });
        }
      });

      // Studio frame controls
      $('toggle-frame').addEventListener('change', (e) => {
        state.frame.enabled = e.target.checked;
        renderFrameControls();
        renderDisplay();
        fitToViewport();
      });
      $('range-frame-padding').addEventListener('input', (e) => {
        state.frame.padding = Number(e.target.value);
        renderFrameControls();
        renderDisplay();
      });
      $('range-frame-radius').addEventListener('input', (e) => {
        state.frame.radius = Number(e.target.value);
        renderFrameControls();
        renderDisplay();
      });
      $('toggle-frame-bar').addEventListener('change', (e) => {
        state.frame.windowBar = e.target.checked;
        renderDisplay();
      });

      // Export tab controls
      document.querySelectorAll('#format-segmented .seg-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.exportSettings.mime = btn.dataset.format;
          if (savePrefs) savePrefs({ exportMime: state.exportSettings.mime });
          document.querySelectorAll('#format-segmented .seg-btn').forEach((b) => {
            b.classList.toggle('active', b === btn);
          });
          $('ctrl-export-quality').classList.toggle('hidden', state.exportSettings.mime === 'image/png');
        });
      });

      $('range-export-quality').addEventListener('input', (e) => {
        const pct = Number(e.target.value);
        state.exportSettings.quality = pct / 100;
        $('val-export-quality').textContent = `${pct}%`;
        if (savePrefs) savePrefs({ exportQuality: state.exportSettings.quality });
      });
      $('select-target-size').addEventListener('change', (e) => {
        state.exportSettings.maxBytes = Number(e.target.value) || 0;
      });
      if ($('select-export-maxdim')) {
        $('select-export-maxdim').addEventListener('change', (e) => {
          state.exportSettings.maxDim = Number(e.target.value) || 0;
        });
      }
      if ($('toggle-lsb-wash')) {
        $('toggle-lsb-wash').addEventListener('change', (e) => {
          state.exportSettings.lsbWash = e.target.checked;
        });
      }

      $('toggle-watermark').addEventListener('change', (e) => {
        state.exportSettings.watermark.enabled = e.target.checked;
        $('watermark-controls').classList.toggle('hidden', !e.target.checked);
        renderDisplay();
      });
      $('input-watermark-text').addEventListener('input', (e) => {
        state.exportSettings.watermark.text = e.target.value;
        renderDisplay();
      });
      $('select-watermark-mode').addEventListener('change', (e) => {
        state.exportSettings.watermark.mode = e.target.value;
        renderDisplay();
      });
      $('range-watermark-opacity').addEventListener('input', (e) => {
        const pct = Number(e.target.value);
        state.exportSettings.watermark.opacity = pct / 100;
        $('val-watermark-opacity').textContent = `${pct}%`;
        renderDisplay();
      });

      $('btn-export-download').addEventListener('click', () => runExportAudit(true));
      $('btn-export-verify').addEventListener('click', () => runExportAudit(false));
      $('btn-export-copy').addEventListener('click', copyCleanPngToClipboard);
      $('btn-export-base64').addEventListener('click', copyBase64DataUri);
      $('btn-export-cert').addEventListener('click', downloadAuditCertificate);
      $('btn-export-html').addEventListener('click', downloadHtmlForensicReport);
      $('btn-export-md').addEventListener('click', copyMarkdownSummary);
      if ($('btn-export-encrypt')) {
        $('btn-export-encrypt').addEventListener('click', () => {
          if (cryptoModal) cryptoModal.open('encrypt');
        });
      }

      // Global & viewport drag & drop
      const stage = $('viewport-stage');
      const batchZone = $('batch-dropzone');

      function wireDropTarget(el, forceBatch) {
        el.addEventListener('dragover', (e) => {
          e.preventDefault();
          el.classList.add('drag-over');
        });
        el.addEventListener('dragleave', () => {
          el.classList.remove('drag-over');
        });
        el.addEventListener('drop', (e) => {
          e.preventDefault();
          el.classList.remove('drag-over');
          if (e.dataTransfer && e.dataTransfer.files.length) {
            loadFilesFromInput(e.dataTransfer.files, forceBatch);
          }
        });
      }
      wireDropTarget(stage, false);
      wireDropTarget(batchZone, true);

      document.body.addEventListener('dragover', (e) => {
        if (e.defaultPrevented) return;
        if (e.dataTransfer && e.dataTransfer.types && Array.from(e.dataTransfer.types).includes('Files')) {
          e.preventDefault();
        }
      });
      document.body.addEventListener('drop', (e) => {
        if (e.defaultPrevented) return;
        if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
          e.preventDefault();
          loadFilesFromInput(e.dataTransfer.files, state.mode === 'batch');
        }
      });

      // Global clipboard paste
      window.addEventListener('paste', async (e) => {
        const items = e.clipboardData && e.clipboardData.items;
        if (!items) return;
        for (const item of items) {
          if (item.type.startsWith('image/')) {
            const file = item.getAsFile();
            if (file) {
              const bytes = new Uint8Array(await file.arrayBuffer());
              await loadSingleImageBytes(`clipboard-${Date.now()}.png`, file.type, bytes);
              break;
            }
          }
        }
      });

      // Keyboard shortcuts
      window.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
          e.preventDefault();
          if (commandPalette) {
            if (commandPalette.isOpen()) commandPalette.close();
            else commandPalette.open();
          }
          return;
        }

        const tag = (e.target && e.target.tagName) || '';
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
          e.preventDefault();
          if (e.shiftKey) $('btn-redo').click();
          else $('btn-undo').click();
          return;
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
          e.preventDefault();
          $('btn-redo').click();
          return;
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd' && state.selectedLayerId) {
          e.preventDefault();
          duplicateLayerById(state.selectedLayerId);
          return;
        }
        if (e.key === '?' ) {
          $('shortcuts-modal').classList.toggle('hidden');
          return;
        }
        if (e.key === 'Escape') {
          if (e.shiftKey) {
            panicWipe();
            return;
          }
          if (commandPalette && commandPalette.isOpen()) {
            commandPalette.close();
            return;
          }
          $('shortcuts-modal').classList.add('hidden');
          $('xmp-modal').classList.add('hidden');
          if ($('trust-modal')) $('trust-modal').classList.add('hidden');
          if (cryptoModal && cryptoModal.isOpen()) {
            cryptoModal.close();
            return;
          }
          state.selectedLayerId = null;
          state.cropDraft = null;
          state.snapPreview = null;
          renderDisplay();
          renderLayersList();
          return;
        }
        if ((e.key === 'Delete' || e.key === 'Backspace') && state.selectedLayerId) {
          e.preventDefault();
          deleteLayerById(state.selectedLayerId);
          return;
        }
        if (state.selectedLayerId && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
          const snap = currentSnapshot();
          if (snap.sourceCanvas) {
            e.preventDefault();
            const step = e.shiftKey ? 10 : 1;
            const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
            const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
            mutateLayers((next) => {
              const idx = next.findIndex((l) => l.id === state.selectedLayerId);
              if (idx >= 0) next[idx] = nudgeLayer(next[idx], dx, dy, snap.sourceCanvas.width, snap.sourceCanvas.height);
            });
            return;
          }
        }

        const keyMap = {
          v: 'select',
          l: 'snap',
          p: 'pixelate',
          b: 'solid',
          n: 'noise',
          f: 'brush',
          o: 'ellipse',
          g: 'blur',
          h: 'highlight',
          k: 'spotlight',
          i: 'eyedropper',
          a: 'arrow',
          t: 'text',
          s: 'step',
          c: 'crop'
        };
        const tool = keyMap[e.key.toLowerCase()];
        if (tool) {
          setActiveTool(tool);
        } else if (e.key.toLowerCase() === 'm') {
          insertCenteredKeyboardBox();
        } else if (e.key === '#') {
          if ($('btn-toggle-grid')) $('btn-toggle-grid').click();
        } else if (e.key === '0') {
          fitToViewport();
        } else if (e.key === '=' || e.key === '+') {
          $('btn-zoom-in').click();
        } else if (e.key === '-') {
          $('btn-zoom-out').click();
        }
      });
    }

    function getPaletteCommands() {
      const hasImage = Boolean(currentSnapshot().sourceCanvas);
      return [
        { title: 'Switch to Redact Studio', category: 'View', shortcut: 'Editor', action: () => setMode('editor') },
        { title: 'Switch to Doc & Media Vault', category: 'View', shortcut: 'Vault', action: () => setMode('vault') },
        { title: 'Switch to Secrets, PII & CSV Sanitizer', category: 'View', shortcut: 'DLP', action: () => setMode('dlp') },
        { title: 'Switch to Multi-Format Batch Scrub', category: 'View', shortcut: 'Batch', action: () => setMode('batch') },
        { title: 'Switch Color Theme (Dark / Light / Auto)', category: 'View', keywords: 'theme light dark', action: () => $('btn-theme-toggle') && $('btn-theme-toggle').click() },
        { title: 'Open Privacy Architecture & Honest Limits', category: 'Security', keywords: 'trust privacy limits csp', action: () => $('trust-modal') && $('trust-modal').classList.remove('hidden') },
        { title: 'Fast-Scrub Photo in 1 Click (Download Clean)', category: 'Security', keywords: 'exif fast scrub heic', action: () => $('file-input-fast-scrub') && $('file-input-fast-scrub').click() },
        { title: 'Place Redaction Box via Keyboard', category: 'Tools', shortcut: 'M', action: insertCenteredKeyboardBox, enabled: hasImage },
        { title: 'Detect Faces Locally (Browser FaceDetector)', category: 'Forensics', keywords: 'face blur mask', action: runFaceDetect, enabled: hasImage },
        { title: 'Open Zero-Knowledge AES-256 Vault (Encrypt / Decrypt)', category: 'Security', keywords: 'aes crypto lock password', action: () => cryptoModal && cryptoModal.open('encrypt') },
        { title: 'Heuristic Scan for QR, Barcodes & Possible Text Regions', category: 'Forensics', keywords: 'detect qr barcode token', action: runAutoScan, enabled: hasImage },
        {
          title: 'Inspect Active File in Binary Hex Vault',
          category: 'Forensics',
          keywords: 'hex binary bytes',
          action: async () => {
            setMode('vault');
            const mimeMap = { png: 'image/png', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp', tiff: 'image/tiff', heic: 'image/heic', avif: 'image/avif' };
            const mime = mimeMap[state.rawFormat] || 'image/jpeg';
            await vaultView.inspectBytes(state.fileName || 'image', mime, state.rawBytes);
          },
          enabled: Boolean(state.rawBytes)
        },
        { title: 'Toggle Bit-Plane Steganography Overlay', category: 'Forensics', keywords: 'steg lsb plane bit', action: () => { state.compareMode = true; state.compareStyle = 'steg'; if (state.lsbPlaneMode === 'off') state.lsbPlaneMode = 'all'; renderStegCard(); renderDisplay(); }, enabled: hasImage },
        { title: 'Toggle High-Pass ELA Forgery Map', category: 'Forensics', keywords: 'ela error level edge', action: () => { state.compareMode = true; state.compareStyle = 'ela'; state.lsbPlaneMode = 'off'; renderStegCard(); renderDisplay(); }, enabled: hasImage },
        { title: 'Lossless Binary Metadata Scrub', category: 'Forensics', keywords: 'exif strip', action: () => $('btn-lossless-scrub').click(), enabled: Boolean(state.rawBytes) },
        { title: 'Tool: Magic Line Snap', category: 'Tools', shortcut: 'L', action: () => { setMode('editor'); setActiveTool('snap'); } },
        { title: 'Tool: Block Pixelate', category: 'Tools', shortcut: 'P', action: () => { setMode('editor'); setActiveTool('pixelate'); } },
        { title: 'Tool: Crypto Noise', category: 'Tools', shortcut: 'N', action: () => { setMode('editor'); setActiveTool('noise'); } },
        { title: 'Tool: Freehand Brush', category: 'Tools', shortcut: 'F', action: () => { setMode('editor'); setActiveTool('brush'); } },
        { title: 'Tool: Ellipse Avatar / Face Mask', category: 'Tools', shortcut: 'O', action: () => { setMode('editor'); setActiveTool('ellipse'); } },
        { title: 'Tool: Darkroom Spotlight Focus', category: 'Tools', shortcut: 'K', action: () => { setMode('editor'); setActiveTool('spotlight'); } },
        { title: 'Tool: Color Eyedropper Picker', category: 'Tools', shortcut: 'I', action: () => { setMode('editor'); setActiveTool('eyedropper'); } },
        { title: 'Tool: Solid Blackout', category: 'Tools', shortcut: 'B', action: () => { setMode('editor'); setActiveTool('solid'); } },
        { title: 'Tool: Gaussian Blur', category: 'Tools', shortcut: 'G', action: () => { setMode('editor'); setActiveTool('blur'); } },
        { title: 'Tool: Crop Canvas', category: 'Tools', shortcut: 'C', action: () => { setMode('editor'); setActiveTool('crop'); } },
        { title: 'Toggle Rule-of-Thirds Alignment Grid', category: 'Tools', shortcut: '#', action: () => $('btn-toggle-grid') && $('btn-toggle-grid').click() },
        { title: 'Toggle Before / After Curtain', category: 'Compare', action: () => { state.compareMode = !state.compareMode; state.compareStyle = 'curtain'; renderDisplay(); }, enabled: hasImage },
        { title: 'Toggle Pixel Diff Heatmap', category: 'Compare', action: () => { state.compareMode = true; state.compareStyle = 'diff'; renderDisplay(); }, enabled: hasImage },
        { title: 'Download Sanitized Output Image', category: 'Export', action: () => runExportAudit(true), enabled: hasImage },
        { title: 'Export Standalone HTML Forensic Report', category: 'Export', action: downloadHtmlForensicReport, enabled: hasImage },
        { title: 'Copy Markdown Audit Summary', category: 'Export', action: copyMarkdownSummary, enabled: hasImage },
        { title: 'Download JSON Audit Certificate', category: 'Export', action: downloadAuditCertificate, enabled: hasImage },
        { title: 'Save Redaction Template (.json)', category: 'Template', action: () => $('btn-save-template').click(), enabled: hasImage },
        { title: 'Load Redaction Template (.json)', category: 'Template', action: () => $('btn-load-template').click(), enabled: hasImage },
        { title: 'Load Demo: Screenshot Leak (PNG + QR)', category: 'Demo', action: () => $('btn-demo-screenshot').click() },
        { title: 'Load Demo: GPS Photo (JPEG + XMP + EOF)', category: 'Demo', action: () => $('btn-demo-photo').click() },
        { title: 'Inspect Sample Word .DOCX (OOXML + GPS Photo)', category: 'Demo', action: async () => { setMode('vault'); const s = await Promise.resolve(createDemoDocxSample(buildSampleExifPayload())); await vaultView.inspectBytes(s.name, s.mime, s.bytes); } },
        { title: 'Inspect Sample iPhone .HEIC (ISO-BMFF + GPS)', category: 'Demo', action: async () => { setMode('vault'); const s = await Promise.resolve(createDemoHeicSample(buildSampleExifPayload())); await vaultView.inspectBytes(s.name, s.mime, s.bytes); } },
        { title: 'Inspect Sample SVG (XSS + Trackers)', category: 'Demo', action: async () => { setMode('vault'); const s = await Promise.resolve(createDemoSvgSample()); await vaultView.inspectBytes(s.name, s.mime, s.bytes); } },
        { title: 'Inspect Sample PDF (/Info + XMP)', category: 'Demo', action: async () => { setMode('vault'); const s = await Promise.resolve(createDemoPdfSample()); await vaultView.inspectBytes(s.name, s.mime, s.bytes); } },
        { title: 'Inspect Sample MP4 (GPS Atom)', category: 'Demo', action: async () => { setMode('vault'); const s = await Promise.resolve(createDemoMp4Sample()); await vaultView.inspectBytes(s.name, s.mime, s.bytes); } },
        { title: 'Inspect Sample WAV (1.5s PCM + Waveform)', category: 'Demo', action: async () => { setMode('vault'); const s = await Promise.resolve(createDemoWavSample()); await vaultView.inspectBytes(s.name, s.mime, s.bytes); } },
        { title: 'Scan Sample Secrets .ENV (JWT + AWS + Unicode)', category: 'Demo', action: () => { setMode('dlp'); $('btn-dlp-demo-text').click(); } },
        { title: 'Scan Sample HR CSV Dataset', category: 'Demo', action: () => { setMode('dlp'); $('btn-dlp-demo-csv').click(); } },
        { title: 'Panic Wipe All Memory Buffers', category: 'Security', shortcut: 'Shift+Esc', action: panicWipe }
      ];
    }

    function init() {
      exportController = createExportController({
        $,
        state,
        currentSnapshot,
        getSourceImageData,
        describeLayer,
        formatBytes,
        showToast,
        renderSanitizedImage,
        renderStudioFrame,
        applyLsbWashRgba,
        computeImageQualityMetrics,
        inspectImageMetadata,
        scrubImageMetadata,
        detectHeifFamilyFormat,
        inspectHeicMetadata,
        scrubHeicMetadata,
        isPdfBytes,
        scrubPdfMetadata,
        isSvgBytes,
        scrubSvgMetadata,
        isZipBytes,
        scrubZipOrOffice,
        detectMediaFormat,
        scrubMediaMetadata,
        sha256Hex,
        findNearestCities,
        generateMarkdownReport,
        generateForensicHtmlReport
      });
      batchView = createBatchView({
        $,
        state,
        formatBytes,
        showToast,
        makeSvgEl,
        downloadBytes,
        decodeBytesToCanvas,
        renderSanitizedImage,
        sha256Hex,
        createZipArchive,
        inspectImageMetadata,
        scrubImageMetadata,
        detectHeifFamilyFormat,
        inspectHeicMetadata,
        scrubHeicMetadata,
        isPdfBytes,
        inspectPdfMetadata,
        scrubPdfMetadata,
        isSvgBytes,
        inspectSvgMetadata,
        scrubSvgMetadata,
        isZipBytes,
        inspectZipOrOffice,
        scrubZipOrOffice,
        detectMediaFormat,
        inspectMediaMetadata,
        scrubMediaMetadata,
        inspectCsvDataset,
        sanitizeCsvDataset,
        scanSecretsAndPii,
        sanitizeJsonText,
        buildSampleExifPayload,
        createDemoScreenshotSample,
        createDemoGpsPhotoSample,
        createDemoDocxSample,
        createDemoPdfSample,
        createDemoSvgSample,
        createDemoHeicSample
      });
      vaultView = createVaultView({
        $,
        formatBytes,
        showToast,
        downloadBytes,
        inspectImageMetadata,
        scrubImageMetadata,
        detectHeifFamilyFormat,
        inspectHeicMetadata,
        scrubHeicMetadata,
        createDemoHeicSample,
        forensicWorkerClient,
        inspectMediaMetadata,
        scrubMediaMetadata,
        inspectPdfMetadata,
        scrubPdfMetadata,
        inspectSvgMetadata,
        scrubSvgMetadata,
        isPdfBytes,
        isSvgBytes,
        detectMediaFormat,
        isZipBytes,
        inspectZipOrOffice,
        scrubZipOrOffice,
        parseWavPcm,
        computeWaveformPeaks,
        redactWavTimeRanges,
        computeForensicThreatScore,
        summarizeBinaryDiff,
        buildSampleExifPayload,
        createDemoDocxSample,
        sha256Hex,
        computeByteEntropy,
        formatHexDump,
        searchBinaryPattern,
        createDemoSvgSample,
        createDemoPdfSample,
        createDemoMp4Sample,
        createDemoWavSample,
        createDemoGpsPhotoSample,
        renderOfflineGpsSvg,
        findNearestCities,
        onEncryptRequest: () => cryptoModal && cryptoModal.open('encrypt')
      });
      dlpView = createDlpView({
        $,
        showToast,
        downloadBytes,
        scanSecretsAndPii,
        sanitizeSecretsAndPii,
        inspectCsvDataset,
        sanitizeCsvDataset,
        sanitizeJsonText,
        createDemoSecretsTextSample,
        createDemoCsvSample
      });
      cryptoModal = createCryptoModal({
        $,
        formatBytes,
        showToast,
        downloadBytes,
        encryptToEnvelope,
        decryptFromEnvelope,
        buildSelfDecryptingHtmlEnvelope,
        getActivePayload: async () => {
          if (state.mode === 'dlp' && dlpView && dlpView.getSanitizedBytes()) {
            const b = dlpView.getSanitizedBytes();
            return {
              bytes: b,
              fileName: `clean-${dlpView.state.inputName || 'output.txt'}`,
              mime: 'text/plain;charset=utf-8'
            };
          }
          if (state.mode === 'vault' && vaultView && vaultView.state.bytes) {
            return {
              bytes: vaultView.state.bytes,
              fileName: vaultView.state.name || 'vault-file.bin',
              mime: vaultView.state.mime || 'application/octet-stream'
            };
          }
          if (currentSnapshot().sourceCanvas) {
            const res = await renderCleanExportBlob();
            return {
              bytes: res.outBytes,
              fileName: cleanExportFilename(state.fileName, state.exportSettings.mime),
              mime: state.exportSettings.mime
            };
          }
          return null;
        },
        onOpenDecryptedBytes: async (fileName, mime, bytes) => {
          if (mime.startsWith('image/') && !/\.svg$/i.test(fileName)) {
            await loadSingleImageBytes(fileName, mime, bytes);
          } else {
            setMode('vault');
            await vaultView.inspectBytes(fileName, mime, bytes);
          }
        }
      });
      commandPalette = createCommandPalette({
        modalId: 'palette-modal',
        inputId: 'palette-input',
        listId: 'palette-list',
        getCommands: getPaletteCommands
      });

      hydrateStaticIcons();
      applyTheme(initialPrefs.theme);
      if ($('tour-banner') && initialPrefs.tourDismissed) {
        $('tour-banner').classList.add('hidden');
      }
      document.querySelectorAll('#format-segmented .seg-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.format === state.exportSettings.mime);
      });
      $('ctrl-export-quality').classList.toggle('hidden', state.exportSettings.mime === 'image/png');
      const qPct = Math.round((state.exportSettings.quality || 0.92) * 100);
      $('range-export-quality').value = String(qPct);
      $('val-export-quality').textContent = `${qPct}%`;

      renderFrameControls();
      setActiveTool(state.activeTool);
      renderForensicsPanel();
      renderBatchView();
      bindCanvasEvents();
      bindUiControls();
      batchView.bind();
      vaultView.bind();
      dlpView.bind();
      cryptoModal.bind();
      commandPalette.bind();
      updateHeaderAndStatus();
    }

    return { init, state };
  }

  NT.createApp = createApp;
})(typeof globalThis !== 'undefined' ? globalThis : this);
