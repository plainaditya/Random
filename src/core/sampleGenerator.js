(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./metadata'));
  } else {
    root.NullTrace = root.NullTrace || {};
    Object.assign(root.NullTrace, factory(root.NullTrace));
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (deps) {
  'use strict';

  const { injectPngTextChunks, injectJpegApp1 } = deps;
  const asciiEncoder = new TextEncoder();

  /**
   * Constructs a standards-compliant Big-Endian TIFF/EXIF APP1 payload (including 'Exif\0\0')
   * with IFD0, ExifIFD, and GPSInfoIFD tags. Works in both Browser and Node tests.
   */
  function buildSampleExifPayload(options = {}) {
    const make = options.make || 'Leica Camera AG';
    const model = options.model || 'Q3 Digital Studio';
    const software = options.software || 'Firmware 2.4.1 (Desktop)';
    const artist = options.artist || 'Aditya Demo Profile';
    const dateTime = options.dateTime || '2026:11:30 14:22:09';
    const serial = options.serial || 'SN-884920-PRIV';
    const latRef = options.latRef || 'N';
    const lonRef = options.lonRef || 'E';
    // Default: 28° 36' 50.18" N, 77° 12' 32.48" E
    const latDms = options.latDms || [[28, 1], [36, 1], [5018, 100]];
    const lonDms = options.lonDms || [[77, 1], [12, 1], [3248, 100]];

    const chunks = [];
    const dataArea = [];
    let dataCursor = 0;

    // Reserve fixed header + 3 IFDs first, compute offsets dynamically
    function allocAscii(str) {
      const encoded = asciiEncoder.encode(`${str}\0`);
      const pad = encoded.length % 2 === 1 ? 1 : 0;
      const buf = new Uint8Array(encoded.length + pad);
      buf.set(encoded, 0);
      return { buf, count: encoded.length };
    }

    function allocRationals(pairs) {
      const buf = new Uint8Array(pairs.length * 8);
      const v = new DataView(buf.buffer);
      pairs.forEach(([num, den], i) => {
        v.setUint32(i * 8, num >>> 0, false);
        v.setUint32(i * 8 + 4, den >>> 0, false);
      });
      return { buf, count: pairs.length };
    }

    const ifd0Entries = [
      { tag: 0x010f, type: 2, ...allocAscii(make) },
      { tag: 0x0110, type: 2, ...allocAscii(model) },
      { tag: 0x0112, type: 3, count: 1, inlineVal: 1 },
      { tag: 0x0131, type: 2, ...allocAscii(software) },
      { tag: 0x0132, type: 2, ...allocAscii(dateTime) },
      { tag: 0x013b, type: 2, ...allocAscii(artist) },
      { tag: 0x8769, type: 4, count: 1, ptrTarget: 'exif' },
      { tag: 0x8825, type: 4, count: 1, ptrTarget: 'gps' }
    ];

    const exifEntries = [
      { tag: 0x9003, type: 2, ...allocAscii(dateTime) },
      { tag: 0x9004, type: 2, ...allocAscii(dateTime) },
      { tag: 0xa431, type: 2, ...allocAscii(serial) }
    ];

    const gpsEntries = [
      { tag: 0x0001, type: 2, count: 2, inlineAscii: latRef },
      { tag: 0x0002, type: 5, ...allocRationals(latDms) },
      { tag: 0x0003, type: 2, count: 2, inlineAscii: lonRef },
      { tag: 0x0004, type: 5, ...allocRationals(lonDms) },
      { tag: 0x001d, type: 2, ...allocAscii('2026:11:30') }
    ];

    const tiffHeaderSize = 8;
    const ifd0Size = 2 + ifd0Entries.length * 12 + 4;
    const exifIfdOffset = tiffHeaderSize + ifd0Size;
    const exifSize = 2 + exifEntries.length * 12 + 4;
    const gpsIfdOffset = exifIfdOffset + exifSize;
    const gpsSize = 2 + gpsEntries.length * 12 + 4;
    const dataStartOffset = gpsIfdOffset + gpsSize;

    dataCursor = dataStartOffset;

    function assignOffsets(entries) {
      for (const e of entries) {
        if (e.buf) {
          if (e.buf.length <= 4) {
            e.inlineBytes = e.buf;
          } else {
            e.offset = dataCursor;
            dataArea.push(e.buf);
            dataCursor += e.buf.length;
          }
        }
      }
    }

    assignOffsets(ifd0Entries);
    assignOffsets(exifEntries);
    assignOffsets(gpsEntries);

    const tiffLength = dataCursor;
    const payload = new Uint8Array(6 + tiffLength);
    // 'Exif\0\0'
    payload[0] = 0x45;
    payload[1] = 0x78;
    payload[2] = 0x69;
    payload[3] = 0x66;
    payload[4] = 0x00;
    payload[5] = 0x00;

    const tiff = payload.subarray(6);
    const view = new DataView(payload.buffer, payload.byteOffset + 6, tiffLength);

    // TIFF Header: 'MM' (0x4D4D), 42, IFD0 offset = 8
    tiff[0] = 0x4d;
    tiff[1] = 0x4d;
    view.setUint16(2, 0x002a, false);
    view.setUint32(4, tiffHeaderSize, false);

    function writeIfd(offset, entries) {
      view.setUint16(offset, entries.length, false);
      entries.forEach((e, idx) => {
        const pos = offset + 2 + idx * 12;
        view.setUint16(pos, e.tag, false);
        view.setUint16(pos + 2, e.type, false);
        view.setUint32(pos + 4, e.count, false);
        if (e.ptrTarget === 'exif') {
          view.setUint32(pos + 8, exifIfdOffset, false);
        } else if (e.ptrTarget === 'gps') {
          view.setUint32(pos + 8, gpsIfdOffset, false);
        } else if (e.inlineVal !== undefined) {
          if (e.type === 3) view.setUint16(pos + 8, e.inlineVal, false);
          else view.setUint32(pos + 8, e.inlineVal, false);
        } else if (e.inlineAscii) {
          tiff[pos + 8] = e.inlineAscii.charCodeAt(0);
          tiff[pos + 9] = 0;
        } else if (e.inlineBytes) {
          tiff.set(e.inlineBytes, pos + 8);
        } else {
          view.setUint32(pos + 8, e.offset, false);
        }
      });
      view.setUint32(offset + 2 + entries.length * 12, 0, false);
    }

    writeIfd(tiffHeaderSize, ifd0Entries);
    writeIfd(exifIfdOffset, exifEntries);
    writeIfd(gpsIfdOffset, gpsEntries);

    let writePos = dataStartOffset;
    for (const buf of dataArea) {
      tiff.set(buf, writePos);
      writePos += buf.length;
    }

    void chunks;
    return payload;
  }

  function canvasToUint8Array(canvas, mime, quality) {
    return new Promise((resolve, reject) => {
      canvas.toBlob(
        async (blob) => {
          if (!blob) {
            reject(new Error('Failed to encode sample image.'));
            return;
          }
          const buf = await blob.arrayBuffer();
          resolve(new Uint8Array(buf));
        },
        mime,
        quality
      );
    });
  }

  async function createDemoScreenshotSample() {
    const w = 1200;
    const h = 760;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');

    // Dark dashboard background
    ctx.fillStyle = '#0d1117';
    ctx.fillRect(0, 0, w, h);

    // Top bar
    ctx.fillStyle = '#161b22';
    ctx.fillRect(0, 0, w, 64);
    ctx.fillStyle = '#30363d';
    ctx.fillRect(0, 63, w, 1);

    ctx.fillStyle = '#f0f6fc';
    ctx.font = '700 20px Inter, system-ui, sans-serif';
    ctx.fillText('Acme Cloud Console — Production Incident #4812', 32, 40);

    ctx.fillStyle = '#f59e0b';
    ctx.font = '600 13px "JetBrains Mono", Consolas, monospace';
    ctx.fillText('ENV: prod-ap-south-1', 960, 38);

    // Left metric cards
    const cards = [
      { title: 'BILLING ACCOUNT', main: 'aditya.internal@example.dev', sub: 'Owner ID: usr_9920144' },
      { title: 'PRIMARY PAYMENT CARD', main: 'VISA •••• •••• •••• 4829', sub: 'Exp 09/29 · Billing ZIP 110001' },
      { title: 'NODE PRIVATE IP', main: '10.42.118.94:8443', sub: 'SSH Bastion: bastion-del-02.internal' }
    ];

    cards.forEach((c, idx) => {
      const cx = 32 + idx * 384;
      const cy = 96;
      ctx.fillStyle = '#161b22';
      ctx.strokeStyle = '#30363d';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(cx, cy, 360, 146, 12);
      else ctx.rect(cx, cy, 360, 146);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#8b949e';
      ctx.font = '600 11px Inter, system-ui, sans-serif';
      ctx.fillText(c.title, cx + 22, cy + 32);

      ctx.fillStyle = '#f0f6fc';
      ctx.font = '600 18px "JetBrains Mono", Consolas, monospace';
      ctx.fillText(c.main, cx + 22, cy + 74);

      ctx.fillStyle = '#7d8590';
      ctx.font = '400 13px Inter, system-ui, sans-serif';
      ctx.fillText(c.sub, cx + 22, cy + 114);
    });

    // API Secrets & Error Log panel
    ctx.fillStyle = '#161b22';
    ctx.strokeStyle = '#30363d';
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(32, 272, 1136, 444, 12);
    else ctx.rect(32, 272, 1136, 444);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#f0f6fc';
    ctx.font = '600 16px Inter, system-ui, sans-serif';
    ctx.fillText('Active Deployment Environment & Debug Trace (Sample Dummy Values)', 56, 314);

    const lines = [
      { k: 'STRIPE_LIVE_SECRET', v: 'sk_live_sample_99481029384aBcDeFgHiJkLm', warn: true },
      { k: 'DATABASE_URL', v: 'postgres://svc_admin:Tr0ub4dor&3@db-prod.internal:5432/core', warn: true },
      { k: 'WEBHOOK_SIGNING_KEY', v: 'whsec_sample_77f902a11c8b34e092a11c8b', warn: true },
      { k: 'SUPPORT_PHONE_ONCALL', v: '+91-98100-55519 (Primary Incident Lead)', warn: true },
      { k: 'HTTP_STATUS_TRACE', v: '502 Bad Gateway at upstream /v2/checkout/verify (latency: 1842ms)', warn: false },
      { k: 'SUGGESTED_ACTION', v: 'Redact lines 1-4 above with Pixelate or Solid Blackout before sharing!', warn: false }
    ];

    lines.forEach((line, idx) => {
      const ly = 368 + idx * 54;
      ctx.fillStyle = '#0d1117';
      ctx.fillRect(56, ly - 24, 1088, 42);
      ctx.fillStyle = line.warn ? '#f87171' : '#38bdf8';
      ctx.font = '600 13px "JetBrains Mono", Consolas, monospace';
      ctx.fillText(line.k, 72, ly + 2);

      ctx.fillStyle = line.warn ? '#fde68a' : '#c9d1d9';
      ctx.font = '400 14px "JetBrains Mono", Consolas, monospace';
      ctx.fillText(line.v, 290, ly + 2);
    });

    const rawPng = await canvasToUint8Array(canvas, 'image/png', 1);
    const taggedPng = injectPngTextChunks(rawPng, [
      ['Author', 'Aditya (Local Workstation)'],
      ['WorkspacePath', 'C:\\Users\\aditya\\Projects\\prod-billing'],
      ['Software', 'Screenshot Capture Tool v4.2'],
      ['Comment', 'Contains dummy secrets & hidden PNG tEXt metadata chunks for NullTrace testing']
    ]);

    return { name: 'prod-console-leak.png', mime: 'image/png', bytes: taggedPng };
  }

  async function createDemoGpsPhotoSample() {
    const w = 1200;
    const h = 800;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');

    // Atmospheric twilight architectural scene
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#0f172a');
    sky.addColorStop(0.52, '#312e81');
    sky.addColorStop(0.82, '#c2410c');
    sky.addColorStop(1, '#1c1917');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    // Glowing sun/moon disc
    const sun = ctx.createRadialGradient(840, 310, 10, 840, 310, 160);
    sun.addColorStop(0, 'rgba(254, 240, 138, 0.95)');
    sun.addColorStop(0.35, 'rgba(251, 146, 60, 0.45)');
    sun.addColorStop(1, 'rgba(251, 146, 60, 0)');
    ctx.fillStyle = sun;
    ctx.fillRect(620, 100, 440, 440);

    // Architectural skyline silhouettes
    const towers = [
      [60, 420, 140, 380],
      [215, 320, 165, 480],
      [395, 460, 125, 340],
      [535, 250, 180, 550],
      [735, 385, 150, 415],
      [905, 290, 190, 510]
    ];
    towers.forEach(([x, y, tw, th], idx) => {
      ctx.fillStyle = idx % 2 === 0 ? '#0b101b' : '#111827';
      ctx.fillRect(x, y, tw, th);
      ctx.fillStyle = 'rgba(253, 224, 71, 0.35)';
      for (let wy = y + 24; wy < y + th - 60; wy += 28) {
        for (let wx = x + 18; wx < x + tw - 22; wx += 24) {
          if ((wx + wy + idx * 7) % 5 !== 0) {
            ctx.fillRect(wx, wy, 10, 14);
          }
        }
      }
    });

    // Subtle camera overlay caption
    ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
    ctx.fillRect(28, 28, 490, 68);
    ctx.fillStyle = '#f8fafc';
    ctx.font = '600 16px Inter, system-ui, sans-serif';
    ctx.fillText('Sample Photo with Embedded EXIF + GPS Coordinates', 46, 56);
    ctx.fillStyle = '#fbbf24';
    ctx.font = '500 12px "JetBrains Mono", Consolas, monospace';
    ctx.fillText('28.613939° N, 77.209022° E · Leica Q3 · SN-884920-PRIV', 46, 80);

    const rawJpeg = await canvasToUint8Array(canvas, 'image/jpeg', 0.9);
    const exifPayload = buildSampleExifPayload();
    const taggedJpeg = injectJpegApp1(rawJpeg, exifPayload);

    return { name: 'architectural-photo-gps.jpg', mime: 'image/jpeg', bytes: taggedJpeg };
  }

  return {
    buildSampleExifPayload,
    createDemoScreenshotSample,
    createDemoGpsPhotoSample
  };
});
