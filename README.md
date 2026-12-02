# NullTrace

**100% client-side, zero-upload privacy redaction studio, multi-format binary & OOXML archive forensics workbench, DLP secrets/PII sanitizer, WAV voice censor, and AES-256-GCM vault.**

Sensitive screenshots, camera photos, PDFs, Office `.docx`/`.xlsx`/`.pptx` documents, SVGs, `.env`/CSV logs, voice recordings, and videos routinely leak API keys, credentials, GPS coordinates, author identities, tracked revisions, tracking beacons, XSS scripts, hidden EOF payloads, and invisible Unicode watermarks.

**NullTrace** eliminates external upload risks: every binary parser, DEFLATE decompressor, pixel redactor, steganalysis transform, DLP engine, PCM audio censor, and Web Crypto AES-GCM envelope runs strictly in browser memory with zero backend servers, zero third-party runtime packages, offline PWA caching (`sw.js`), and a strict Content Security Policy (`connect-src 'none'`, `script-src 'self'`, `object-src 'none'`) enforced by the browser engine.

> **Honest Forensic Scope:**
> - **Irreversible Redactions:** Block Pixelate, Solid Blackout, and Cryptographic Noise permanently replace RGB values before export flattening; Gaussian Blur is labeled reversible/lower-strength and discouraged for passwords/API keys.
> - **Screenshot Scanner:** Auto-Scan performs deterministic local contrast, QR finder, and barcode heuristics ("possible text regions") — it does not run neural OCR. Review candidates visually before publishing.
> - **In-Place Binary Bounds:** Overwritten MP4/MOV (`udta`/`meta`/`uuid`) and HEIC/HEIF/AVIF EXIF/XMP spans are `0x00`-filled without shifting offsets. PDF scrubbing neutralizes `/Info` and XMP while preserving xref offsets (encrypted PDFs or older incremental `%%EOF` revisions may retain prior objects — verify via Raw Hex Inspector).

---

## Core Suites

### 1. Multi-Tab Redact & Annotate Studio (`src/ui/app.js`, `src/ui/exportController.js`, `src/core/redactor.js`)
- **Multi-Tab Document Switcher (`#doc-tabs-bar`):** Open multiple images simultaneously with independent per-tab undo/redo history (capped at 30 states) and size/resolution guardrails (>25 MB / >16 MP).
- **1-Click Fast-Scrub & Global Drop:** Drop files anywhere on the window, or strip EXIF/GPS/XMP/OOXML/PDF/HEIC losslessly in 1 click from the home screen.
- **Heuristic Auto-Scan (`src/core/autoDetect.js`) & Native `FaceDetector` (`src/core/faceDetect.js`):** Local detector for **QR / Matrix finder patterns (`1:1:3:1:1`)**, **1D vertical-bar barcodes**, and **possible high-contrast text regions** — plus optional Chromium/Edge built-in `FaceDetector` support.
- **Accessible & Themed (`src/core/prefs.js`):** Full `:focus-visible`, `aria-live` status announcements, `prefers-reduced-motion` support, keyboard box placement (`M` + Arrow nudge), Dark/Light/System themes, and benign local-only UI preferences (`nulltrace_ui_prefs_v1`).
- **Magic Line Snap (`L`) & Precision Canvas Tools (`src/core/smartSnap.js`):**
  - **Magic Line Snap (`L`)**, **Block Pixelate (`P`)**, **Solid Blackout (`B`)**, **Crypto Noise (`N`, Web Crypto `getRandomValues`)**, **Freehand Brush (`F`)**, **Ellipse Avatar Mask (`O`)**, **Gaussian Blur (`G`)**
  - **Darkroom Spotlight Focus (`K`)** (even-odd mask highlighting a target region), **Canvas Color Eyedropper (`I`)**, **Highlight (`H`)**, **Arrow (`A`)**, **Text Callout (`T`)**, **Step Badges (`S`)**, **Interactive Crop (`C`)**, and **Rule-of-Thirds Alignment Grid (`#`)**
  - **Normalized Redaction Templates (`.json`)** transferable across resolutions
