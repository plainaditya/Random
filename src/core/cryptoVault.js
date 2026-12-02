(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.NullTrace = root.NullTrace || {};
    Object.assign(root.NullTrace, factory());
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const utf8Encoder = new TextEncoder();
  const utf8Decoder = new TextDecoder('utf-8');

  function getSubtle() {
    const c = typeof globalThis !== 'undefined' ? globalThis.crypto : null;
    if (!c || !c.subtle) {
      throw new Error('Web Crypto AES-GCM requires HTTPS, localhost, or Node WebCrypto.');
    }
    return c;
  }

  function bytesToBase64(bytes) {
    if (typeof Buffer !== 'undefined') {
      return Buffer.from(bytes).toString('base64');
    }
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  function base64ToBytes(b64) {
    if (typeof Buffer !== 'undefined') {
      return new Uint8Array(Buffer.from(b64, 'base64'));
    }
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  async function deriveAesKey(passphrase, salt, iterations, usages) {
    const c = getSubtle();
    const baseKey = await c.subtle.importKey(
      'raw',
      utf8Encoder.encode(String(passphrase)),
      'PBKDF2',
      false,
      ['deriveKey']
    );
    return c.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt,
        iterations,
        hash: 'SHA-256'
      },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      usages
    );
  }

  /**
   * Encrypts any binary payload + filename metadata using PBKDF2-SHA256 + AES-256-GCM authenticated encryption.
   */
  async function encryptToEnvelope(payloadBytes, passphrase, meta = {}) {
    if (!passphrase || String(passphrase).length < 4) {
      throw new Error('Passphrase must be at least 4 characters.');
    }
    const c = getSubtle();
    const bytes = payloadBytes instanceof Uint8Array ? payloadBytes : new Uint8Array(payloadBytes);
    const iterations = Math.max(10000, Number(meta.iterations) || 250000);
    const salt = c.getRandomValues(new Uint8Array(16));
    const iv = c.getRandomValues(new Uint8Array(12));
    const key = await deriveAesKey(passphrase, salt, iterations, ['encrypt']);

    // Pack fileName/mime metadata inside ciphertext too so even filenames remain encrypted!
    const innerHeader = utf8Encoder.encode(
      JSON.stringify({
        fileName: meta.fileName || 'sanitized-output.bin',
        mime: meta.mime || 'application/octet-stream'
      })
    );
    const packed = new Uint8Array(4 + innerHeader.length + bytes.length);
    new DataView(packed.buffer).setUint32(0, innerHeader.length, false);
    packed.set(innerHeader, 4);
    packed.set(bytes, 4 + innerHeader.length);

    const cipherBuf = await c.subtle.encrypt({ name: 'AES-GCM', iv }, key, packed);
    const cipherBytes = new Uint8Array(cipherBuf);

    const envelope = {
      format: 'nulltrace-aes256gcm',
      version: 1,
      kdf: 'PBKDF2-SHA256',
      iterations,
      saltB64: bytesToBase64(salt),
      ivB64: bytesToBase64(iv),
      cipherB64: bytesToBase64(cipherBytes),
      byteLength: bytes.length,
      createdAt: new Date().toISOString()
    };

    const jsonStr = JSON.stringify(envelope, null, 2);
    return {
      envelope,
      jsonStr,
      bytes: utf8Encoder.encode(jsonStr)
    };
  }

  /**
   * Decrypts a NullTrace AES-256-GCM JSON envelope back into original payload bytes + metadata.
   */
  async function decryptFromEnvelope(envelopeOrText, passphrase) {
    const env = typeof envelopeOrText === 'string'
      ? JSON.parse(envelopeOrText)
      : envelopeOrText;
    if (!env || env.format !== 'nulltrace-aes256gcm' || !env.saltB64 || !env.ivB64 || !env.cipherB64) {
      throw new Error('Invalid NullTrace encrypted envelope format.');
    }

    const salt = base64ToBytes(env.saltB64);
    const iv = base64ToBytes(env.ivB64);
    const cipherBytes = base64ToBytes(env.cipherB64);
    const iterations = Number(env.iterations) || 250000;
    const key = await deriveAesKey(passphrase, salt, iterations, ['decrypt']);

    let plainBuf;
    try {
      plainBuf = await getSubtle().subtle.decrypt({ name: 'AES-GCM', iv }, key, cipherBytes);
    } catch {
      throw new Error('Decryption failed: incorrect passphrase or corrupted ciphertext.');
    }

    const packed = new Uint8Array(plainBuf);
    if (packed.length < 4) throw new Error('Corrupt decrypted payload.');
    const hdrLen = new DataView(packed.buffer, packed.byteOffset, packed.byteLength).getUint32(0, false);
    if (4 + hdrLen > packed.length) throw new Error('Invalid encrypted payload header.');

    const header = JSON.parse(utf8Decoder.decode(packed.subarray(4, 4 + hdrLen)));
    const payload = packed.slice(4 + hdrLen);

    return {
      bytes: payload,
      fileName: header.fileName || 'decrypted-file',
      mime: header.mime || 'application/octet-stream'
    };
  }

  function escHtml(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /**
   * Packages an encrypted .ntenc envelope inside a standalone offline dark-mode HTML decryptor file.
   */
  function buildSelfDecryptingHtmlEnvelope(envelope, label = 'Encrypted Document') {
    const safeEnvJson = JSON.stringify(envelope).replace(/</g, '\\u003c');
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1.0" />
  <title>NullTrace Encrypted Package — ${escHtml(label)}</title>
  <style>
    body{margin:0;min-height:100vh;display:grid;place-items:center;background:#090b10;color:#f1f5f9;font-family:Inter,system-ui,sans-serif;padding:20px}
    .box{width:min(460px,100%);background:#10141c;border:1px solid rgba(255,255,255,.1);border-radius:14px;padding:24px;box-shadow:0 24px 60px rgba(0,0,0,.6)}
    h1{margin:0 0 8px;font-size:19px} p{color:#94a3b8;font-size:13px;line-height:1.5;margin:0 0 16px}
    .meta{font-family:monospace;font-size:11.5px;background:#090b10;border:1px solid rgba(255,255,255,.07);border-radius:8px;padding:10px;color:#38bdf8;margin-bottom:14px}
    input{width:100%;box-sizing:border-box;padding:10px 12px;border-radius:8px;border:1px solid rgba(255,255,255,.15);background:#0c0f15;color:#fff;font-size:14px;margin-bottom:12px}
    button{width:100%;padding:11px;border-radius:8px;border:0;background:linear-gradient(135deg,#0284c7,#0ea5e9);color:#fff;font-weight:700;cursor:pointer;font-size:13.5px}
    #status{margin-top:12px;font-size:12.5px;min-height:18px}
    #preview img{max-width:100%;margin-top:12px;border-radius:8px;border:1px solid rgba(255,255,255,.12)}
  </style>
</head>
<body>
  <div class="box">
    <h1>NullTrace AES-256-GCM Package</h1>
    <p>100% client-side Web Crypto decryption. Passphrase never leaves your device.</p>
    <div class="meta">Cipher: PBKDF2-SHA256 (${Number(envelope.iterations)} rounds) + AES-256-GCM<br/>Payload Bytes: ${Number(envelope.byteLength)} B</div>
    <input id="pw" type="password" placeholder="Enter decryption passphrase..." />
    <button id="unlock" type="button">Decrypt &amp; Download Clean File</button>
    <div id="status"></div>
    <div id="preview"></div>
  </div>
  <script>
    const ENV = ${safeEnvJson};
    const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
    document.getElementById('unlock').addEventListener('click', async () => {
      const status = document.getElementById('status');
      const pw = document.getElementById('pw').value;
      status.style.color = '#94a3b8';
      status.textContent = 'Deriving key and verifying GCM tag...';
      try {
        const enc = new TextEncoder();
        const base = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveKey']);
        const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: b64(ENV.saltB64), iterations: ENV.iterations, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
        const buf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(ENV.ivB64) }, key, b64(ENV.cipherB64));
        const p = new Uint8Array(buf);
        const hLen = new DataView(p.buffer).getUint32(0, false);
        const hdr = JSON.parse(new TextDecoder().decode(p.subarray(4, 4 + hLen)));
        const fileBytes = p.slice(4 + hLen);
        const blob = new Blob([fileBytes], { type: hdr.mime || 'application/octet-stream' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = hdr.fileName || 'decrypted-file';
        document.body.appendChild(a);
        a.click();
        a.remove();
        status.style.color = '#34d399';
        status.textContent = 'Decrypted cleanly: ' + hdr.fileName + ' (' + fileBytes.length + ' B)';
        const prev = document.getElementById('preview');
        prev.innerHTML = '';
        if ((hdr.mime || '').startsWith('image/')) {
          const img = document.createElement('img');
          img.src = url;
          prev.appendChild(img);
        }
      } catch (e) {
        status.style.color = '#f87171';
        status.textContent = 'Incorrect passphrase or integrity check failed.';
      }
    });
  </script>
</body>
</html>`;
  }

  return {
    encryptToEnvelope,
    decryptFromEnvelope,
    buildSelfDecryptingHtmlEnvelope
  };
});
