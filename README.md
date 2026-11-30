# NullTrace

**Zero-upload client-side image redaction studio, binary EXIF/PNG/WebP metadata forensics inspector, and batch privacy scrubber.**

Every time screenshots or camera photos are shared online, they frequently expose sensitive regions (API keys, emails, addresses, card digits) alongside hidden binary metadata (GPS coordinates, camera serial numbers, timestamps, workstation paths, software tags). Uploading sensitive images to third-party web tools introduces another leak surface.

**NullTrace** runs 100% locally in the browser with zero backend servers, zero external API calls, and zero third-party runtime dependencies.

## Features

### 1. Redact & Annotate Studio
- **Irreversible Pixel Redaction Tools:**
  - **Block Pixelate (`P`)** — True block-averaged mosaic that destroys original sub-pixel variance.
  - **Solid Blackout (`B`)** — Opaque color fill.
  - **Crypto Noise (`N`)** — Filled directly from Web Crypto `crypto.getRandomValues` RGB bytes.
  - **Gaussian Blur (`G`)** — Adjustable blur radius with an explicit security caution reminding users to prefer Solid/Pixelate/Noise for text.
- **Annotations & Framing:**
  - **Highlight Box (`H`)**, **Callout Arrow (`A`)**, and sequential **Step Badges (`S`)**
  - **Interactive Crop (`C`)** that automatically remaps existing redactions and annotations
  - **Precision 2.5× Magnifier Loupe** while drawing
  - **Before / After Comparison Curtain** slider
  - **Presentation Studio Frame** wrapper (customizable backdrop, padding, corner radius, window bar)
  - **Optional Watermark** (diagonal tiled or corner stamp)
  - **Undo / Redo history (`Ctrl+Z` / `Ctrl+Y`)** and **Clipboard Paste (`Ctrl+V`)**

### 2. Binary Metadata Forensics & Lossless Scrubber
- Parses raw binary structures directly in JavaScript (`src/core/metadata.js`):
  - **JPEG:** `APP1` EXIF (`II` little-endian & `MM` big-endian TIFF IFD0, `ExifIFD`, `GPSInfoIFD` with DMS-to-decimal coordinate decoding, `IFD1` thumbnail detection), `APP1` XMP XML packets, `APP13` IPTC/Photoshop, and `COM` comments.
  - **PNG:** `tEXt`, `iTXt`, `zTXt`, `eXIf`, and `tIME` chunks.
  - **WebP:** `RIFF` `EXIF` and `XMP ` chunks plus `VP8X` feature flag cleanup.
- **Self-Verified Exports:** Re-parses exported bytes before saving to verify `0` metadata tags remain.

### 3. Batch Scrub + Pure JS `.zip` Export
- Queue multiple JPEG, PNG, or WebP files at once.
- Strips metadata losslessly without pixel re-compression (while safely normalizing rotated EXIF orientations `> 1` via canvas).
- Packages all scrubbed files into an uncompressed STORE `.zip` archive built in memory (`src/core/zip.js`).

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
│   │   ├── metadata.js         # Binary JPEG/PNG/WebP parser & lossless scrubber
│   │   ├── zip.js              # Pure JS STORE PKZIP archive writer
│   │   ├── redactor.js         # Geometry, crop remapping, history, canvas renderer
│   │   └── sampleGenerator.js  # In-memory synthetic EXIF+GPS JPEG & PNG generator
│   └── ui/
│       ├── icons.js            # Inline SVG icon registry
│       ├── app.js              # Workbench controller & batch scrubber UI
│       └── main.js             # App bootstrap
└── tests/
    ├── metadata.test.js        # JPEG/PNG/WebP binary forensics & scrubbing tests
    ├── redactor.test.js        # Geometry, hit-testing, crop, and history tests
    └── zip.test.js             # CRC-32 & PKZIP archive tests
```
