(function (root) {
  'use strict';

  const NT = root.NullTrace || (root.NullTrace = {});

  function createVaultView(ctx) {
    const {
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
      onEncryptRequest
    } = ctx;

    const vaultState = {
      name: '',
      mime: '',
      bytes: null,
      rawOriginalBytes: null,
      sha256: '',
      entropy: 0,
      kind: 'unknown',
      report: null,
      reportOriginal: null,
      scrubResult: null,
      hexOffset: 0,
      hexSearchMatches: [],
      audioPcm: null,
      audioPeaks: [],
      audioRanges: [], // [{ startSec, endSec }]
      audioDragStartNorm: null,
      audioDragCurNorm: null,
      audioMode: 'silence',
      audioBlobUrl: ''
    };

    function revokeAudioUrl() {
      if (vaultState.audioBlobUrl) {
        URL.revokeObjectURL(vaultState.audioBlobUrl);
        vaultState.audioBlobUrl = '';
      }
    }

    function detectUnifiedType(name, bytes) {
      if (isZipBytes(bytes) || /\.(docx|xlsx|pptx|zip|odt|ods)$/i.test(name)) return 'archive';
      if (isPdfBytes(bytes) || /\.pdf$/i.test(name)) return 'pdf';
      if (isSvgBytes(bytes) || /\.svg$/i.test(name)) return 'svg';
      const heifFmt = detectHeifFamilyFormat ? detectHeifFamilyFormat(bytes) : 'unknown';
      if (heifFmt !== 'unknown') return heifFmt;
      const mediaFmt = detectMediaFormat(bytes);
      if (mediaFmt !== 'unknown') return mediaFmt;
      const imgRep = inspectImageMetadata(bytes);
      if (imgRep.format !== 'unknown') return imgRep.format;
      if (/\.(heic|heif)$/i.test(name)) return 'heic';
      if (/\.avif$/i.test(name)) return 'avif';
      return 'unknown';
    }

    function renderAudioWaveform() {
      const card = $('vault-audio-card');
      if (!card) return;
      if (vaultState.kind !== 'wav' || !vaultState.audioPcm) {
        card.classList.add('hidden');
        return;
      }

      card.classList.remove('hidden');
      const pcm = vaultState.audioPcm;
      $('vault-audio-meta').textContent = `${pcm.fmt.sampleRate} Hz · ${pcm.fmt.channels}ch · ${pcm.fmt.bitsPerSample}-bit · ${pcm.durationSec.toFixed(2)}s`;

      const player = $('vault-audio-player');
      revokeAudioUrl();
      vaultState.audioBlobUrl = URL.createObjectURL(new Blob([vaultState.bytes], { type: 'audio/wav' }));
      player.src = vaultState.audioBlobUrl;

      const canvas = $('vault-wav-canvas');
      const c = canvas.getContext('2d');
      const w = canvas.width;
      const h = canvas.height;
      c.clearRect(0, 0, w, h);
      c.fillStyle = '#090b10';
      c.fillRect(0, 0, w, h);

      // Selected redaction ranges
      const dur = Math.max(0.001, pcm.durationSec);
      c.fillStyle = 'rgba(239, 68, 68, 0.24)';
      vaultState.audioRanges.forEach((r) => {
        const x0 = Math.round((r.startSec / dur) * w);
        const x1 = Math.round((r.endSec / dur) * w);
        c.fillRect(x0, 0, Math.max(2, x1 - x0), h);
      });

      if (vaultState.audioDragStartNorm !== null && vaultState.audioDragCurNorm !== null) {
        const a = Math.min(vaultState.audioDragStartNorm, vaultState.audioDragCurNorm);
        const b = Math.max(vaultState.audioDragStartNorm, vaultState.audioDragCurNorm);
        c.fillStyle = 'rgba(56, 189, 248, 0.25)';
        c.fillRect(a * w, 0, Math.max(2, (b - a) * w), h);
      }

      // Centerline
      c.strokeStyle = 'rgba(255,255,255,0.08)';
      c.beginPath();
      c.moveTo(0, h / 2);
      c.lineTo(w, h / 2);
      c.stroke();

      // Peaks bars
      const peaks = vaultState.audioPeaks;
      if (peaks.length > 0) {
        const barW = w / peaks.length;
        c.fillStyle = '#38bdf8';
        for (let i = 0; i < peaks.length; i++) {
          const amp = Math.max(Math.abs(peaks[i].min), Math.abs(peaks[i].max));
          const barH = Math.max(2, amp * (h * 0.86));
          c.fillRect(i * barW, (h - barH) / 2, Math.max(1, barW - 0.6), barH);
        }
      }

      const listEl = $('vault-audio-ranges-list');
      listEl.innerHTML = '';
      if (vaultState.audioRanges.length === 0) {
        listEl.textContent = 'Drag across the waveform to select spoken secrets/numbers for beep or silence censoring.';
      } else {
        vaultState.audioRanges.forEach((r, idx) => {
          const pill = document.createElement('span');
          pill.className = 'status-pill high';
          pill.style.marginRight = '6px';
          pill.textContent = `${r.startSec.toFixed(2)}s–${r.endSec.toFixed(2)}s ×`;
          pill.style.cursor = 'pointer';
          pill.addEventListener('click', () => {
            vaultState.audioRanges.splice(idx, 1);
            renderAudioWaveform();
          });
          listEl.appendChild(pill);
        });
      }
      $('btn-vault-apply-audio').disabled = vaultState.audioRanges.length === 0;
    }

    function renderHexRows() {
      const tbody = $('vault-hex-body');
      tbody.innerHTML = '';
      if (!vaultState.bytes) {
        $('vault-hex-range').textContent = '0x000000';
        return;
      }

      const rows = formatHexDump(
        vaultState.bytes,
        vaultState.hexOffset,
        512,
        (vaultState.report && vaultState.report.byteMap) || []
      );

      const endHex = rows.length ? rows[rows.length - 1].offset + 16 : 0;
      $('vault-hex-range').textContent = `0x${vaultState.hexOffset.toString(16).padStart(6, '0').toUpperCase()} – 0x${Math.min(vaultState.bytes.length, endHex).toString(16).padStart(6, '0').toUpperCase()} / ${formatBytes(vaultState.bytes.length)}`;

      for (const r of rows) {
        const tr = document.createElement('tr');
        tr.className = `hex-row ${r.rowKind}`;

        const tdOff = document.createElement('td');
        tdOff.className = 'hex-off mono';
        tdOff.textContent = r.offsetHex;
        if (r.rowLabel) tdOff.title = r.rowLabel;

        const tdBytes = document.createElement('td');
        tdBytes.className = 'hex-bytes mono';
        tdBytes.textContent = r.hexBytes.join(' ');

        const tdAscii = document.createElement('td');
        tdAscii.className = 'hex-ascii mono';
        tdAscii.textContent = r.ascii;

        tr.appendChild(tdOff);
        tr.appendChild(tdBytes);
        tr.appendChild(tdAscii);
        tbody.appendChild(tr);
      }
    }

    function renderVault() {
      const hasFile = Boolean(vaultState.bytes && vaultState.report);
      $('vault-empty-card').classList.toggle('hidden', hasFile);
      $('vault-inspector-grid').classList.toggle('hidden', !hasFile);
      $('btn-vault-scrub').disabled = !hasFile || vaultState.kind === 'unknown';
      $('btn-vault-download-clean').disabled = !vaultState.scrubResult;
      if ($('btn-vault-encrypt')) {
        $('btn-vault-encrypt').disabled = !hasFile;
      }

      if (!hasFile) {
        if ($('vault-audio-card')) $('vault-audio-card').classList.add('hidden');
        if ($('vault-archive-card')) $('vault-archive-card').classList.add('hidden');
        return;
      }

      const rep = vaultState.report;
      $('vault-file-title').textContent = vaultState.name;
      $('vault-file-meta').textContent = `${rep.format.toUpperCase()} · ${formatBytes(vaultState.bytes.length)} · Entropy ${vaultState.entropy} bits/B`;
      $('vault-sha256').textContent = vaultState.sha256 || 'n/a';

      const pill = $('vault-risk-pill');
      pill.className = `status-pill ${rep.riskLevel === 'clean' ? 'clean' : rep.riskLevel === 'high' ? 'high' : 'medium'}`;
      pill.textContent = rep.tags.length === 0
        ? 'Clean (0 Findings)'
        : `${rep.tags.length} Privacy / Security Finding${rep.tags.length === 1 ? '' : 's'}`;

      // Privacy Posture Gauge
      const posture = computeForensicThreatScore(rep);
      const pScoreEl = $('vault-posture-score');
      if (pScoreEl) {
        pScoreEl.textContent = `${posture.score}/100 · ${posture.grade}`;
        pScoreEl.style.color = posture.score === 0 ? '#34d399' : posture.score < 35 ? '#fbbf24' : '#f87171';
        const bars = $('vault-posture-bars');
        bars.innerHTML = '';
        [
          ['Identity', posture.categories.identity],
          ['Location', posture.categories.location],
          ['Active Threat', posture.categories.activeThreats],
          ['Hidden', posture.categories.hiddenChannels]
        ].forEach(([label, val]) => {
          const item = document.createElement('div');
          item.className = 'posture-bar-row';
          item.innerHTML = `<span>${label}</span><div class="posture-track"><div class="posture-fill" style="width:${val}%;background:${val > 50 ? '#ef4444' : val > 0 ? '#f59e0b' : '#10b981'}"></div></div><strong class="mono">${val}</strong>`;
          bars.appendChild(item);
        });
      }

      // Archive / OOXML inner entries explorer
      const arcCard = $('vault-archive-card');
      const arcList = $('vault-archive-list');
      if (arcCard && rep.isZip && rep.entries) {
        arcCard.classList.remove('hidden');
        $('vault-archive-count').textContent = `${rep.entryCount} entries (${rep.format.toUpperCase()})`;
        arcList.innerHTML = '';
        rep.entries.forEach((entry, idx) => {
          const row = document.createElement('div');
          row.className = 'layer-row';
          const left = document.createElement('div');
          left.className = 'layer-info';
          const n = document.createElement('div');
          n.className = 'layer-name mono';
          n.textContent = entry.name;
          const sub = document.createElement('div');
          sub.className = 'layer-sub';
          sub.textContent = `${entry.method === 8 ? 'DEFLATE' : 'STORE'} · ${formatBytes(entry.uncompressedSize)}${entry.findings > 0 ? ` · ${entry.findings} risk(s)` : ''}`;
          left.appendChild(n);
          left.appendChild(sub);

          const acts = document.createElement('div');
          acts.className = 'layer-actions';
          const badge = document.createElement('span');
          badge.className = `meta-cat ${entry.risk === 'clean' ? 'low' : entry.risk}`;
          badge.textContent = entry.risk.toUpperCase();
          acts.appendChild(badge);

          const rawEntry = rep.parsedEntries && rep.parsedEntries[idx];
          if (rawEntry && rawEntry.data && rawEntry.data.length > 0 && /\.(jpe?g|png|webp|svg|pdf|mp4|wav|mp3)$/i.test(entry.name)) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'link-btn';
            btn.textContent = 'Drill In';
            btn.addEventListener('click', () => inspectBytes(entry.name.split('/').pop(), '', rawEntry.data));
            acts.appendChild(btn);
          }

          row.appendChild(left);
          row.appendChild(acts);
          arcList.appendChild(row);
        });
      } else if (arcCard) {
        arcCard.classList.add('hidden');
      }

      // Byte map clickable segments
      const mapEl = $('vault-byte-map');
      mapEl.innerHTML = '';
      if (rep.byteMap && rep.byteMap.length > 0) {
        $('vault-byte-map-card').classList.remove('hidden');
        for (const seg of rep.byteMap) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = `byte-seg-btn ${seg.kind}`;
          btn.style.flexGrow = String(Math.max(1, Math.round(Math.sqrt(seg.bytes))));
          btn.textContent = seg.bytes > 40 ? seg.label : '';
          btn.title = `${seg.label} (${formatBytes(seg.bytes)}) — Click to jump to 0x${seg.start.toString(16).toUpperCase()}`;
          btn.addEventListener('click', () => {
            vaultState.hexOffset = seg.start;
            renderHexRows();
            showToast(`Jumped Hex Inspector to ${seg.label} (0x${seg.start.toString(16).toUpperCase()})`, 'info');
          });
          mapEl.appendChild(btn);
        }
      } else {
        $('vault-byte-map-card').classList.add('hidden');
      }

      // GPS radar if present
      if (rep.gpsCoordinates) {
        $('vault-gps-card').classList.remove('hidden');
        const nearest = findNearestCities(rep.gpsCoordinates.lat, rep.gpsCoordinates.lon, 1)[0];
        $('vault-gps-text').textContent = `${rep.gpsCoordinates.lat.toFixed(5)}°, ${rep.gpsCoordinates.lon.toFixed(5)}°${
          nearest ? ` · Near ${nearest.name}, ${nearest.country} (~${nearest.distanceKm} km)` : ''
        }`;
        renderOfflineGpsSvg($('vault-gps-svg'), rep.gpsCoordinates);
      } else {
        $('vault-gps-card').classList.add('hidden');
      }

      // Findings list
      const list = $('vault-findings-list');
      list.innerHTML = '';
      if (rep.tags.length === 0) {
        const cleanEl = document.createElement('div');
        cleanEl.className = 'security-note safe';
        cleanEl.textContent = 'No metadata tags, embedded scripts, tracking URLs, or hidden trailing payloads detected.';
        list.appendChild(cleanEl);
      } else {
        for (const t of rep.tags) {
          const card = document.createElement('div');
          card.className = 'meta-item';
          const top = document.createElement('div');
          top.className = 'meta-item-top';
          const k = document.createElement('span');
          k.className = 'meta-key';
          k.textContent = t.key;
          const cat = document.createElement('span');
          cat.className = `meta-cat ${t.risk}`;
          cat.textContent = `${t.source} · ${t.category}`;
          top.appendChild(k);
          top.appendChild(cat);
          const v = document.createElement('div');
          v.className = 'meta-val';
          v.textContent = t.value;
          card.appendChild(top);
          card.appendChild(v);
          list.appendChild(card);
        }
      }

      // Format-specific honest capabilities & animated/container guidance
      if (rep.animated) {
        const animNote = document.createElement('div');
        animNote.className = 'security-note warn';
        animNote.textContent = 'Multi-frame animated image detected: Binary Scrubbing here losslessly strips Comment/XMP/EXIF/ICC chunks across the container while keeping all animation frames intact (Studio export converts only frame 1).';
        list.appendChild(animNote);
      } else if (vaultState.kind === 'heic' || vaultState.kind === 'heif' || vaultState.kind === 'avif') {
        const heifNote = document.createElement('div');
        heifNote.className = 'security-note warn';
        heifNote.textContent = `${vaultState.kind.toUpperCase()} ISO-BMFF container: Binary Scrubbing zeros embedded EXIF/XMP/item metadata in-place while preserving HEVC/AV1 image pixels verbatim even in browsers that cannot decode HEIC natively.`;
        list.appendChild(heifNote);
      } else if (vaultState.kind === 'tiff' || vaultState.kind === 'bmp') {
        const legacyNote = document.createElement('div');
        legacyNote.className = 'security-note warn';
        legacyNote.textContent = vaultState.kind === 'tiff'
          ? 'Standalone TIFF container: IFD metadata telemetry is parsed above. For guaranteed stripped delivery, open in Studio to re-encode pixels to clean PNG/JPEG/WebP.'
          : 'BMP raster format does not carry a standard EXIF metadata container. Open in Studio if you need visual redaction or PNG/JPEG conversion.';
        list.appendChild(legacyNote);
      }

      // Scrub & Binary Diff verification proof
      const proof = $('vault-scrub-proof');
      if (vaultState.scrubResult) {
        proof.classList.remove('hidden');
        const r = vaultState.scrubResult;
        const diff = summarizeBinaryDiff(vaultState.rawOriginalBytes, vaultState.bytes, vaultState.reportOriginal);
        proof.textContent = `Scrubbed cleanly: ${r.removedCount} finding(s) removed (${formatBytes(r.strippedBytes)} sanitized · ${diff.removedBytes} B truncated / ${diff.inPlaceOverwriteCount} B-span overwritten in-place). Re-audit confirms ${r.reportAfter.tags.length} tag(s) remaining.`;
      } else {
        proof.classList.add('hidden');
      }

      renderAudioWaveform();
      renderHexRows();
    }

    async function inspectBytes(name, mime, bytes) {
      if (mime && typeof mime !== 'string' && !bytes) {
        bytes = mime;
        mime = 'application/octet-stream';
      }
      if (bytes.length > 25 * 1024 * 1024) {
        showToast(`Large file (${formatBytes(bytes.length)}): forensic analysis runs locally; big files may take a moment.`, 'warn');
      }
      const kind = detectUnifiedType(name, bytes);
      const entropyPromise = forensicWorkerClient
        ? forensicWorkerClient.computeEntropyAsync(bytes)
        : Promise.resolve(computeByteEntropy(bytes));
      const [hash, entropy] = await Promise.all([sha256Hex(bytes), entropyPromise]);
      let report = null;

      if (kind === 'archive') report = inspectZipOrOffice(bytes);
      else if (kind === 'pdf') report = inspectPdfMetadata(bytes);
      else if (kind === 'svg') report = inspectSvgMetadata(bytes);
      else if (kind === 'heic' || kind === 'heif' || kind === 'avif') {
        report = inspectHeicMetadata ? inspectHeicMetadata(bytes) : inspectImageMetadata(bytes);
      } else if (kind === 'mp4' || kind === 'wav' || kind === 'mp3') report = inspectMediaMetadata(bytes);
      else report = inspectImageMetadata(bytes);

      vaultState.name = name;
      vaultState.mime = mime || 'application/octet-stream';
      vaultState.bytes = bytes;
      vaultState.rawOriginalBytes = bytes;
      vaultState.sha256 = hash;
      vaultState.entropy = entropy;
      vaultState.kind = kind;
      vaultState.report = report;
      vaultState.reportOriginal = report;
      vaultState.scrubResult = null;
      vaultState.hexOffset = 0;
      vaultState.hexSearchMatches = [];
      vaultState.audioRanges = [];
      vaultState.audioPcm = null;
      vaultState.audioPeaks = [];

      if (kind === 'wav') {
        try {
          vaultState.audioPcm = parseWavPcm(bytes);
          vaultState.audioPeaks = computeWaveformPeaks(vaultState.audioPcm.monoSamples, 180);
        } catch {
          vaultState.audioPcm = null;
        }
      }

      const searchInput = $('input-hex-search');
      if (searchInput) searchInput.value = '';

      renderVault();
    }

    function runVaultScrub() {
      if (!vaultState.bytes) return;
      let res = null;
      if (vaultState.kind === 'archive') res = scrubZipOrOffice(vaultState.bytes);
      else if (vaultState.kind === 'pdf') res = scrubPdfMetadata(vaultState.bytes);
      else if (vaultState.kind === 'svg') res = scrubSvgMetadata(vaultState.bytes);
      else if (vaultState.kind === 'heic' || vaultState.kind === 'heif' || vaultState.kind === 'avif') {
        res = scrubHeicMetadata ? scrubHeicMetadata(vaultState.bytes) : null;
      } else if (vaultState.kind === 'mp4' || vaultState.kind === 'wav' || vaultState.kind === 'mp3') {
        res = scrubMediaMetadata(vaultState.bytes);
      } else if (
        vaultState.kind === 'jpeg' ||
        vaultState.kind === 'png' ||
        vaultState.kind === 'webp' ||
        vaultState.kind === 'gif'
      ) {
        res = scrubImageMetadata(vaultState.bytes, { preserveColorProfile: true });
      } else if (vaultState.kind === 'tiff' || vaultState.kind === 'bmp') {
        showToast('Standalone TIFF/BMP lossless binary strip is unavailable here — open in Studio to re-encode pixels cleanly.', 'warn');
        return;
      }

      if (!res) {
        showToast('Unsupported binary format for automated scrubbing.', 'warn');
        return;
      }

      vaultState.scrubResult = res;
      vaultState.bytes = res.bytes;
      vaultState.report = res.reportAfter;
      vaultState.entropy = computeByteEntropy(res.bytes);
      sha256Hex(res.bytes).then((h) => {
        vaultState.sha256 = h;
        renderVault();
      });
      renderVault();
      showToast(`Sanitized ${vaultState.name}: ${res.removedCount} finding(s) stripped`, 'success');
    }

    function bind() {
      $('btn-vault-open').addEventListener('click', () => $('file-input-vault').click());
      $('btn-vault-open-new').addEventListener('click', () => $('file-input-vault').click());
      if ($('btn-vault-show-samples')) {
        $('btn-vault-show-samples').addEventListener('click', () => wipe());
      }
      if ($('btn-vault-encrypt')) {
        $('btn-vault-encrypt').addEventListener('click', () => {
          if (onEncryptRequest) onEncryptRequest();
        });
      }

      $('file-input-vault').addEventListener('change', async (e) => {
        const f = e.target.files && e.target.files[0];
        if (f) {
          await inspectBytes(f.name, f.type, new Uint8Array(await f.arrayBuffer()));
        }
        e.target.value = '';
      });

      const drop = $('vault-dropzone');
      drop.addEventListener('dragover', (e) => {
        e.preventDefault();
        drop.classList.add('drag-over');
      });
      drop.addEventListener('dragleave', () => drop.classList.remove('drag-over'));
      drop.addEventListener('drop', async (e) => {
        e.preventDefault();
        drop.classList.remove('drag-over');
        const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        if (f) {
          await inspectBytes(f.name, f.type, new Uint8Array(await f.arrayBuffer()));
        }
      });

      $('btn-vault-demo-svg').addEventListener('click', () => {
        const s = createDemoSvgSample();
        inspectBytes(s.name, s.mime, s.bytes);
      });
      $('btn-vault-demo-pdf').addEventListener('click', () => {
        const s = createDemoPdfSample();
        inspectBytes(s.name, s.mime, s.bytes);
      });
      if ($('btn-vault-demo-docx')) {
        $('btn-vault-demo-docx').addEventListener('click', () => {
          const s = createDemoDocxSample(buildSampleExifPayload());
          inspectBytes(s.name, s.mime, s.bytes);
        });
      }
      $('btn-vault-demo-mp4').addEventListener('click', () => {
        const s = createDemoMp4Sample();
        inspectBytes(s.name, s.mime, s.bytes);
      });
      $('btn-vault-demo-wav').addEventListener('click', () => {
        const s = createDemoWavSample();
        inspectBytes(s.name, s.mime, s.bytes);
      });
      $('btn-vault-demo-jpg').addEventListener('click', async () => {
        const s = await createDemoGpsPhotoSample();
        inspectBytes(s.name, s.mime, s.bytes);
      });
      if ($('btn-vault-demo-heic') && createDemoHeicSample) {
        $('btn-vault-demo-heic').addEventListener('click', () => {
          const s = createDemoHeicSample(buildSampleExifPayload());
          inspectBytes(s.name, s.mime, s.bytes);
        });
      }

      $('btn-vault-scrub').addEventListener('click', runVaultScrub);
      $('btn-vault-download-clean').addEventListener('click', () => {
        if (!vaultState.scrubResult) return;
        const dot = vaultState.name.lastIndexOf('.');
        const outName = dot > 0
          ? `${vaultState.name.slice(0, dot)}-clean${vaultState.name.slice(dot)}`
          : `${vaultState.name}-clean`;
        downloadBytes(vaultState.scrubResult.bytes, outName, vaultState.mime);
        showToast(`Downloaded ${outName}`, 'success');
      });

      // Audio Waveform Censor Events
      const wavCanvas = $('vault-wav-canvas');
      if (wavCanvas) {
        const normX = (e) => {
          const rect = wavCanvas.getBoundingClientRect();
          return Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
        };
        wavCanvas.addEventListener('pointerdown', (e) => {
          if (!vaultState.audioPcm) return;
          wavCanvas.setPointerCapture(e.pointerId);
          vaultState.audioDragStartNorm = normX(e);
          vaultState.audioDragCurNorm = vaultState.audioDragStartNorm;
          renderAudioWaveform();
        });
        wavCanvas.addEventListener('pointermove', (e) => {
          if (vaultState.audioDragStartNorm === null) return;
          vaultState.audioDragCurNorm = normX(e);
          renderAudioWaveform();
        });
        const endWavDrag = () => {
          if (vaultState.audioDragStartNorm === null || !vaultState.audioPcm) return;
          const a = Math.min(vaultState.audioDragStartNorm, vaultState.audioDragCurNorm);
          const b = Math.max(vaultState.audioDragStartNorm, vaultState.audioDragCurNorm);
          vaultState.audioDragStartNorm = null;
          vaultState.audioDragCurNorm = null;
          if (b - a >= 0.02) {
            const dur = vaultState.audioPcm.durationSec;
            vaultState.audioRanges.push({ startSec: a * dur, endSec: b * dur });
          }
          renderAudioWaveform();
        };
        wavCanvas.addEventListener('pointerup', endWavDrag);
        wavCanvas.addEventListener('pointercancel', endWavDrag);

        document.querySelectorAll('#vault-wav-mode-seg .seg-btn').forEach((btn) => {
          btn.addEventListener('click', () => {
            vaultState.audioMode = btn.dataset.wavMode;
            document.querySelectorAll('#vault-wav-mode-seg .seg-btn').forEach((x) => x.classList.toggle('active', x === btn));
          });
        });

        $('btn-vault-apply-audio').addEventListener('click', () => {
          if (!vaultState.bytes || vaultState.audioRanges.length === 0) return;
          const res = redactWavTimeRanges(vaultState.bytes, vaultState.audioRanges, { mode: vaultState.audioMode });
          const repAfter = inspectMediaMetadata(res.bytes);
          vaultState.scrubResult = {
            bytes: res.bytes,
            format: 'wav',
            strippedBytes: Math.max(0, vaultState.bytes.length - res.bytes.length),
            removedCount: Math.max(0, vaultState.report.tags.length - repAfter.tags.length),
            reportBefore: vaultState.report,
            reportAfter: repAfter
          };
          vaultState.bytes = res.bytes;
          vaultState.report = repAfter;
          vaultState.audioRanges = [];
          vaultState.audioPcm = parseWavPcm(res.bytes);
          vaultState.audioPeaks = computeWaveformPeaks(vaultState.audioPcm.monoSamples, 180);
          vaultState.entropy = computeByteEntropy(res.bytes);
          sha256Hex(res.bytes).then((h) => {
            vaultState.sha256 = h;
            renderVault();
          });
          renderVault();
          showToast(`Censored ${res.redactedSeconds}s audio (${vaultState.audioMode}) & stripped RIFF metadata`, 'success');
        });
      }

      $('btn-hex-prev').addEventListener('click', () => {
        vaultState.hexOffset = Math.max(0, vaultState.hexOffset - 512);
        renderHexRows();
      });
      $('btn-hex-next').addEventListener('click', () => {
        if (!vaultState.bytes) return;
        vaultState.hexOffset = Math.min(Math.max(0, vaultState.bytes.length - 16), vaultState.hexOffset + 512);
        renderHexRows();
      });
      $('btn-hex-search').addEventListener('click', async () => {
        if (!vaultState.bytes) return;
        const q = $('input-hex-search').value;
        const matches = forensicWorkerClient
          ? await forensicWorkerClient.searchHexAsync(vaultState.bytes, q, 20)
          : searchBinaryPattern(vaultState.bytes, q, 20);
        if (matches.length === 0) {
          showToast('Pattern not found in binary bytes.', 'warn');
          return;
        }
        vaultState.hexSearchMatches = matches;
        vaultState.hexOffset = matches[0];
        renderHexRows();
        showToast(`Found ${matches.length} match(es); jumped to 0x${matches[0].toString(16).toUpperCase()}`, 'success');
      });
    }

    function wipe() {
      revokeAudioUrl();
      if (vaultState.bytes && typeof vaultState.bytes.fill === 'function') vaultState.bytes.fill(0);
      vaultState.name = '';
      vaultState.bytes = null;
      vaultState.rawOriginalBytes = null;
      vaultState.report = null;
      vaultState.reportOriginal = null;
      vaultState.scrubResult = null;
      vaultState.sha256 = '';
      vaultState.hexOffset = 0;
      vaultState.hexSearchMatches = [];
      vaultState.audioPcm = null;
      vaultState.audioPeaks = [];
      vaultState.audioRanges = [];
      const searchInput = $('input-hex-search');
      if (searchInput) searchInput.value = '';
      renderVault();
    }

    return { bind, inspectBytes, wipe, state: vaultState };
  }

  NT.createVaultView = createVaultView;
})(typeof globalThis !== 'undefined' ? globalThis : this);