- **Forensic Visualizers & Adversarial Countermeasures (`src/core/pixelForensics.js`, `src/core/stegAnalyzer.js`):**
  - **Bit-Plane Slicer (Bits 0–7, R/G/B/RGB)** + **RGB/Luminance Distribution Histogram**
  - **Compare Modes:** **Curtain Split**, **Pixel Diff Heatmap**, **Bit-Plane Overlay**, and **High-Pass ELA Map**
  - **Anti-Steg LSB Noise Wash (`±1 bit`)** & **Output Scale / DPI Normalizer (`1920 / 1280 / 800 px`)**
  - **Audited Exports (`src/core/reportGenerator.js`):** Independent Before -> After re-parse verification (`Source N -> Clean Output 0 tags`) + PSNR metrics, target file-size auto-tuner, standalone XSS-escaped **HTML Forensic Report**, **Markdown Audit Summary**, JSON Audit Certificate, **PNG Clipboard**, and **Base64 Data URI**.

### 2. Doc, Archive & Media Vault (`src/ui/vaultView.js`)
- **HEIC / HEIF / AVIF ISO-BMFF Forensics (`src/core/heicForensics.js`):** Inspects `Exif\0\0` TIFF IFDs (GPS + Maker/Model) and XMP packets inside iPhone `.heic` / `.avif` containers and zeros metadata spans in-place without decoding pixels (works even on browsers without native HEIC rendering).
- **OOXML Office & Archive Forensics (`src/core/inflate.js`, `src/core/zipForensics.js`):**
  - Pure-JS PKZIP + **RFC 1951 DEFLATE (`inflateRaw`)** parser inspecting `.docx`, `.xlsx`, `.pptx`, `.odt`, `.ods`, and `.zip` containers.
  - Detects leaked `docProps/core.xml` / `app.xml` / `custom.xml` identity fields, `comments.xml`, tracked-change `w:author` attributions, `.rels` external tracker/UNC links, macros (`vbaProject.bin`), thumbnails, and recursively inspects nested `media/` images/PDFs/SVGs (including nested EXIF GPS coordinates!).
  - One-click rebuild removes metadata/comments/thumbnails/trackers and losslessly scrubs nested media while preserving CRC-32 checksums, plus interactive **Drill In** inspection on nested entries.
- **WAV Audio Waveform & Voice Censor (`src/core/audioForensics.js`):**
  - Decodes `8/16/24/32-bit` RIFF `.wav` PCM audio onto an interactive canvas waveform with browser `<audio>` preview; drag over sensitive spoken intervals to overwrite with **zero-silence** or a smooth **`1 kHz` censor tone** while stripping `LIST/INFO`/`bext`/`id3 `/`iXML` metadata chunks.
- **PDF, SVG, Video, Audio & Image Forensics:**
  - **PDF (`src/core/pdfForensics.js`):** `/Info` literal, UTF-8, UTF-16BE hex, XMP packets, `/Encrypt` + `/Type /ObjStm` flags; offset-preserving in-place scrub keeping `xref` offsets valid.
  - **SVG (`src/core/svgSanitizer.js`):** Strips `<script>` XSS, `on*` handlers, `javascript:` URIs, external HTTP(S) trackers, `<metadata>`/`<rdf:RDF>`/`<foreignObject>`, XML comments, and editor namespaces with interactive Byte Map jump offsets.
  - **MP4 / MOV / M4A & MP3 (`src/core/mediaForensics.js`):** ISO-BMFF atom walker (`©xyz` ISO-6709 GPS, Mac epoch timestamps, `stco`-safe `free` box overwrite with `0x00` payload wipe), ID3v2/ID3v1 stripping.
  - **JPEG / PNG / WebP / GIF / BMP / TIFF (`src/core/metadata.js`):** Binary EXIF/GPS/XMP/IPTC/tEXt/eXIf/VP8X & GIF89a Comment/XMP scrubber (animation-preserving) + trailing EOF payload detector + pure-JS FIPS 180-4 SHA-256 fallback (works even over `file://`).
- **Live Hex/ASCII Inspector & Web Worker Offload (`src/core/hexInspector.js`, `src/workers/forensicWorker.js`):** Offloads large-file Shannon entropy & binary hex search to a Web Worker over HTTP/HTTPS (with seamless `file://` fallback), interactive Binary File Map jumping directly to hex offsets, pre/post-scrub binary diff counters, `0–100` Privacy Posture gauge, and Offline World Coastlines + Haversine Nearest-City resolver (`src/core/geoGazetteer.js`).

