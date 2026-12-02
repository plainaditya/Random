(function (root) {
  'use strict';

  const NT = root.NullTrace || (root.NullTrace = {});

  function createCryptoModal(ctx) {
    const {
      $,
      formatBytes,
      showToast,
      downloadBytes,
      encryptToEnvelope,
      decryptFromEnvelope,
      buildSelfDecryptingHtmlEnvelope,
      getActivePayload,
      onOpenDecryptedBytes
    } = ctx;

    let pendingEncFile = null;
    let lastDecrypted = null;

    function open(initialTab = 'encrypt') {
      const m = $('crypto-modal');
      if (!m) return;
      m.classList.remove('hidden');
      setTab(initialTab);
      refreshTargetInfo();
    }

    function close() {
      const m = $('crypto-modal');
      if (m) m.classList.add('hidden');
    }

    function isOpen() {
      const m = $('crypto-modal');
      return Boolean(m && !m.classList.contains('hidden'));
    }

    function setTab(tab) {
      const isEnc = tab === 'encrypt';
      $('crypto-tab-encrypt').classList.toggle('active', isEnc);
      $('crypto-tab-decrypt').classList.toggle('active', !isEnc);
      $('crypto-pane-encrypt').classList.toggle('hidden', !isEnc);
      $('crypto-pane-decrypt').classList.toggle('hidden', isEnc);
    }

    async function refreshTargetInfo() {
      const infoEl = $('crypto-target-info');
      const target = await getActivePayload();
      if (!target) {
        infoEl.textContent = 'No active clean output ready. Load a file in Studio, Vault, or Secrets Scanner first.';
        $('btn-crypto-download-ntenc').disabled = true;
        $('btn-crypto-download-html').disabled = true;
      } else {
        infoEl.textContent = `Target Payload: ${target.fileName} (${formatBytes(target.bytes.length)} · ${target.mime})`;
        $('btn-crypto-download-ntenc').disabled = false;
        $('btn-crypto-download-html').disabled = false;
      }
    }

    async function runEncrypt(asHtml) {
      const p1 = $('input-crypto-pass-enc').value;
      const p2 = $('input-crypto-pass-confirm').value;
      if (p1.length < 4) {
        showToast('Enter a passphrase with at least 4 characters.', 'warn');
        return;
      }
      if (p1 !== p2) {
        showToast('Passphrases do not match.', 'error');
        return;
      }
      const target = await getActivePayload();
      if (!target) {
        showToast('No payload available to encrypt.', 'warn');
        return;
      }

      try {
        const res = await encryptToEnvelope(target.bytes, p1, {
          fileName: target.fileName,
          mime: target.mime
        });
        const base = target.fileName.replace(/\.[^.]+$/, '') || 'nulltrace-package';
        if (asHtml) {
          const html = buildSelfDecryptingHtmlEnvelope(res.envelope, target.fileName);
          downloadBytes(new TextEncoder().encode(html), `${base}-unlock.html`, 'text/html;charset=utf-8');
          showToast(`Saved self-decrypting AES-256-GCM HTML package (${base}-unlock.html)`, 'success');
        } else {
          downloadBytes(res.bytes, `${base}.ntenc`, 'application/json');
          showToast(`Saved encrypted AES-256-GCM envelope (${base}.ntenc)`, 'success');
        }
      } catch (err) {
        showToast(err.message || 'Encryption failed', 'error');
      }
    }

    function bind() {
      const modal = $('crypto-modal');
      if (!modal) return;

      $('btn-close-crypto').addEventListener('click', close);
      modal.addEventListener('click', (e) => {
        if (e.target === modal) close();
      });

      $('crypto-tab-encrypt').addEventListener('click', () => setTab('encrypt'));
      $('crypto-tab-decrypt').addEventListener('click', () => setTab('decrypt'));

      $('btn-crypto-download-ntenc').addEventListener('click', () => runEncrypt(false));
      $('btn-crypto-download-html').addEventListener('click', () => runEncrypt(true));

      $('btn-crypto-open-ntenc').addEventListener('click', () => $('file-input-ntenc').click());
      $('file-input-ntenc').addEventListener('change', async (e) => {
        const f = e.target.files && e.target.files[0];
        e.target.value = '';
        if (!f) return;
        pendingEncFile = { name: f.name, text: await f.text() };
        $('crypto-dec-file-label').textContent = `Loaded: ${f.name} (${formatBytes(pendingEncFile.text.length)})`;
        $('crypto-dec-result').classList.add('hidden');
        lastDecrypted = null;
      });

      $('btn-crypto-decrypt').addEventListener('click', async () => {
        if (!pendingEncFile) {
          showToast('Choose a .ntenc encrypted envelope file first.', 'warn');
          return;
        }
        const pw = $('input-crypto-pass-dec').value;
        if (!pw) {
          showToast('Enter the decryption passphrase.', 'warn');
          return;
        }
        try {
          const dec = await decryptFromEnvelope(pendingEncFile.text, pw);
          lastDecrypted = dec;
          $('crypto-dec-result').classList.remove('hidden');
          $('crypto-dec-summary').textContent = `Unlocked cleanly: ${dec.fileName} (${formatBytes(dec.bytes.length)} · ${dec.mime})`;
          showToast(`Verified & decrypted ${dec.fileName}`, 'success');
        } catch (err) {
          showToast(err.message || 'Decryption failed', 'error');
        }
      });

      $('btn-crypto-dec-download').addEventListener('click', () => {
        if (!lastDecrypted) return;
        downloadBytes(lastDecrypted.bytes, lastDecrypted.fileName, lastDecrypted.mime);
      });

      $('btn-crypto-dec-open').addEventListener('click', async () => {
        if (!lastDecrypted) return;
        close();
        if (onOpenDecryptedBytes) {
          await onOpenDecryptedBytes(lastDecrypted.fileName, lastDecrypted.mime, lastDecrypted.bytes);
        }
      });
    }

    function wipe() {
      pendingEncFile = null;
      lastDecrypted = null;
      if ($('input-crypto-pass-enc')) $('input-crypto-pass-enc').value = '';
      if ($('input-crypto-pass-confirm')) $('input-crypto-pass-confirm').value = '';
      if ($('input-crypto-pass-dec')) $('input-crypto-pass-dec').value = '';
      if ($('crypto-dec-result')) $('crypto-dec-result').classList.add('hidden');
    }

    return { bind, open, close, isOpen, wipe };
  }

  NT.createCryptoModal = createCryptoModal;
})(typeof globalThis !== 'undefined' ? globalThis : this);
