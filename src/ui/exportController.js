(function (root) {
  'use strict';

  const NT = root.NullTrace || (root.NullTrace = {});

  function createExportController(ctx) {
    const {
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
    } = ctx;

    function downloadBytes(bytes, filename, mime) {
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
      const extMap = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
      const ext = extMap[mime] || 'png';
      const base = (origName || 'sanitized-image').replace(/\.[^.]+$/, '');
      return `${base}-clean.${ext}`;
    }

    async function encodeCanvasWithTarget(finalCanvas, mime, initialQuality, maxBytes) {
      async function encodeAt(q) {
        const blob = await new Promise((resolve, reject) => {
          finalCanvas.toBlob(
            (b) => (b ? resolve(b) : reject(new Error('Failed to encode clean image.'))),
            mime,
            q
          );
        });
        return { blob, bytes: new Uint8Array(await blob.arrayBuffer()), quality: q };
      }

      let best = await encodeAt(initialQuality);
      if (maxBytes > 0 && mime !== 'image/png' && best.bytes.length > maxBytes) {
        let low = 0.25;
        let high = initialQuality;
        let candidateBest = null;
        for (let step = 0; step < 6; step++) {
          const mid = Number(((low + high) / 2).toFixed(2));
          const attempt = await encodeAt(mid);
          if (attempt.bytes.length <= maxBytes) {
            candidateBest = attempt;
            low = mid;
          } else {
            high = mid;
          }
        }
        best = candidateBest || (await encodeAt(0.25));
      }
      return best;
    }

    async function renderCleanExportBlob() {
      const snap = currentSnapshot();
      if (!snap.sourceCanvas) throw new Error('No image loaded.');

      let sanitized = renderSanitizedImage(snap.sourceCanvas, snap.layers, state.exportSettings.watermark);

      if (state.exportSettings.lsbWash) {
        const wCtx = sanitized.getContext('2d', { willReadFrequently: true });
        const imgData = wCtx.getImageData(0, 0, sanitized.width, sanitized.height);
        const washed = applyLsbWashRgba(imgData.data, 1);
        wCtx.putImageData(new ImageData(washed, sanitized.width, sanitized.height), 0, 0);
      }

      const maxDim = Number(state.exportSettings.maxDim) || 0;
      if (maxDim > 0 && Math.max(sanitized.width, sanitized.height) > maxDim) {
        const scale = maxDim / Math.max(sanitized.width, sanitized.height);
        const rw = Math.max(1, Math.round(sanitized.width * scale));
        const rh = Math.max(1, Math.round(sanitized.height * scale));
        const resized = document.createElement('canvas');
        resized.width = rw;
        resized.height = rh;
        const rctx = resized.getContext('2d');
        rctx.imageSmoothingEnabled = true;
        rctx.imageSmoothingQuality = 'high';
        rctx.drawImage(sanitized, 0, 0, rw, rh);
        sanitized = resized;
      }

      const finalCanvas = renderStudioFrame(sanitized, state.frame);
      const mime = state.exportSettings.mime;
      const encoded = await encodeCanvasWithTarget(
        finalCanvas,
        mime,
        state.exportSettings.quality,
        state.exportSettings.maxBytes
      );

      // Independently re-parse output bytes to prove 0 metadata tags survive encoding
      const verifyReport = inspectImageMetadata(encoded.bytes);
      const afterSha256 = await sha256Hex(encoded.bytes);
      return {
        blob: encoded.blob,
        outBytes: encoded.bytes,
        usedQuality: encoded.quality,
        afterSha256,
        verifyReport,
        width: finalCanvas.width,
        height: finalCanvas.height
      };
    }

    async function runExportAudit(triggerDownload) {
      try {
        const res = await renderCleanExportBlob();
        const box = $('export-verify-box');
        box.classList.remove('hidden');
        const beforeTags = state.metadataReport ? state.metadataReport.tags.length : 0;
        const tagCount = res.verifyReport.tags.length;
        box.className = `security-note ${tagCount === 0 ? 'safe' : 'warn'}`;
        const qInfo = state.exportSettings.mime === 'image/png' ? '' : ` · Q=${Math.round(res.usedQuality * 100)}%`;

        const snap = currentSnapshot();
        let qualitySuffix = '';
        if (
          snap.sourceCanvas &&
          state.lastSanitizedCanvas &&
          snap.sourceCanvas.width === state.lastSanitizedCanvas.width &&
          snap.sourceCanvas.height === state.lastSanitizedCanvas.height
        ) {
          const origData = getSourceImageData(snap.sourceCanvas).data;
          const sanData = state.lastSanitizedCanvas
            .getContext('2d')
            .getImageData(0, 0, snap.sourceCanvas.width, snap.sourceCanvas.height).data;
          const qMetrics = computeImageQualityMetrics(origData, sanData);
          qualitySuffix =
            qMetrics.changedPercent > 0
              ? ` · PSNR ${qMetrics.psnrDb ?? '∞'} dB (${qMetrics.changedPercent}% px redacted)`
              : ' · 0% px delta';
        }

        const animNote = state.metadataReport && state.metadataReport.animated
          ? ' (animated source flattened to static frame)'
          : '';
        box.textContent = `Re-Parse Proof: Source ${beforeTags} tag(s) -> Clean Output ${tagCount} tag(s) · ${res.width}×${res.height} px · ${formatBytes(res.outBytes.length)}${qInfo}${qualitySuffix}${animNote}`;

        if (triggerDownload) {
          const outName = cleanExportFilename(state.fileName, state.exportSettings.mime);
          downloadBytes(res.outBytes, outName, state.exportSettings.mime);
          showToast(`Saved ${outName} (Source ${beforeTags} -> ${tagCount} metadata tags verified)`, 'success');
        } else {
          showToast(`Output re-parsed: ${beforeTags} -> ${tagCount} metadata tags remaining`, 'success');
        }
      } catch (err) {
        showToast(err.message || 'Export failed', 'error');
      }
    }

    function buildAuditReportData(res) {
      const snap = currentSnapshot();
      const rep = state.metadataReport;
      let gpsText = '';
      if (rep && rep.gpsCoordinates) {
        const nearest = findNearestCities(rep.gpsCoordinates.lat, rep.gpsCoordinates.lon, 1)[0];
        const nearStr = nearest ? ` (near ${nearest.name}, ${nearest.country})` : '';
        gpsText = `${rep.gpsCoordinates.lat.toFixed(5)}, ${rep.gpsCoordinates.lon.toFixed(5)}${nearStr}`;
      }
      return {
        generatedAt: new Date().toISOString(),
        fileName: state.fileName || 'clipboard-image',
        format: rep ? rep.format : state.rawFormat || 'png',
        dimensions: `${res.width}×${res.height} px`,
        sourceSha256: state.sourceSha256 || null,
        afterSha256: res.afterSha256 || null,
        sourceSize: state.rawBytes ? formatBytes(state.rawBytes.length) : '—',
        afterSize: formatBytes(res.outBytes.length),
        gpsText,
        tags: rep ? rep.tags : [],
        layers: (snap.layers || []).map((l) => describeLayer(l))
      };
    }

    async function downloadHtmlForensicReport() {
      try {
        const res = await renderCleanExportBlob();
        const html = generateForensicHtmlReport(buildAuditReportData(res));
        const base = (state.fileName || 'image').replace(/\.[^.]+$/, '');
        downloadBytes(new TextEncoder().encode(html), `${base}-nulltrace-report.html`, 'text/html;charset=utf-8');
        showToast('Downloaded standalone HTML Forensic Report', 'success');
      } catch (err) {
        showToast(err.message || 'Failed to build HTML report', 'error');
      }
    }

    async function copyMarkdownSummary() {
      try {
        const res = await renderCleanExportBlob();
        const md = generateMarkdownReport(buildAuditReportData(res));
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          await navigator.clipboard.writeText(md);
          showToast('Copied Markdown Forensic Summary to clipboard', 'success');
        } else {
          const base = (state.fileName || 'image').replace(/\.[^.]+$/, '');
          downloadBytes(new TextEncoder().encode(md), `${base}-nulltrace-summary.md`, 'text/markdown;charset=utf-8');
          showToast('Saved Markdown Forensic Summary (.md)', 'success');
        }
      } catch (err) {
        showToast(err.message || 'Failed to export Markdown summary', 'warn');
      }
    }

    async function copyBase64DataUri() {
      try {
        const res = await renderCleanExportBlob();
        const dataUri = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = () => reject(new Error('Failed to build Data URI'));
          reader.readAsDataURL(res.blob);
        });
        await navigator.clipboard.writeText(String(dataUri));
        showToast(`Copied Base64 Data URI (${formatBytes(String(dataUri).length)})`, 'success');
      } catch (err) {
        showToast(err.message || 'Clipboard write failed', 'warn');
      }
    }

    async function downloadAuditCertificate() {
      try {
        const res = await renderCleanExportBlob();
        const snap = currentSnapshot();
        const rep = state.metadataReport;
        const certificate = {
          tool: 'NullTrace Client-Side Privacy Studio',
          generatedAt: new Date().toISOString(),
          fileName: state.fileName || 'clipboard-image',
          source: {
            format: rep ? rep.format : 'unknown',
            bytes: state.rawBytes ? state.rawBytes.length : 0,
            sha256: state.sourceSha256 || null,
            metadataTagsDetected: rep ? rep.tags.length : 0,
            gpsExposed: Boolean(rep && rep.gpsCoordinates),
            removedTags: rep ? rep.tags : []
          },
          sanitizedOutput: {
            mime: state.exportSettings.mime,
            width: res.width,
            height: res.height,
            bytes: res.outBytes.length,
            sha256: res.afterSha256 || null,
            remainingMetadataTags: res.verifyReport.tags.length,
            verifiedClean: res.verifyReport.tags.length === 0
          },
          appliedLayers: (snap.layers || []).map((l) => describeLayer(l))
        };
        const jsonBytes = new TextEncoder().encode(JSON.stringify(certificate, null, 2));
        const base = (state.fileName || 'image').replace(/\.[^.]+$/, '');
        downloadBytes(jsonBytes, `${base}-nulltrace-audit.json`, 'application/json');
        showToast('Downloaded cryptographic audit certificate (.json)', 'success');
      } catch (err) {
        showToast(err.message || 'Failed to build audit certificate', 'error');
      }
    }

    async function copyCleanPngToClipboard() {
      try {
        if (!navigator.clipboard || typeof ClipboardItem === 'undefined') {
          throw new Error('Clipboard image write requires HTTPS or localhost. Use Download Sanitized Image instead.');
        }
        const snap = currentSnapshot();
        if (!snap.sourceCanvas) return;
        const sanitized = renderSanitizedImage(snap.sourceCanvas, snap.layers, state.exportSettings.watermark);
        const finalCanvas = renderStudioFrame(sanitized, state.frame);
        const blob = await new Promise((resolve) => finalCanvas.toBlob(resolve, 'image/png'));
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        showToast('Copied sanitized PNG to clipboard', 'success');
      } catch (err) {
        showToast(err.message || 'Clipboard copy unavailable in this context', 'warn');
      }
    }

    /**
     * 1-Click Fast-Track Metadata Scrub: strips EXIF/GPS/XMP/OOXML/PDF/SVG/Media telemetry losslessly
     * and downloads the clean output immediately without opening the canvas studio.
     */
    async function fastScrubFile(file) {
      if (!file) return;
      const bytes = new Uint8Array(await file.arrayBuffer());
      const name = file.name || 'file';
      let res = null;

      if (detectHeifFamilyFormat(bytes) !== 'unknown' || /\.(heic|heif|avif)$/i.test(name)) {
        res = scrubHeicMetadata(bytes);
      } else if (isZipBytes(bytes) || /\.(docx|xlsx|pptx|zip|odt|ods)$/i.test(name)) {
        res = scrubZipOrOffice(bytes);
      } else if (isPdfBytes(bytes) || /\.pdf$/i.test(name)) {
        res = scrubPdfMetadata(bytes);
      } else if (isSvgBytes(bytes) || /\.svg$/i.test(name)) {
        res = scrubSvgMetadata(bytes);
      } else if (detectMediaFormat(bytes) !== 'unknown' || /\.(mp4|mov|m4a|wav|mp3)$/i.test(name)) {
        res = scrubMediaMetadata(bytes);
      } else {
        const imgRep = inspectImageMetadata(bytes);
        if (imgRep.format === 'unknown' || imgRep.format === 'tiff' || imgRep.format === 'bmp') {
          showToast(`Unsupported or raw raster format (${imgRep.format.toUpperCase()}). Load in Doc & Media Vault for manual inspection.`, 'warn');
          return;
        }
        res = scrubImageMetadata(bytes, { preserveColorProfile: true });
      }

      const dot = name.lastIndexOf('.');
      const cleanName = dot > 0
        ? `${name.slice(0, dot)}-clean${name.slice(dot)}`
        : `${name}-clean`;
      downloadBytes(res.bytes, cleanName, file.type || 'application/octet-stream');
      const rem = res.reportAfter ? res.reportAfter.tags.length : 0;
      const beforeCount = res.reportBefore ? res.reportBefore.tags.length : res.removedCount;
      showToast(`Fast-Scrub complete: ${beforeCount} -> ${rem} tags (${cleanName})`, 'success');
    }

    return {
      downloadBytes,
      cleanExportFilename,
      renderCleanExportBlob,
      runExportAudit,
      downloadHtmlForensicReport,
      copyMarkdownSummary,
      copyBase64DataUri,
      downloadAuditCertificate,
      copyCleanPngToClipboard,
      fastScrubFile
    };
  }

  NT.createExportController = createExportController;
})(typeof globalThis !== 'undefined' ? globalThis : this);