### 3. Secrets, PII, CSV & Unicode Watermark Sanitizer (`src/ui/dlpView.js`, `src/core/dlpScanner.js`)
- Real-time client-side scanner for logs, `.env` configs, stack traces, JSON, and CSV exports:
  - Detects **30+ secret/PII patterns:** Private Key PEMs, AWS/GitHub/OpenAI/Anthropic/Google/Stripe/Slack keys, DB URIs with passwords, Bearer headers, JWTs (with offline claim decoding), **Luhn-verified payment cards**, SSNs, Emails, IPv4s, MAC addresses, Phone numbers, and workstation home paths.
  - **Zero-Width & Trojan-Source Scrubber:** Flags and removes `U+200B..U+200D`/`U+2060`/`U+FEFF` steganographic watermarks, Unicode Tags (`U+E0000..E007F`), CVE-2021-42574 BiDi overrides (`U+202E`), and mixed Cyrillic homoglyphs.
  - Four anonymization strategies (`Pseudonym <EMAIL_01>`, `Mask ••`, `Hard Label`, `Deterministic Hash`) with clickable **Mute** controls, Pseudonym Map export, **CSV Column Matrix Scrubber**, and **JSON Tree Scrubber**.

### 4. Zero-Knowledge AES-256-GCM Package Vault (`src/ui/cryptoModal.js`, `src/core/cryptoVault.js`)
- Encrypt sanitized outputs from Studio, Vault, or DLP directly in browser memory via Web Crypto **PBKDF2-SHA256 (`250,000` iterations) + AES-256-GCM**:
  - Export **`.ntenc` Encrypted JSON Envelopes** (decryptable offline inside NullTrace), OR
  - Export **Standalone Offline Decryptable `.html` Packages** so recipients only enter the shared passphrase locally in their browser.

### 5. Multi-Format Batch Scrub + Command Palette (`Ctrl+K`)
- Queue mixed **PNG, JPEG, WebP, SVG, PDF, DOCX, XLSX, PPTX, ZIP, MP4, MOV, M4A, WAV, MP3, CSV, and JSON** files simultaneously and export a clean pure-JS `.zip` (`src/core/zip.js`) with optional anonymized filenames (`clean-001.ext`), batch watermarks, and `_nulltrace-audit.json`.

---

## Running Locally & Deployment

Zero build tools, zero bundlers, zero `npm install` needed:
1. Open `index.html` directly via `file://`, OR
2. Serve locally: `python -m http.server 4173` and visit `http://127.0.0.1:4173/`, OR
3. Deploy cleanly on **GitHub Pages** directly from the `main` branch root.

## Automated Unit Tests

Uses Node's built-in `node --test` runner (requires Node 20+ for Web Crypto suite):

```bash
npm test
```

## Project Structure

