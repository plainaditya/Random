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
      inspectMediaMetadata,
      scrubMediaMetadata,
      inspectPdfMetadata,
      scrubPdfMetadata,
      inspectSvgMetadata,
      scrubSvgMetadata,
      isPdfBytes,
      isSvgBytes,
      detectMediaFormat,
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
      findNearestCities
    } = ctx;

    const vaultState = {
      name: '',
      mime: '',
      bytes: null,
      sha256: '',
      entropy: 0,
      kind: 'unknown',
      report: null,
      scrubResult: null,
      hexOffset: 0,
      hexSearchMatches: []
    };

    function detectUnifiedType(name, bytes) {
      if (isPdfBytes(bytes) || /\.pdf$/i.test(name)) return 'pdf';
      if (isSvgBytes(bytes) || /\.svg$/i.test(name)) return 'svg';
      const mediaFmt = detectMediaFormat(bytes);
      if (mediaFmt !== 'unknown') return mediaFmt;
      const imgRep = inspectImageMetadata(bytes);
      if (imgRep.format !== 'unknown') return imgRep.format;
      return 'unknown';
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

      if (!hasFile) return;

      const rep = vaultState.report;
      $('vault-file-title').textContent = vaultState.name;
      $('vault-file-meta').textContent = `${rep.format.toUpperCase()} · ${formatBytes(vaultState.bytes.length)} · Entropy ${vaultState.entropy} bits/B`;
      $('vault-sha256').textContent = vaultState.sha256 || 'n/a';

      const pill = $('vault-risk-pill');
      pill.className = `status-pill ${rep.riskLevel === 'clean' ? 'clean' : rep.riskLevel === 'high' ? 'high' : 'medium'}`;
      pill.textContent = rep.tags.length === 0
        ? 'Clean (0 Findings)'
        : `${rep.tags.length} Privacy / Security Finding${rep.tags.length === 1 ? '' : 's'}`;

      // Byte map clickable segments (jumps Hex Inspector right to offset!)
      const mapEl = $('vault-byte-map');
      mapEl.innerHTML = '';
      if (rep.byteMap && rep.byteMap.length > 0) {
        $('vault-byte-map-card').classList.remove('hidden');
        for (const seg of rep.byteMap) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = `byte-seg-btn ${seg.kind}`;
          btn.style.flexGrow = String(Math.max(1, Math.round(Math.sqrt(seg.bytes))));
          btn.textContent = seg.bytes > 64 ? seg.label : '';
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

      // GPS radar if present (e.g., MP4 ©xyz or JPEG EXIF)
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

      // Scrub verification proof
      const proof = $('vault-scrub-proof');
      if (vaultState.scrubResult) {
        proof.classList.remove('hidden');
        const r = vaultState.scrubResult;
        proof.textContent = `Scrubbed cleanly: ${r.removedCount} finding(s) removed (${formatBytes(r.strippedBytes)} sanitized). Re-audit confirms ${r.reportAfter.tags.length} tag(s) remaining.`;
      } else {
        proof.classList.add('hidden');
      }

      renderHexRows();
    }

    async function inspectBytes(name, mime, bytes) {
      if (mime && typeof mime !== 'string' && !bytes) {
        bytes = mime;
        mime = 'application/octet-stream';
      }
      const kind = detectUnifiedType(name, bytes);
      const [hash] = await Promise.all([sha256Hex(bytes)]);
      let report = null;

      if (kind === 'pdf') report = inspectPdfMetadata(bytes);
      else if (kind === 'svg') report = inspectSvgMetadata(bytes);
      else if (kind === 'mp4' || kind === 'wav' || kind === 'mp3') report = inspectMediaMetadata(bytes);
      else report = inspectImageMetadata(bytes);

      vaultState.name = name;
      vaultState.mime = mime || 'application/octet-stream';
      vaultState.bytes = bytes;
      vaultState.sha256 = hash;
      vaultState.entropy = computeByteEntropy(bytes);
      vaultState.kind = kind;
      vaultState.report = report;
      vaultState.scrubResult = null;
      vaultState.hexOffset = 0;
      vaultState.hexSearchMatches = [];
      const searchInput = $('input-hex-search');
      if (searchInput) searchInput.value = '';

      renderVault();
    }

    function runVaultScrub() {
      if (!vaultState.bytes) return;
      let res = null;
      if (vaultState.kind === 'pdf') res = scrubPdfMetadata(vaultState.bytes);
      else if (vaultState.kind === 'svg') res = scrubSvgMetadata(vaultState.bytes);
      else if (vaultState.kind === 'mp4' || vaultState.kind === 'wav' || vaultState.kind === 'mp3') {
        res = scrubMediaMetadata(vaultState.bytes);
      } else if (vaultState.kind === 'jpeg' || vaultState.kind === 'png' || vaultState.kind === 'webp') {
        res = scrubImageMetadata(vaultState.bytes, { preserveColorProfile: true });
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

      $('btn-hex-prev').addEventListener('click', () => {
        vaultState.hexOffset = Math.max(0, vaultState.hexOffset - 512);
        renderHexRows();
      });
      $('btn-hex-next').addEventListener('click', () => {
        if (!vaultState.bytes) return;
        vaultState.hexOffset = Math.min(Math.max(0, vaultState.bytes.length - 16), vaultState.hexOffset + 512);
        renderHexRows();
      });
      $('btn-hex-search').addEventListener('click', () => {
        if (!vaultState.bytes) return;
        const q = $('input-hex-search').value;
        const matches = searchBinaryPattern(vaultState.bytes, q, 20);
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
      if (vaultState.bytes && typeof vaultState.bytes.fill === 'function') vaultState.bytes.fill(0);
      vaultState.name = '';
      vaultState.bytes = null;
      vaultState.report = null;
      vaultState.scrubResult = null;
      vaultState.sha256 = '';
      vaultState.hexOffset = 0;
      vaultState.hexSearchMatches = [];
      const searchInput = $('input-hex-search');
      if (searchInput) searchInput.value = '';
      renderVault();
    }

    return { bind, inspectBytes, wipe, state: vaultState };
  }

  NT.createVaultView = createVaultView;
})(typeof globalThis !== 'undefined' ? globalThis : this);
