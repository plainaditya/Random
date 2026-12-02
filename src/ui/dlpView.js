(function (root) {
  'use strict';

  const NT = root.NullTrace || (root.NullTrace = {});

  function createDlpView(ctx) {
    const {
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
    } = ctx;

    const dlpState = {
      subMode: 'text', // 'text' | 'csv' | 'json'
      strategy: 'pseudonym',
      stripUnicode: true,
      inputName: 'snippet.txt',
      rawText: '',
      excludedIds: new Set(),
      csvActions: {},
      lastResult: null
    };

    function runScanAndSanitize() {
      const text = dlpState.rawText || '';
      const trimmed = text.trim();

      const csvCard = $('dlp-csv-card');
      csvCard.classList.toggle('hidden', dlpState.subMode !== 'csv');

      if (!trimmed) {
        $('dlp-output-text').value = '';
        $('dlp-kpi-crit').textContent = '0';
        $('dlp-kpi-high').textContent = '0';
        $('dlp-kpi-med').textContent = '0';
        $('dlp-kpi-uni').textContent = '0';
        $('dlp-findings-list').innerHTML = '';
        $('dlp-csv-cols').innerHTML = '';
        dlpState.lastResult = null;
        return;
      }

      if (dlpState.subMode === 'csv') {
        const csvInfo = inspectCsvDataset(text);
        const colGrid = $('dlp-csv-cols');
        colGrid.innerHTML = '';

        let highCols = 0;
        csvInfo.columns.forEach((col) => {
          if (!dlpState.csvActions[col.name]) {
            dlpState.csvActions[col.name] = col.recommendedAction;
          }
          if (col.risk === 'high') highCols += 1;

          const row = document.createElement('div');
          row.className = 'csv-col-row';

          const left = document.createElement('div');
          left.style.minWidth = '0';
          const name = document.createElement('div');
          name.className = 'mono';
          name.style.fontWeight = '600';
          name.style.fontSize = '12px';
          name.textContent = col.name;
          const badge = document.createElement('span');
          badge.className = `meta-cat ${col.risk === 'high' ? 'high' : 'low'}`;
          badge.textContent = col.risk === 'high' ? `PII Risk (${col.piiSampleHits} hits)` : 'Safe Column';
          left.appendChild(name);
          left.appendChild(badge);

          const sel = document.createElement('select');
          sel.className = 'select-input';
          sel.style.width = '130px';
          ['keep', 'mask', 'pseudonym', 'hash', 'drop'].forEach((act) => {
            const opt = document.createElement('option');
            opt.value = act;
            opt.textContent = act.toUpperCase();
            sel.appendChild(opt);
          });
          sel.value = dlpState.csvActions[col.name];
          sel.addEventListener('change', () => {
            dlpState.csvActions[col.name] = sel.value;
            runScanAndSanitize();
          });

          row.appendChild(left);
          row.appendChild(sel);
          colGrid.appendChild(row);
        });

        const cleanCsv = sanitizeCsvDataset(text, dlpState.csvActions);
        $('dlp-output-text').value = cleanCsv.csv;
        $('dlp-kpi-crit').textContent = String(highCols);
        $('dlp-kpi-high').textContent = String(cleanCsv.cellsRedacted);
        $('dlp-kpi-med').textContent = String(csvInfo.rowCount);
        $('dlp-kpi-uni').textContent = '0';
        dlpState.lastResult = { sanitizedText: cleanCsv.csv, pseudonymMap: {} };

        const list = $('dlp-findings-list');
        list.innerHTML = '';
        const note = document.createElement('div');
        note.className = 'security-note safe';
        note.textContent = `CSV Mode: ${csvInfo.columns.length} columns × ${csvInfo.rowCount} rows · ${cleanCsv.cellsRedacted} sensitive cells scrubbed cleanly.`;
        list.appendChild(note);
        return;
      }

      if (dlpState.subMode === 'json') {
        try {
          const jsonRes = sanitizeJsonText(text, { strategy: dlpState.strategy });
          const scan = scanSecretsAndPii(text);
          dlpState.lastResult = { sanitizedText: jsonRes.jsonText, scanBefore: scan, pseudonymMap: {} };
          $('dlp-output-text').value = jsonRes.jsonText;
          renderFindingsList(scan);
          return;
        } catch {
          // Fall back gracefully to raw text scan if partial/invalid JSON is being pasted
        }
      }

      const res = sanitizeSecretsAndPii(text, {
        strategy: dlpState.strategy,
        excludedIds: Array.from(dlpState.excludedIds),
        stripUnicode: dlpState.stripUnicode
      });
      dlpState.lastResult = res;
      $('dlp-output-text').value = res.sanitizedText;
      renderFindingsList(res.scanBefore);
    }

    function renderFindingsList(scan) {
      let crit = 0;
      let high = 0;
      let med = 0;
      scan.findings.forEach((f) => {
        if (f.severity === 'critical') crit += 1;
        else if (f.severity === 'high') high += 1;
        else med += 1;
      });
      $('dlp-kpi-crit').textContent = String(crit);
      $('dlp-kpi-high').textContent = String(high);
      $('dlp-kpi-med').textContent = String(med);
      $('dlp-kpi-uni').textContent = String(scan.unicodeThreats.length);

      const list = $('dlp-findings-list');
      list.innerHTML = '';

      if (scan.totalIssues === 0) {
        const clean = document.createElement('div');
        clean.className = 'security-note safe';
        clean.textContent = 'No API keys, passwords, credit cards, PII, or invisible Unicode watermarks detected.';
        list.appendChild(clean);
        return;
      }

      scan.unicodeThreats.forEach((u) => {
        const item = document.createElement('div');
        item.className = 'meta-item';
        const top = document.createElement('div');
        top.className = 'meta-item-top';
        const k = document.createElement('span');
        k.className = 'meta-key';
        k.textContent = `${u.category} (${u.codePoint})`;
        const c = document.createElement('span');
        c.className = `meta-cat ${u.severity === 'critical' ? 'high' : 'medium'}`;
        c.textContent = `offset ${u.index}`;
        top.appendChild(k);
        top.appendChild(c);
        const v = document.createElement('div');
        v.className = 'meta-val';
        v.textContent = u.name;
        item.appendChild(top);
        item.appendChild(v);
        list.appendChild(item);
      });

      scan.findings.forEach((f) => {
        const muted = dlpState.excludedIds.has(f.id);
        const item = document.createElement('div');
        item.className = 'meta-item';
        if (muted) item.style.opacity = '0.5';

        const top = document.createElement('div');
        top.className = 'meta-item-top';
        const k = document.createElement('span');
        k.className = 'meta-key';
        k.textContent = `${f.label} · L${f.line}:${f.column}`;

        const right = document.createElement('div');
        right.style.display = 'flex';
        right.style.gap = '6px';
        right.style.alignItems = 'center';

        const sev = document.createElement('span');
        sev.className = `meta-cat ${f.severity === 'critical' || f.severity === 'high' ? 'high' : 'medium'}`;
        sev.textContent = f.category;

        const muteBtn = document.createElement('button');
        muteBtn.type = 'button';
        muteBtn.className = 'link-btn';
        muteBtn.textContent = muted ? 'Restore' : 'Mute';
        muteBtn.addEventListener('click', () => {
          if (dlpState.excludedIds.has(f.id)) dlpState.excludedIds.delete(f.id);
          else dlpState.excludedIds.add(f.id);
          runScanAndSanitize();
        });

        right.appendChild(sev);
        right.appendChild(muteBtn);
        top.appendChild(k);
        top.appendChild(right);

        const v = document.createElement('div');
        v.className = 'meta-val';
        const preview = f.value.length > 48 ? `${f.value.slice(0, 20)}...${f.value.slice(-10)}` : f.value;
        v.textContent = f.detail ? `${preview} (${f.detail})` : preview;

        item.appendChild(top);
        item.appendChild(v);
        list.appendChild(item);
      });
    }

    function setSubMode(mode) {
      dlpState.subMode = mode;
      document.querySelectorAll('#dlp-mode-segmented .seg-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.dlpMode === mode);
      });
      runScanAndSanitize();
    }

    function loadText(text, name = 'snippet.txt', forceMode = null) {
      dlpState.inputName = name;
      dlpState.rawText = text;
      dlpState.excludedIds.clear();
      dlpState.csvActions = {};
      $('dlp-input-text').value = text;
      if (forceMode) {
        dlpState.subMode = forceMode;
      } else if (/\.csv$/i.test(name)) {
        dlpState.subMode = 'csv';
      } else if (/\.json$/i.test(name)) {
        dlpState.subMode = 'json';
      }
      setSubMode(dlpState.subMode);
    }

    function bind() {
      $('dlp-input-text').addEventListener('input', (e) => {
        dlpState.rawText = e.target.value;
        dlpState.excludedIds.clear();
        runScanAndSanitize();
      });

      document.querySelectorAll('#dlp-mode-segmented .seg-btn').forEach((b) => {
        b.addEventListener('click', () => setSubMode(b.dataset.dlpMode));
      });

      document.querySelectorAll('#dlp-strategy-segmented .seg-btn').forEach((b) => {
        b.addEventListener('click', () => {
          dlpState.strategy = b.dataset.strategy;
          document.querySelectorAll('#dlp-strategy-segmented .seg-btn').forEach((x) => {
            x.classList.toggle('active', x === b);
          });
          runScanAndSanitize();
        });
      });

      $('chk-dlp-unicode').addEventListener('change', (e) => {
        dlpState.stripUnicode = e.target.checked;
        runScanAndSanitize();
      });

      $('btn-dlp-demo-text').addEventListener('click', () => {
        loadText(createDemoSecretsTextSample(), 'prod-incident.env', 'text');
        showToast('Loaded synthetic .env / secrets dump with JWT, AWS, Stripe, Luhn Card & Zero-Width traps', 'info');
      });

      $('btn-dlp-demo-csv').addEventListener('click', () => {
        loadText(createDemoCsvSample(), 'hr-directory.csv', 'csv');
        showToast('Loaded demo HR CSV dataset — configure per-column anonymization below', 'info');
      });

      $('btn-dlp-upload').addEventListener('click', () => $('file-input-dlp').click());
      $('file-input-dlp').addEventListener('change', async (e) => {
        const f = e.target.files && e.target.files[0];
        e.target.value = '';
        if (!f) return;
        const txt = await f.text();
        loadText(txt, f.name);
        showToast(`Scanned ${f.name}`, 'info');
      });

      $('btn-dlp-copy').addEventListener('click', async () => {
        const out = $('dlp-output-text').value;
        if (!out) return;
        try {
          if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
            await navigator.clipboard.writeText(out);
            showToast('Copied sanitized output to clipboard', 'success');
          } else {
            throw new Error('fallback');
          }
        } catch {
          downloadBytes(new TextEncoder().encode(out), `clean-${dlpState.inputName}`, 'text/plain;charset=utf-8');
          showToast('Saved clean output file', 'success');
        }
      });

      $('btn-dlp-download').addEventListener('click', () => {
        const out = $('dlp-output-text').value;
        if (!out) return;
        const ext = dlpState.subMode === 'csv' ? 'csv' : dlpState.subMode === 'json' ? 'json' : 'txt';
        const base = dlpState.inputName.replace(/\.[^.]+$/, '') || 'sanitized';
        downloadBytes(new TextEncoder().encode(out), `${base}-sanitized.${ext}`, 'text/plain;charset=utf-8');
        showToast(`Downloaded ${base}-sanitized.${ext}`, 'success');
      });

      $('btn-dlp-download-map').addEventListener('click', () => {
        if (!dlpState.lastResult) return;
        const payload = {
          generatedAt: new Date().toISOString(),
          fileName: dlpState.inputName,
          strategy: dlpState.strategy,
          pseudonymMap: dlpState.lastResult.pseudonymMap || {}
        };
        const bytes = new TextEncoder().encode(JSON.stringify(payload, null, 2));
        downloadBytes(bytes, 'nulltrace-pseudonym-map.json', 'application/json');
        showToast('Downloaded local Pseudonym Legend (.json)', 'success');
      });

      $('btn-dlp-clear').addEventListener('click', () => wipe());
    }

    function wipe() {
      dlpState.rawText = '';
      dlpState.excludedIds.clear();
      dlpState.csvActions = {};
      dlpState.lastResult = null;
      const inp = $('dlp-input-text');
      const out = $('dlp-output-text');
      if (inp) inp.value = '';
      if (out) out.value = '';
      runScanAndSanitize();
    }

    return {
      bind,
      loadText,
      wipe,
      getSanitizedBytes: () => {
        const out = $('dlp-output-text') ? $('dlp-output-text').value : '';
        return out ? new TextEncoder().encode(out) : null;
      },
      state: dlpState
    };
  }

  NT.createDlpView = createDlpView;
})(typeof globalThis !== 'undefined' ? globalThis : this);
