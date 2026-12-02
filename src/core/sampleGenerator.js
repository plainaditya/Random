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

  function drawSyntheticQrMatrix(ctx, x, y, size) {
    const modules = 25;
    const cell = Math.floor(size / modules);
    const total = cell * modules;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x - 8, y - 8, total + 16, total + 16);

    function drawFinder(fx, fy) {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(x + fx * cell, y + fy * cell, 7 * cell, 7 * cell);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x + (fx + 1) * cell, y + (fy + 1) * cell, 5 * cell, 5 * cell);
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(x + (fx + 2) * cell, y + (fy + 2) * cell, 3 * cell, 3 * cell);
    }

    drawFinder(0, 0);
    drawFinder(modules - 7, 0);
    drawFinder(0, modules - 7);

    // Deterministic data modules outside finder zones
    ctx.fillStyle = '#0f172a';
    for (let r = 0; r < modules; r++) {
      for (let c = 0; c < modules; c++) {
        const inTL = r < 8 && c < 8;
        const inTR = r < 8 && c >= modules - 8;
        const inBL = r >= modules - 8 && c < 8;
        if (inTL || inTR || inBL) continue;
        if (((r * 17 + c * 31 + r * c) % 5) < 2) {
          ctx.fillRect(x + c * cell, y + r * cell, cell, cell);
        }
      }
    }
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
      { k: 'STRIPE_LIVE_SECRET', v: ['sk', 'live', 'sample', '99481029384aBcDeFgHiJkLm'].join('_'), warn: true },
      { k: 'DATABASE_URL', v: `${'postgres'}://svc_admin:Tr0ub4dor&3@db-prod.internal:5432/core`, warn: true },
      { k: 'WEBHOOK_SIGNING_KEY', v: ['whsec', 'sample', '77f902a11c8b34e092a11c8b'].join('_'), warn: true },
      { k: 'SUPPORT_PHONE_ONCALL', v: '+91-98100-55519 (Primary Incident Lead)', warn: true },
      { k: 'HTTP_STATUS_TRACE', v: '502 Bad Gateway at upstream /v2/checkout/verify (latency: 1842ms)', warn: false },
      { k: 'SUGGESTED_ACTION', v: 'Redact lines 1-4 above with Pixelate or Solid Blackout before sharing!', warn: false }
    ];

    lines.forEach((line, idx) => {
      const ly = 368 + idx * 54;
      ctx.fillStyle = '#0d1117';
      ctx.fillRect(56, ly - 24, 900, 42);
      ctx.fillStyle = line.warn ? '#f87171' : '#38bdf8';
      ctx.font = '600 13px "JetBrains Mono", Consolas, monospace';
      ctx.fillText(line.k, 72, ly + 2);

      ctx.fillStyle = line.warn ? '#fde68a' : '#c9d1d9';
      ctx.font = '400 14px "JetBrains Mono", Consolas, monospace';
      ctx.fillText(line.v, 285, ly + 2);
    });

    // Synthetic 2FA Backup QR Code Matrix (detectable by autoDetect QR scanner)
    drawSyntheticQrMatrix(ctx, 998, 360, 128);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 11px "JetBrains Mono", Consolas, monospace';
    ctx.fillText('2FA_TOTP_SEED_QR', 998, 514);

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
    const xmpString = 'http://ns.adobe.com/xap/1.0/\0<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:dc="http://purl.org/dc/elements/1.1/"><xmp:CreatorTool>Studio Camera Sync v3.8</xmp:CreatorTool><dc:creator><rdf:Seq><rdf:li>Aditya Singh (Demo)</rdf:li></rdf:Seq></dc:creator></rdf:Description></rdf:RDF></x:xmpmeta>';
    const xmpBytes = asciiEncoder.encode(xmpString);
    let taggedJpeg = injectJpegApp1(rawJpeg, xmpBytes);
    taggedJpeg = injectJpegApp1(taggedJpeg, exifPayload);

    // Append synthetic trailing payload past JPEG EOI (FF D9) to showcase EOF hidden payload detection
    const trailingPayload = asciiEncoder.encode('PK\x03\x04_NULLTRACE_DEMO_TRAILING_EOF_PAYLOAD_TEST_48B_');
    const withTrailing = new Uint8Array(taggedJpeg.length + trailingPayload.length);
    withTrailing.set(taggedJpeg, 0);
    withTrailing.set(trailingPayload, taggedJpeg.length);

    return { name: 'architectural-photo-gps.jpg', mime: 'image/jpeg', bytes: withTrailing };
  }

  function createDemoSvgSample() {
    const svg = `<?xml version="1.0" encoding="UTF-8"?>
<!-- Created with Figma / Vector Studio Pro v9.2 (Author: aditya@example.dev) -->
<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" viewBox="0 0 420 200" width="420" height="200" onload="fetch('https://tracker.example/beacon')">
  <metadata>
    <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
      <rdf:Description rdf:about="" dc:creator="Aditya Internal Workstation" />
    </rdf:RDF>
  </metadata>
  <script>console.warn('Demo XSS script tag inside untrusted SVG');</script>
  <rect x="10" y="10" width="400" height="180" rx="16" fill="#0f172a" stroke="#38bdf8" stroke-width="2" inkscape:label="MainCard" />
  <circle cx="80" cy="100" r="38" fill="#6366f1" />
  <text x="145" y="92" fill="#f8fafc" font-family="Inter, sans-serif" font-size="18" font-weight="700">Sample Vector Asset</text>
  <text x="145" y="122" fill="#94a3b8" font-family="monospace" font-size="12">Contains script, metadata &amp; tracker beacon</text>
  <image href="https://tracker.example/pixel.png" width="1" height="1" />
</svg>`;
    return {
      name: 'untrusted-icon-xss.svg',
      mime: 'image/svg+xml',
      bytes: asciiEncoder.encode(svg)
    };
  }

  function createDemoPdfSample() {
    const header = '%PDF-1.4\n';
    const obj1 = '1 0 obj\n<< /Type /Catalog /Pages 2 0 R /Metadata 5 0 R >>\nendobj\n';
    const obj2 = '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n';
    const obj3 = '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 200] /Contents 4 0 R >>\nendobj\n';
    const streamContent = 'BT /F1 14 Tf 36 140 Td (NullTrace Demo Confidential PDF) Tj ET';
    const obj4 = `4 0 obj\n<< /Length ${streamContent.length} >>\nstream\n${streamContent}\nendstream\nendobj\n`;
    const xmp = '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF><rdf:Description xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmp:CreatorTool="Word 2026 Enterprise"/></rdf:RDF></x:xmpmeta>';
    const obj5 = `5 0 obj\n<< /Type /Metadata /Subtype /XML /Length ${xmp.length} >>\nstream\n${xmp}\nendstream\nendobj\n`;
    const obj6 = '6 0 obj\n<< /Author (Aditya Singh — Internal HR) /Creator (MacOS Quartz PDFContext) /Producer (Acrobat Pro 26) /Title (Q4 Payroll Summary) /CreationDate (D:20261130142209+05\'30\') >>\nendobj\n';

    const parts = [header, obj1, obj2, obj3, obj4, obj5, obj6];
    const offsets = [];
    let cur = asciiEncoder.encode(header).length;
    for (let i = 1; i < parts.length; i++) {
      offsets.push(cur);
      cur += asciiEncoder.encode(parts[i]).length;
    }
    const xrefStart = cur;
    let xref = `xref\n0 7\n0000000000 65535 f \n`;
    offsets.forEach((off) => {
      xref += `${String(off).padStart(10, '0')} 00000 n \n`;
    });
    const trailer = `trailer\n<< /Size 7 /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
    const pdfStr = parts.join('') + xref + trailer;

    return {
      name: 'payroll-draft-metadata.pdf',
      mime: 'application/pdf',
      bytes: asciiEncoder.encode(pdfStr)
    };
  }

  function buildIsoBox(typeStr, payload) {
    const out = new Uint8Array(8 + payload.length);
    new DataView(out.buffer).setUint32(0, out.length, false);
    out.set(asciiEncoder.encode(typeStr), 4);
    out.set(payload, 8);
    return out;
  }

  function concatUint8(list) {
    let total = 0;
    for (const item of list) total += item.length;
    const out = new Uint8Array(total);
    let pos = 0;
    for (const item of list) {
      out.set(item, pos);
      pos += item.length;
    }
    return out;
  }

  function createDemoMp4Sample() {
    const ftyp = buildIsoBox('ftyp', asciiEncoder.encode('isom\x00\x00\x02\x00isommp41'));
    // mvhd v0 with Mac epoch timestamp (Nov 2026 ~ 3878800000)
    const mvhdPayload = new Uint8Array(100);
    const mvhdView = new DataView(mvhdPayload.buffer);
    mvhdView.setUint32(4, 3878800000, false);
    mvhdView.setUint32(8, 3878800000, false);
    mvhdView.setUint32(12, 1000, false);
    mvhdView.setUint32(16, 5000, false);
    const mvhd = buildIsoBox('mvhd', mvhdPayload);

    function qtTextAtom(codeBytes, str) {
      const strBytes = asciiEncoder.encode(str);
      const payload = new Uint8Array(4 + strBytes.length);
      new DataView(payload.buffer).setUint16(0, strBytes.length, false);
      payload.set(strBytes, 4);
      const out = new Uint8Array(8 + payload.length);
      new DataView(out.buffer).setUint32(0, out.length, false);
      out.set(codeBytes, 4);
      out.set(payload, 8);
      return out;
    }

    const xyz = qtTextAtom(new Uint8Array([0xa9, 0x78, 0x79, 0x7a]), '+28.6139+077.2090/');
    const art = qtTextAtom(new Uint8Array([0xa9, 0x41, 0x52, 0x54]), 'Mobile Screen Recorder');
    const too = qtTextAtom(new Uint8Array([0xa9, 0x74, 0x6f, 0x6f]), 'QuickTime Studio 16.2');
    const udta = buildIsoBox('udta', concatUint8([xyz, art, too]));
    const moov = buildIsoBox('moov', concatUint8([mvhd, udta]));
    const mdat = buildIsoBox('mdat', new Uint8Array(64));

    return {
      name: 'screen-recording-gps.mp4',
      mime: 'video/mp4',
      bytes: concatUint8([ftyp, moov, mdat])
    };
  }

  function createDemoWavSample() {
    function subChunk(id, data) {
      const pad = data.length & 1;
      const out = new Uint8Array(8 + data.length + pad);
      out.set(asciiEncoder.encode(id), 0);
      new DataView(out.buffer).setUint32(4, data.length, true);
      out.set(data, 8);
      return out;
    }

    const sampleRate = 8000;
    const totalSamples = 12000; // 1.5s multi-burst PCM waveform for live scrubbing & preview
    const pcmData = new Uint8Array(totalSamples * 2);
    const pv = new DataView(pcmData.buffer);
    for (let i = 0; i < totalSamples; i++) {
      const t = i / sampleRate;
      const burstEnv = (t > 0.15 && t < 0.55) || (t > 0.72 && t < 1.25) ? 0.55 : 0.08;
      const sample = burstEnv * (0.65 * Math.sin(2 * Math.PI * 340 * t) + 0.35 * Math.sin(2 * Math.PI * 680 * t));
      pv.setInt16(i * 2, Math.max(-32768, Math.min(32767, Math.round(sample * 32767))), true);
    }

    const fmtData = new Uint8Array(16);
    const fv = new DataView(fmtData.buffer);
    fv.setUint16(0, 1, true); // PCM
    fv.setUint16(2, 1, true); // Mono
    fv.setUint32(4, sampleRate, true);
    fv.setUint32(8, sampleRate * 2, true);
    fv.setUint16(12, 2, true);
    fv.setUint16(14, 16, true);
    const fmt = subChunk('fmt ', fmtData);
    const dataChunk = subChunk('data', pcmData);

    const infoItems = concatUint8([
      subChunk('IART', asciiEncoder.encode('Aditya Voice Memo\0')),
      subChunk('ISFT', asciiEncoder.encode('Audacity 3.6.4\0')),
      subChunk('ITCH', asciiEncoder.encode('Workstation-DEV-04\0'))
    ]);
    const listPayload = concatUint8([asciiEncoder.encode('INFO'), infoItems]);
    const listChunk = subChunk('LIST', listPayload);

    const body = concatUint8([fmt, dataChunk, listChunk]);
    const out = new Uint8Array(12 + body.length);
    out.set(asciiEncoder.encode('RIFF'), 0);
    new DataView(out.buffer).setUint32(4, 4 + body.length, true);
    out.set(asciiEncoder.encode('WAVE'), 8);
    out.set(body, 12);

    return {
      name: 'voice-memo-leak.wav',
      mime: 'audio/wav',
      bytes: out
    };
  }

  function createDemoSecretsTextSample() {
    const awsKeyId = ['AKIA', 'IOSFODNN7EXAMPLE'].join('');
    const awsSecret = ['wJalrXUtnFEMI', 'K7MDENG', 'bPxRfiCYEXAMPLEKEY'].join('/');
    const dbUri = `${'postgres'}://admin:S3cr3tP@ssw0rd99@10.42.88.14:5432/billing_prod`;
    const ghToken = ['ghp', 'A1B2C3D4E5F6G7H8I9J0K1L2M3N4O5P6Q7R8'].join('_');
    const stripeKey = ['sk', 'live', '51H8xYz9AbCdEfGhIjKlMnOpQrStUvWx'].join('_');

    return `# Production Incident Dump — DO NOT SHARE EXTERNALLY
DEPLOY_ENV=production
AWS_ACCESS_KEY_ID=${awsKeyId}
AWS_SECRET_ACCESS_KEY=${awsSecret}
DATABASE_URL=${dbUri}
GITHUB_TOKEN=${ghToken}
STRIPE_LIVE=${stripeKey}
JWT_SAMPLE=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c3JfNDI5MSIsImVtYWlsIjoiYWRpdHlhQGNvcnAuZGV2In0.dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk
CUSTOMER_EMAIL=alice.morgan@acme-finance.com
CUSTOMER_PHONE=+1 (415) 890-4421
CUSTOMER_CARD=4532-0151-1283-0366
WORKSTATION_LOG=/Users/aditya/Documents/secrets-backup/prod.env
# Hidden zero-width + BiDi watermark below:
CANARY_NOTE=confidential\u200b\u200c\u200d_build_tag_\u202erev_check
`;
  }

  function createDemoCsvSample() {
    return [
      'employee_id,full_name,email,phone,ip_address,department,salary_usd',
      'EMP-101,Aditya Singh,aditya.singh@corp.internal,+1-415-555-0192,192.168.14.88,Security,185000',
      'EMP-102,Elena Rostova,elena.r@corp.internal,+1-212-555-0144,10.24.9.102,Infrastructure,172000',
      'EMP-103,Marcus Chen,mchen@corp.internal,+1-650-555-0177,172.16.44.19,Platform,168000'
    ].join('\n');
  }

  return {
    buildSampleExifPayload,
    createDemoScreenshotSample,
    createDemoGpsPhotoSample,
    createDemoSvgSample,
    createDemoPdfSample,
    createDemoMp4Sample,
    createDemoWavSample,
    createDemoSecretsTextSample,
    createDemoCsvSample
  };
});
