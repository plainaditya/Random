# NullTrace

**Zero-upload client-side image redaction studio, binary EXIF/PNG/WebP metadata forensics inspector, and batch privacy scrubber.**

Every time screenshots or camera photos are shared online, they frequently expose sensitive regions (API keys, emails, addresses, card digits) alongside hidden binary metadata (GPS coordinates, camera serial numbers, timestamps, workstation paths, software tags). Uploading sensitive images to third-party web tools introduces another leak surface.

**NullTrace** runs 100% locally in the browser with zero backend servers, zero external API calls, and zero third-party runtime dependencies.

## Features

### 1. Redact & Annotate Studio
- **Magic Line Snap (`L`):** Client-side contrast-band detector (`src/core/smartSnap.js`) locks onto individual text lines or API tokens on hover and redacts them in 1 click without OCR.
- **Irreversible Pixel Redaction Tools:**
  - **Block Pixelate (`P`)** — True block-averaged mosaic that destroys original sub-pixel variance.
  - **Solid Blackout (`B`)** — Opaque color fill.
  - **Crypto Noise (`N`)** — Filled directly from Web Crypto `crypto.getRandomValues` RGB bytes.
  - **Freehand Brush (`F`)** — Paint irregular areas (faces, QR codes, signatures) using Pixelate, Solid, Noise, or Blur.
  - **Gaussian Blur (`G`)** — Adjustable blur radius with an explicit security caution reminding users to prefer Solid/Pixelate/Noise for text.
- **Annotations, Framing & Diff Inspection:**
  - **Highlight Box (`H`)**, **Callout Arrow (`A`)**, **Text Callout Pill (`T`)**, and sequential **Step Badges (`S`)**
  - **Interactive Crop (`C`)** that automatically remaps existing redactions, brush strokes, and annotations
  - **Precision 2.5× Magnifier Loupe** while drawing
  - **Compare Mode (`Curtain Split` + `Pixel Diff Heatmap`)** showing the exact percentage of altered pixels
  - **Presentation Studio Frame** wrapper & **1-Click Presets** (`Bug Report`, `Strict Secret`, `Confidential`)
  - **Layer Power Tools:** Bring forward / send backward, duplicate (`Ctrl+D`), arrow-key nudging (`Arrows` / `Shift+Arrows`), Undo/Redo (`Ctrl+Z`/`Ctrl+Y`), clipboard paste (`Ctrl+V`), and **Panic Wipe (`Shift+Esc`)** to shred all image buffers from memory.

### 2. Binary Metadata Forensics & Cryptographic Audit
- Parses raw binary structures directly in JavaScript (`src/core/metadata.js`):
  - **JPEG:** `APP1` EXIF (`II` little-endian & `MM` big-endian TIFF IFD0, `ExifIFD`, `GPSInfoIFD` with DMS-to-decimal coordinate decoding, `IFD1` thumbnail detection), `APP1` XMP XML packets (with Raw XMP Viewer), `APP13` IPTC/Photoshop, and `COM` comments.
  - **PNG:** `tEXt`, `iTXt`, `zTXt`, `eXIf`, and `tIME` chunks.
  - **WebP:** `RIFF` `EXIF` and `XMP ` chunks plus `VP8X` feature flag cleanup.
- **Visual Forensics:** Displays source **SHA-256** digest, proportional **Binary File Map** (Metadata vs Pixels vs Headers), and an **Offline GPS Coordinate Plotter** SVG when coordinates are present.
- **Export & Target Size Limiter:** Self-verified exports (`0` remaining metadata tags), **Target Max File Size** auto-quality tuner (`200 KB` / `500 KB` / `1 MB`), **Copy Clean PNG**, **Copy Base64 Data URI**, and downloadable **Cryptographic Audit Certificate (`.json`)**.

### 3. Batch Scrub + Pure JS `.zip` Export
- Queue multiple JPEG, PNG, or WebP files at once and scrub metadata losslessly without pixel re-compression.
- Supports **Anonymize Filenames (`clean-001.ext`)**, optional **Batch Watermark**, and including **`_nulltrace-audit.json`** inside the generated STORE `.zip` archive (`src/core/zip.js`).

### 4. Instant Client-Side Test Samples
No image on hand? Launch either built-in synthetic test file generated purely in browser memory:
- **Debug Screenshot Leak** — Synthesized PNG dashboard containing dummy secrets and embedded `tEXt` metadata chunks.
- **GPS Camera Photo** — Synthesized JPEG containing a standards-compliant binary `APP1` TIFF/EXIF header with GPS coordinates and device serial tags.

## Running Locally

Because NullTrace uses zero build steps and zero external runtime packages, you can run it in any of these ways:

1. **Direct Browser Open:** Open `index.html` directly in your browser.
2. **Local Static Server:**
   ```bash
   python -m http.server 4173
   ```
   Then visit `http://127.0.0.1:4173/`.
3. **GitHub Pages:** Deploy directly from the `main` branch root.

## Running Tests

Requires Node.js (uses Node's built-in `node --test` runner, zero `npm install` needed):

```bash
npm test
```

## Project Structure

```text
├── index.html                  # Studio shell
├── package.json                # Test script configuration
├── styles/
│   └── app.css                 # Obsidian darkroom studio styling & responsive rules
├── src/
│   ├── core/
│   │   ├── crc32.js            # IEEE 802.3 CRC-32 helper
│   │   ├── metadata.js         # Binary JPEG/PNG/WebP parser, byte-map, SHA-256 & scrubber
│   │   ├── smartSnap.js        # Local contrast-band text/token bounding box detector
│   │   ├── zip.js              # Pure JS STORE PKZIP archive writer
│   │   ├── redactor.js         # Geometry, brush/text layers, diff heatmap, history & renderer
│   │   └── sampleGenerator.js  # In-memory synthetic EXIF+GPS JPEG & PNG generator
│   └── ui/
│       ├── icons.js            # Inline SVG icon registry
│       ├── app.js              # Workbench controller & batch scrubber UI
│       └── main.js             # App bootstrap
└── tests/
    ├── metadata.test.js        # JPEG/PNG/WebP binary forensics, byte-map & SHA-256 tests
    ├── redactor.test.js        # Geometry, brush/text, nudge, duplicate, crop & history tests
    ├── smartSnap.test.js       # Dark/light contrast-band snapping & border barrier tests
    └── zip.test.js             # CRC-32 & PKZIP archive tests
```
