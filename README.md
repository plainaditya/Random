# NullTrace

**Zero-upload client-side image redaction studio, multi-format binary metadata & steganography forensics workbench, and batch privacy scrubber.**

Every time screenshots, camera photos, PDFs, SVGs, videos, or audio files are shared online, they frequently expose visual secrets alongside hidden binary telemetry (GPS coordinates, camera/author identities, timestamps, workstation paths, tracking beacons, XSS scripts, or payloads appended past EOF). Uploading sensitive assets to third-party web services introduces another leak surface.

**NullTrace** runs 100% locally in the browser with zero backend servers, zero external API calls, zero build steps, and zero third-party runtime dependencies.

## Features

### 1. Multi-Tab Redact & Annotate Studio
- **Multi-Tab Document Switcher (`#doc-tabs-bar`):** Open multiple PNG/JPEG/WebP images simultaneously, preserve independent per-tab undo/redo history, redaction layers, and steganalysis state, and close tabs cleanly.
- **Auto-Scan Detector (`src/core/autoDetect.js`):** 1-click local scanner detects **QR / Matrix finder patterns (`1:1:3:1:1`)** and **high-density text token rows** without external OCR, with individual or batch (`Redact All`) one-click redaction.
- **Magic Line Snap (`L`):** Client-side contrast-band detector (`src/core/smartSnap.js`) locks onto individual text lines or API tokens on hover and redacts them in 1 click.
- **Irreversible Pixel Redaction Tools:**
  - **Block Pixelate (`P`)** — True block-averaged mosaic that destroys original sub-pixel variance.
  - **Solid Blackout (`B`)** — Opaque color fill.
  - **Crypto Noise (`N`)** — Filled directly from Web Crypto `crypto.getRandomValues` RGB bytes.
  - **Freehand Brush (`F`)** & **Ellipse Avatar / Face Mask (`O`)** — Paint irregular paths or oval avatar/face masks using Pixelate, Solid, Noise, or Blur.
  - **Gaussian Blur (`G`)** — Adjustable blur radius with an explicit security caution reminding users to prefer Solid/Pixelate/Noise for text.
- **Annotations, Framing, Templates & Compare Modes:**
  - **Highlight Box (`H`)**, **Callout Arrow (`A`)**, **Text Callout Pill (`T`)**, and sequential **Step Badges (`S`)**
  - **Interactive Crop (`C`)** that automatically remaps existing redactions, masks, and annotations
  - **Reusable Redaction Templates (`.json`)** normalized to relative coordinates so redaction layouts transfer across image resolutions
  - **Compare Mode (`Curtain Split`, `Pixel Diff Heatmap`, and `LSB Steg Plane`)** with PSNR dB & altered pixel metrics (`src/core/stegAnalyzer.js`)
  - **Command Palette (`Ctrl+K`)** (`src/ui/commandPalette.js`) for instant keyboard/mouse command execution
  - **Precision 2.5× Magnifier Loupe**, **Studio Frame** wrapper, **1-Click Presets**, keyboard nudging, Undo/Redo (`Ctrl+Z`/`Ctrl+Y`), clipboard paste (`Ctrl+V`), and **Panic Wipe (`Shift+Esc`)**

### 2. Image Steganalysis, Trailing EOF & Offline Geo-Gazetteer
- **Trailing EOF Payload Detection:** Detects and strips suspicious trailing bytes hidden past JPEG `EOI` (`0xFFD9`) and PNG `IEND` chunks (`src/core/metadata.js`).
- **LSB Steganalysis & Bit-Plane Visualizer (`src/core/stegAnalyzer.js`):** Computes Shannon file entropy (bits/byte), R/G/B LSB parity ratios, Pairs-of-Values (`PoV`) balance score, and renders visual R/G/B/All LSB bit planes.
- **Offline World Coastlines & Gazetteer (`src/core/geoGazetteer.js`):** Renders offline SVG world continent outlines and resolves extracted GPS coordinates to the nearest cities via Haversine distance (`~km`) with zero map tile network requests.
- **Forensic Audit Exports (`src/core/reportGenerator.js`):** Verify outputs (`0` remaining metadata tags + PSNR metrics), tune **Target Max File Size**, download standalone **HTML Forensic Reports**, copy **Markdown Audit Summaries**, or export **JSON Audit Certificates**.

### 3. Doc & Media Vault + Live Hex Inspector (`src/ui/vaultView.js`)
- **PDF Forensics (`src/core/pdfForensics.js`):** Parses `%PDF-` headers, `/Info` literal & hex/UTF-16BE metadata strings, XMP packets, and `/Encrypt` / `/Type /ObjStm` flags; scrubs metadata in-place while preserving byte length and `xref` offsets.
- **SVG Security & Privacy Sanitizer (`src/core/svgSanitizer.js`):** Detects and strips `<script>` XSS blocks, `on*` event handlers, `javascript:` URIs, external HTTP(S) tracking URLs, `<metadata>`/`<rdf:RDF>`/`<foreignObject>`, XML comments, and editor namespaces while producing clickable segment maps.
- **Audio & Video Forensics (`src/core/mediaForensics.js`):**
  - **MP4 / MOV / M4A (ISO-BMFF):** Walks container box trees (`ftyp`/`moov`/`udta`/`meta`/`©xyz`/`mdat`), decodes ISO-6709 GPS coordinates and Mac epoch timestamps, and overwrites metadata boxes into `free` boxes cleanly in-place to keep `stco` offsets intact.
  - **RIFF WAV:** Inspects and strips `LIST/INFO`, `bext`, `id3 `, and `iXML` chunks while recalculating `RIFF` size headers.
  - **MP3:** Inspects and strips `ID3v2` (`.3`/`.4` syncsafe headers) and trailing `ID3v1` (`TAG`) blocks while keeping raw MPEG frames untouched.