```text
├── index.html                    # CSP-hardened Workbench UI (Studio, Vault, DLP, Batch, Trust Modal)
├── LICENSE                       # MIT License
├── manifest.webmanifest          # Installable PWA web app manifest
├── sw.js                         # Network-first offline Service Worker with cache fallback
├── robots.txt                    # Search crawler directives
├── sitemap.xml                   # Static sitemap
├── assets/
│   └── icon.svg                  # Vector app & social badge icon
├── package.json                  # Node test script configuration
├── styles/
│   └── app.css                   # Dark + Light accessible design system (:focus-visible, reduced-motion)
├── src/
│   ├── core/
│   │   ├── crc32.js              # IEEE 802.3 CRC-32 checksums
│   │   ├── inflate.js            # Pure-JS RFC 1951 DEFLATE decompressor (stored + fixed + dynamic Huffman)
│   │   ├── zip.js                # Pure-JS STORE PKZIP archive writer
│   │   ├── zipForensics.js       # PKZIP & OOXML (.docx/.xlsx/.pptx) deep inspector, nested scrubber & demo
│   │   ├── dlpScanner.js         # Secret/API key/Luhn-card/PII, RFC-4180 CSV, JSON & Unicode Threat scanner
│   │   ├── metadata.js           # JPEG/PNG/WebP/GIF/BMP/TIFF parser, trailing EOF detector, pure-JS SHA-256 & scrubber
│   │   ├── heicForensics.js      # ISO-BMFF HEIC/HEIF/AVIF EXIF/GPS & XMP in-place zeroing scrubber
│   │   ├── mediaForensics.js     # MP4/MOV/M4A, RIFF WAV & MP3 ID3v2/ID3v1 forensics & zeroed free-box scrubber
│   │   ├── pdfForensics.js       # PDF /Info, UTF-8/UTF-16BE, XMP & xref-safe in-place scrubber
│   │   ├── svgSanitizer.js       # SVG XSS, beacon, XML comment & metadata sanitizer + byte-map
│   │   ├── stegAnalyzer.js       # Entropy, LSB parity/PoV steganalysis & PSNR/MAE image quality metrics
│   │   ├── pixelForensics.js     # Bit 0..7 plane slicer, Laplacian ELA, RGB histogram, LSB wash & Threat Score
│   │   ├── audioForensics.js     # RIFF WAV PCM decoder, waveform peak generator & silence/tone redactor
│   │   ├── cryptoVault.js        # Web Crypto PBKDF2-SHA256 + AES-256-GCM .ntenc & standalone HTML vault
│   │   ├── smartSnap.js          # Contrast-band text/token Magic Line Snap detector
│   │   ├── autoDetect.js         # Offline QR 1:1:3:1:1 finder, 1D barcode & contrast token scanner
│   │   ├── faceDetect.js         # Optional browser-native offline FaceDetector wrapper
│   │   ├── prefs.js              # Local-only UI preferences (theme, export defaults, guided tour)
│   │   ├── workerBridge.js       # HTTP/HTTPS Web Worker offload with file:// fallback
│   │   ├── hexInspector.js       # 16-byte tagged hex dump, ASCII/hex pattern search & binary diff summary
│   │   ├── geoGazetteer.js       # Offline world coastlines & Haversine city resolver
│   │   ├── reportGenerator.js    # XSS-escaped HTML forensic certificate & Markdown report builder
│   │   ├── redactor.js           # Geometry, masks, spotlight, templates, coverage audit & compositor
│   │   └── sampleGenerator.js    # Synthetic in-memory PNG/JPEG/SVG/PDF/MP4/WAV/DLP/CSV sample builders
│   ├── workers/
│   │   └── forensicWorker.js     # Background entropy & hex search Web Worker
│   └── ui/
│       ├── icons.js              # Inline SVG icon registry
│       ├── commandPalette.js     # Keyboard/mouse Ctrl+K command palette
│       ├── exportController.js   # Audited exports, PSNR proof & 1-click Fast-Scrub controller
│       ├── batchView.js          # Multi-format asynchronous Batch Scrubber & ZIP builder
│       ├── vaultView.js          # Doc, HEIC, OOXML Archive, Audio Waveform & Hex Inspector controller
│       ├── dlpView.js            # Secrets, PII, CSV Matrix & Unicode Watermark UI controller
│       ├── cryptoModal.js        # AES-256-GCM Encrypt/Decrypt envelope modal controller
│       ├── app.js                # Multi-tab workbench, overlays, a11y, theme & workspace router
│       └── main.js               # App bootstrap + conditional Service Worker registration
└── tests/
    ├── dlpScanner.test.js        # Luhn, API keys, JWT, Unicode threats, CSV matrix & JSON DLP tests
    ├── heicGifWorkerPrefs.test.js# HEIC/AVIF EXIF+GPS scrub, GIF89a comment/XMP/animation, TIFF/BMP & prefs tests
    ├── mediaForensics.test.js    # ISO-6709 GPS, MP4 zeroed box scrub, WAV RIFF & MP3 ID3 tests
    ├── metadata.test.js          # JPEG/PNG/WebP EXIF/XMP/EOF, byte-map & SHA-256 tests
    ├── pdfSvg.test.js            # PDF /Info/UTF-16BE/xref & SVG XSS/tracker/byte-map tests
    ├── pixelAudioCrypto.test.js  # Bit-plane/ELA/wash/posture, WAV PCM censor, AES-GCM, barcode & diff tests
    ├── redactor.test.js          # Geometry, brush/ellipse/spotlight, templates, crop & 30-cap history tests
    ├── smartSnap.test.js         # Dark/light contrast-band snapping & border tests
    ├── stegAutoHexGeo.test.js    # Steg entropy/PSNR, QR/text auto-detect, hex search, geo & report tests
    ├── zip.test.js               # CRC-32 & PKZIP archive tests
    └── zipForensics.test.js      # RFC 1951 DEFLATE inflate, compressed ZIP & .docx OOXML/nested GPS tests
