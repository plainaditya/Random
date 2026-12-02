(function (root) {
  'use strict';

  const NT = root.NullTrace || (root.NullTrace = {});

  function createBatchView(ctx) {
    const {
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
    } = ctx;

    const OVERSIZE_WARN_BYTES = 25 * 1024 * 1024;

    function classifyBatchInput(name, mime, bytes) {
      if (detectHeifFamilyFormat(bytes) !== 'unknown' || /\.(heic|heif|avif)$/i.test(name)) {
        const rep = inspectHeicMetadata(bytes);
        const ext = (name.split('.').pop() || rep.format || 'heic').toLowerCase();
        return {
          formatKind: 'heic',
          reportBefore: rep,
          outExt: ext,
          outMime: mime || (ext === 'avif' ? 'image/avif' : 'image/heic')
        };
      }
      if (isZipBytes(bytes) || /\.(docx|xlsx|pptx|zip|odt|ods)$/i.test(name)) {
        const rep = inspectZipOrOffice(bytes);
        const ext = (name.split('.').pop() || rep.format || 'zip').toLowerCase();
        return {
          formatKind: 'archive',
          reportBefore: rep,
          outExt: ext,
          outMime: mime || 'application/zip'
        };
      }
      if (/\.csv$/i.test(name)) {
        const txt = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
        const csvInfo = inspectCsvDataset(txt);
        const highCols = csvInfo.columns.filter((c) => c.risk === 'high');
        return {
          formatKind: 'csv',
          reportBefore: {
            format: 'csv',
            byteLength: bytes.length,
            metadataByteCount: 0,
            gpsCoordinates: null,
            riskLevel: highCols.length > 0 ? 'high' : 'clean',
            tags: highCols.map((c) => ({
              source: 'CSV Schema',
              category: 'PII Column',
              key: c.name,
              value: `${c.piiSampleHits} PII cells`,
              risk: 'high'
            }))
          },
          outExt: 'csv',
          outMime: 'text/csv;charset=utf-8'
        };
      }
      if (/\.json$/i.test(name)) {
        const txt = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
        const scan = scanSecretsAndPii(txt);
        return {
          formatKind: 'json',
          reportBefore: {
            format: 'json',
            byteLength: bytes.length,
            metadataByteCount: 0,
            gpsCoordinates: null,
            riskLevel: scan.totalIssues > 0 ? 'high' : 'clean',
            tags: scan.findings.map((f) => ({
              source: 'JSON DLP',
              category: f.category,
              key: f.label,
              value: `${f.value.slice(0, 24)}...`,
              risk: f.severity === 'critical' || f.severity === 'high' ? 'high' : 'medium'
            }))
          },
          outExt: 'json',
          outMime: 'application/json'
        };
      }
      if (isPdfBytes(bytes) || mime === 'application/pdf' || /\.pdf$/i.test(name)) {
        return {
          formatKind: 'pdf',
          reportBefore: inspectPdfMetadata(bytes),
          outExt: 'pdf',
          outMime: 'application/pdf'
        };
      }
      if (isSvgBytes(bytes) || mime === 'image/svg+xml' || /\.svg$/i.test(name)) {
        return {
          formatKind: 'svg',
          reportBefore: inspectSvgMetadata(bytes),
          outExt: 'svg',
          outMime: 'image/svg+xml'
        };
      }
      const mediaFmt = detectMediaFormat(bytes);
      if (
        mediaFmt !== 'unknown' ||
        (mime && (mime.startsWith('video/') || mime.startsWith('audio/'))) ||
        /\.(mp4|mov|m4a|wav|mp3)$/i.test(name)
      ) {
        const rep = inspectMediaMetadata(bytes);
        const ext = rep.format && rep.format !== 'unknown' ? rep.format : (name.split('.').pop() || 'mp4').toLowerCase();
        return {
          formatKind: 'media',
          reportBefore: rep,
          outExt: ext,
          outMime: mime || 'application/octet-stream'
        };
      }
      const rep = inspectImageMetadata(bytes);
      const outExt = ['png', 'webp', 'gif', 'bmp', 'tiff'].includes(rep.format)
        ? rep.format
        : 'jpg';
      const mimeMap = {
        png: 'image/png',
        webp: 'image/webp',
        gif: 'image/gif',
        bmp: 'image/bmp',
        tiff: 'image/tiff',
        jpg: 'image/jpeg'
      };
      return {
        formatKind: 'image',
        reportBefore: rep,
        outExt,
        outMime: mime || mimeMap[outExt] || 'image/jpeg'
      };
    }

    async function addBytesToBatch(name, mime, bytes) {
      if (bytes.length > OVERSIZE_WARN_BYTES) {
        showToast(`${name} is large (${formatBytes(bytes.length)}): binary scrubbing stays local but may take a moment.`, 'warn');
      }
      const classified = classifyBatchInput(name, mime || '', bytes);
      let thumbUrl = '';
      if (
        classified.formatKind === 'image' &&
        ['jpeg', 'png', 'webp', 'gif', 'bmp'].includes(classified.reportBefore.format)
      ) {
        try {
          const blob = new Blob([bytes], { type: classified.outMime });
          thumbUrl = URL.createObjectURL(blob);
        } catch {
          thumbUrl = '';
        }
      }

      state.batchItems.push({
        id: state.batchNextId++,
        name,
        mime: classified.outMime,
        outExt: classified.outExt,
        formatKind: classified.formatKind,
        rawBytes: bytes,
        thumbUrl,
        reportBefore: classified.reportBefore,
        scrubResult: null,
        expanded: false
      });
    }

    async function addFilesToBatch(files) {
      for (const f of files) {
        const bytes = new Uint8Array(await f.arrayBuffer());
        await addBytesToBatch(f.name, f.type, bytes);
        await new Promise((r) => setTimeout(r, 0)); // Keep UI responsive during large multi-file drops
      }
      renderBatchView();
      showToast(`Queued ${files.length} file${files.length === 1 ? '' : 's'} for metadata scrub`, 'info');
    }

    async function scrubSingleBatchItem(item) {
      if (item.formatKind === 'heic') {
        item.scrubResult = scrubHeicMetadata(item.rawBytes);
        return;
      }
      if (item.formatKind === 'archive') {
        item.scrubResult = scrubZipOrOffice(item.rawBytes);
        return;
      }
      if (item.formatKind === 'csv') {
        const txt = new TextDecoder('utf-8', { fatal: false }).decode(item.rawBytes);
        const info = inspectCsvDataset(txt);
        const actions = {};
        info.columns.forEach((c) => {
          actions[c.name] = c.recommendedAction;
        });
        const res = sanitizeCsvDataset(txt, actions);
        const outBytes = new TextEncoder().encode(res.csv);
        item.scrubResult = {
          bytes: outBytes,
          format: 'csv',
          strippedBytes: res.cellsRedacted * 8,
          removedCount: item.reportBefore.tags.length,
          reportAfter: { format: 'csv', tags: [], riskLevel: 'clean' }
        };
        return;
      }
      if (item.formatKind === 'json') {
        const txt = new TextDecoder('utf-8', { fatal: false }).decode(item.rawBytes);
        const res = sanitizeJsonText(txt, { strategy: 'pseudonym' });
        const outBytes = new TextEncoder().encode(res.jsonText);
        item.scrubResult = {
          bytes: outBytes,
          format: 'json',
          strippedBytes: res.fieldsRedacted * 8,
          removedCount: item.reportBefore.tags.length,
          reportAfter: { format: 'json', tags: [], riskLevel: 'clean' }
        };
        return;
      }
      if (item.formatKind === 'pdf') {
        item.scrubResult = scrubPdfMetadata(item.rawBytes);
        return;
      }
      if (item.formatKind === 'svg') {
        item.scrubResult = scrubSvgMetadata(item.rawBytes);
        return;
      }
      if (item.formatKind === 'media') {
        item.scrubResult = scrubMediaMetadata(item.rawBytes);
        return;
      }

      if (
        (item.reportBefore.orientation > 1 || state.batchWatermarkEnabled) &&
        !['gif', 'tiff', 'unknown'].includes(item.reportBefore.format)
      ) {
        const canvas = await decodeBytesToCanvas(item.rawBytes, item.mime);
        const wm = state.batchWatermarkEnabled
          ? { enabled: true, text: state.batchWatermarkText, mode: 'tiled', opacity: 0.24 }
          : null;
        const rendered = renderSanitizedImage(canvas, [], wm);
        const targetMime =
          item.reportBefore.format === 'png'
            ? 'image/png'
            : item.reportBefore.format === 'webp'
            ? 'image/webp'
            : 'image/jpeg';
        const blob = await new Promise((resolve) => rendered.toBlob(resolve, targetMime, 0.94));
        const outBytes = new Uint8Array(await blob.arrayBuffer());
        const reportAfter = inspectImageMetadata(outBytes);
        item.scrubResult = {
          bytes: outBytes,
          format: item.reportBefore.format,
          strippedBytes: item.reportBefore.metadataByteCount || Math.max(0, item.rawBytes.length - outBytes.length),
          removedCount: Math.max(0, item.reportBefore.tags.length - reportAfter.tags.length),
          reportAfter,
          reencodedForOrientation: item.reportBefore.orientation > 1
        };
      } else {
        item.scrubResult = scrubImageMetadata(item.rawBytes, {
          preserveColorProfile: state.batchPreserveIcc
        });
      }
    }

    function renderBatchView() {
      $('batch-count-badge').textContent = String(state.batchItems.length);
      $('kpi-files').textContent = String(state.batchItems.length);

      let totalTags = 0;
      let totalGps = 0;
      let totalSaved = 0;
      let hasScrubbed = false;

      for (const item of state.batchItems) {
        totalTags += item.reportBefore.tags.length;
        if (item.reportBefore.gpsCoordinates) totalGps += 1;
        if (item.scrubResult) {
          hasScrubbed = true;
          totalSaved += item.scrubResult.strippedBytes;
        }
      }

      $('kpi-tags').textContent = String(totalTags);
      $('kpi-gps').textContent = String(totalGps);
      $('kpi-saved').textContent = formatBytes(totalSaved);

      $('btn-batch-scrub-all').disabled = state.batchItems.length === 0;
      $('btn-batch-clear').disabled = state.batchItems.length === 0;
      $('btn-batch-zip').disabled = !hasScrubbed;

      const list = $('batch-list');
      list.innerHTML = '';

      for (const item of state.batchItems) {
        const card = document.createElement('div');
        card.className = 'batch-item';

        const main = document.createElement('div');
        main.className = 'batch-item-main';

        const left = document.createElement('div');
        left.className = 'batch-item-left';

        if (item.thumbUrl) {
          const img = document.createElement('img');
          img.className = 'batch-thumb';
          img.alt = '';
          img.src = item.thumbUrl;
          left.appendChild(img);
        } else {
          const badge = document.createElement('div');
          badge.className = 'batch-thumb';
          badge.style.display = 'flex';
          badge.style.alignItems = 'center';
          badge.style.justifyContent = 'center';
          badge.style.fontWeight = '700';
          badge.style.fontSize = '11px';
          badge.style.color = '#38bdf8';
          badge.style.fontFamily = 'var(--font-mono)';
          badge.textContent = (item.reportBefore.format || item.outExt || 'BIN').toUpperCase();
          left.appendChild(badge);
        }

        const meta = document.createElement('div');
        const title = document.createElement('div');
        title.style.fontWeight = '600';
        title.textContent = item.name;
        const sub = document.createElement('div');
        sub.className = 'mono';
        sub.style.fontSize = '11px';
        sub.style.color = 'var(--text-secondary)';
        sub.textContent = `${(item.reportBefore.format || item.outExt || 'file').toUpperCase()} · ${formatBytes(item.rawBytes.length)}${
          item.reportBefore.width ? ` · ${item.reportBefore.width}×${item.reportBefore.height}` : ''
        }${item.reportBefore.animated ? ' · ANIMATED' : ''}`;
        meta.appendChild(title);
        meta.appendChild(sub);

        left.appendChild(meta);

        const right = document.createElement('div');
        right.className = 'batch-item-actions';

        const pill = document.createElement('span');
        if (item.scrubResult) {
          pill.className = 'status-pill clean';
          pill.textContent = `✓ Scrubbed (${item.scrubResult.reportAfter.tags.length} tags)`;
        } else if (item.reportBefore.tags.length === 0) {
          pill.className = 'status-pill clean';
          pill.textContent = '0 Tags';
        } else {
          pill.className = `status-pill ${item.reportBefore.riskLevel === 'high' ? 'high' : 'medium'}`;
          pill.textContent = `${item.reportBefore.gpsCoordinates ? 'GPS + ' : ''}${item.reportBefore.tags.length} Tags`;
        }
        right.appendChild(pill);

        if (item.reportBefore.tags.length > 0) {
          const toggleBtn = document.createElement('button');
          toggleBtn.type = 'button';
          toggleBtn.className = 'secondary-btn';
          toggleBtn.textContent = item.expanded ? 'Hide Tags' : 'Inspect Tags';
          toggleBtn.addEventListener('click', () => {
            item.expanded = !item.expanded;
            renderBatchView();
          });
          right.appendChild(toggleBtn);
        }

        const dlBtn = document.createElement('button');
        dlBtn.type = 'button';
        dlBtn.className = 'secondary-btn';
        dlBtn.textContent = item.scrubResult ? 'Download Clean' : 'Scrub & Save';
        dlBtn.addEventListener('click', async () => {
          if (!item.scrubResult) await scrubSingleBatchItem(item);
          renderBatchView();
          const ext = item.outExt || 'bin';
          const outName = `${item.name.replace(/\.[^.]+$/, '')}-scrubbed.${ext}`;
          downloadBytes(item.scrubResult.bytes, outName, item.mime);
        });
        right.appendChild(dlBtn);

        const rmBtn = document.createElement('button');
        rmBtn.type = 'button';
        rmBtn.className = 'mini-btn danger';
        rmBtn.title = 'Remove from batch';
        rmBtn.appendChild(makeSvgEl('trash'));
        rmBtn.addEventListener('click', () => {
          if (item.thumbUrl) URL.revokeObjectURL(item.thumbUrl);
          state.batchItems = state.batchItems.filter((b) => b.id !== item.id);
          renderBatchView();
        });
        right.appendChild(rmBtn);

        main.appendChild(left);
        main.appendChild(right);
        card.appendChild(main);

        if (item.expanded && item.reportBefore.tags.length > 0) {
          const drawer = document.createElement('div');
          drawer.className = 'batch-tags-drawer';
          for (const tag of item.reportBefore.tags) {
            const box = document.createElement('div');
            box.className = 'meta-item';
            const top = document.createElement('div');
            top.className = 'meta-item-top';
            const k = document.createElement('span');
            k.className = 'meta-key';
            k.textContent = tag.key;
            const c = document.createElement('span');
            c.className = `meta-cat ${tag.risk}`;
            c.textContent = tag.category;
            top.appendChild(k);
            top.appendChild(c);
            const v = document.createElement('div');
            v.className = 'meta-val';
            v.textContent = tag.value;
            box.appendChild(top);
            box.appendChild(v);
            drawer.appendChild(box);
          }
          card.appendChild(drawer);
        }

        list.appendChild(card);
      }
    }

    function bind() {
      $('toggle-batch-icc').addEventListener('change', (e) => {
        state.batchPreserveIcc = e.target.checked;
      });
      $('toggle-batch-anon').addEventListener('change', (e) => {
        state.batchAnonymize = e.target.checked;
      });
      $('toggle-batch-audit').addEventListener('change', (e) => {
        state.batchIncludeAudit = e.target.checked;
      });
      $('toggle-batch-watermark').addEventListener('change', (e) => {
        state.batchWatermarkEnabled = e.target.checked;
        $('batch-watermark-row').classList.toggle('hidden', !e.target.checked);
      });
      $('input-batch-watermark').addEventListener('input', (e) => {
        state.batchWatermarkText = e.target.value;
      });
      $('btn-batch-load-samples').addEventListener('click', async () => {
        const btn = $('btn-batch-load-samples');
        if (btn.disabled) return;
        btn.disabled = true;
        try {
          const exif = buildSampleExifPayload();
          const [s1, s2, s3, s4, s5, s6] = await Promise.all([
            createDemoScreenshotSample(),
            createDemoGpsPhotoSample(),
            Promise.resolve(createDemoDocxSample(exif)),
            Promise.resolve(createDemoHeicSample(exif)),
            Promise.resolve(createDemoPdfSample()),
            Promise.resolve(createDemoSvgSample())
          ]);
          await addBytesToBatch(s1.name, s1.mime, s1.bytes);
          await addBytesToBatch(s2.name, s2.mime, s2.bytes);
          await addBytesToBatch(s3.name, s3.mime, s3.bytes);
          await addBytesToBatch(s4.name, s4.mime, s4.bytes);
          await addBytesToBatch(s5.name, s5.mime, s5.bytes);
          await addBytesToBatch(s6.name, s6.mime, s6.bytes);
          renderBatchView();
          showToast('Queued 6 multi-format samples (PNG, JPEG+GPS, DOCX, HEIC+GPS, PDF, SVG)', 'info');
        } finally {
          btn.disabled = false;
        }
      });
      $('btn-batch-scrub-all').addEventListener('click', async () => {
        for (const item of state.batchItems) {
          await scrubSingleBatchItem(item);
          await new Promise((r) => setTimeout(r, 0));
        }
        renderBatchView();
        showToast(`Scrubbed all ${state.batchItems.length} files cleanly`, 'success');
      });
      $('btn-batch-zip').addEventListener('click', async () => {
        const scrubbed = state.batchItems.filter((i) => i.scrubResult);
        if (!scrubbed.length) return;
        const zipEntries = scrubbed.map((item, idx) => {
          const ext = item.outExt || 'bin';
          const outName = state.batchAnonymize
            ? `clean-${String(idx + 1).padStart(3, '0')}.${ext}`
            : `${item.name.replace(/\.[^.]+$/, '')}-scrubbed.${ext}`;
          return {
            name: outName,
            data: item.scrubResult.bytes,
            origName: item.name,
            item
          };
        });

        if (state.batchIncludeAudit) {
          const summary = await Promise.all(
            zipEntries.map(async (entry) => ({
              outputFile: entry.name,
              originalFile: state.batchAnonymize ? '[REDACTED]' : entry.origName,
              removedTags: entry.item.scrubResult.removedCount,
              strippedBytes: entry.item.scrubResult.strippedBytes,
              remainingTags: entry.item.scrubResult.reportAfter.tags.length,
              outputSha256: await sha256Hex(entry.data)
            }))
          );
          zipEntries.push({
            name: '_nulltrace-audit.json',
            data: new TextEncoder().encode(JSON.stringify({ generatedAt: new Date().toISOString(), files: summary }, null, 2))
          });
        }

        const archive = createZipArchive(zipEntries);
        downloadBytes(archive, 'nulltrace-scrubbed-batch.zip', 'application/zip');
        showToast(`Downloaded ZIP with ${scrubbed.length} clean files`, 'success');
      });
      $('btn-batch-clear').addEventListener('click', () => {
        state.batchItems.forEach((i) => i.thumbUrl && URL.revokeObjectURL(i.thumbUrl));
        state.batchItems = [];
        renderBatchView();
      });
    }

    return {
      bind,
      addBytesToBatch,
      addFilesToBatch,
      scrubSingleBatchItem,
      renderBatchView
    };
  }

  NT.createBatchView = createBatchView;
})(typeof globalThis !== 'undefined' ? globalThis : this);