- **Live Binary Hex & ASCII Inspector (`src/core/hexInspector.js`):** 16-byte paged hex/ASCII view with privacy/image row highlighting, **Interactive Binary File Map** segment jump navigation, and ASCII + hex byte-sequence search (e.g. `Exif`, `Author`, `FF E1`).

### 4. Multi-Format Batch Scrub + Pure JS `.zip` Export
- Queue mixed PNG, JPEG, WebP, SVG, PDF, MP4, MOV, M4A, WAV, and MP3 files at once and scrub metadata locally.
- Supports **Anonymize Filenames (`clean-001.ext`)**, optional **Batch Watermark**, and generating **`_nulltrace-audit.json`** inside a pure JS STORE `.zip` archive (`src/core/zip.js`).

### 5. Built-In Client-Side Samples (`src/core/sampleGenerator.js`)
Generate realistic test artifacts purely in browser memory: **Prod Console Leak (PNG + QR)**, **GPS Camera Photo (JPEG + EXIF + XMP + Trailing EOF)**, **Untrusted SVG (XSS + Trackers)**, **Confidential PDF (`/Info` + XMP)**, **GPS Video Container (MP4)**, and **Voice Memo (WAV `LIST/INFO`)**.

## Running Locally

1. **Direct Browser Open:** Open `index.html` directly in your browser.
2. **Local Static Server:**
   ```bash
   python -m http.server 4173
   ```
   Then visit `http://127.0.0.1:4173/`.
3. **GitHub Pages:** Deploy directly from the `main` branch root.

## Running Tests

Requires Node.js (uses Node's built-in `node --test` runner; zero `npm install` required):

```bash
npm test
```

## Project Structure

```text
├── index.html                    # Workbench shell (Redact Studio, Vault, Batch Scrub, Modals)
├── package.json                  # Test script configuration
├── styles/
│   └── app.css                   # Obsidian darkroom studio styling & responsive grid/mobile rules
├── src/
│   ├── core/
│   │   ├── crc32.js              # IEEE 802.3 CRC-32 helper
│   │   ├── metadata.js           # JPEG/PNG/WebP parser, trailing EOF detector, byte-map, SHA-256 & scrubber
│   │   ├── mediaForensics.js     # MP4/MOV/M4A, WAV & MP3 binary forensics & offset-safe scrubber
│   │   ├── pdfForensics.js       # PDF /Info, UTF-16BE/UTF-8, XMP & xref-safe in-place scrubber
│   │   ├── svgSanitizer.js       # SVG XSS, tracking beacon, XML comment & metadata sanitizer
│   │   ├── stegAnalyzer.js       # Shannon entropy, LSB bit-plane extractor, PoV & PSNR/MAE analyzer
│   │   ├── autoDetect.js         # Offline QR 1:1:3:1:1 finder & contrast text-row scanner
│   │   ├── smartSnap.js          # Contrast-band text/token Magic Line Snap detector
│   │   ├── hexInspector.js       # 16-byte tagged hex dump formatter & binary pattern search
│   │   ├── geoGazetteer.js       # Offline world coastlines & Haversine city resolver
│   │   ├── reportGenerator.js    # Escaped HTML forensic certificate & Markdown report builder
│   │   ├── redactor.js           # Geometry, brush/ellipse/text layers, templates, diff heatmap & renderer
│   │   ├── zip.js                # Pure JS STORE PKZIP archive writer
│   │   └── sampleGenerator.js    # In-memory multi-format synthetic forensic test generator
│   └── ui/
│       ├── icons.js              # Inline SVG icon registry
│       ├── commandPalette.js     # Searchable Ctrl+K command palette component
│       ├── vaultView.js          # Doc & Media Vault UI + Hex Inspector controller
│       ├── app.js                # Multi-tab workbench, auto-scan, export audit & batch controller
│       └── main.js               # App bootstrap
└── tests/
    ├── metadata.test.js          # JPEG/PNG/WebP forensics, trailing EOF, byte-map & SHA-256 tests
    ├── mediaForensics.test.js    # ISO-6709 GPS, MP4 box scrub, WAV RIFF & MP3 ID3v2/ID3v1 tests
    ├── pdfSvg.test.js            # PDF /Info/UTF-16BE/xref/encrypt & SVG XSS/tracker/byte-map tests
    ├── stegAutoHexGeo.test.js    # Steg entropy/PSNR, QR/text auto-detect, hex search, geo & report tests
    ├── redactor.test.js          # Geometry, brush/ellipse masks, templates, crop & history tests
    ├── smartSnap.test.js         # Dark/light contrast-band snapping & border barrier tests
    └── zip.test.js               # CRC-32 & PKZIP archive tests
```
