(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.NullTrace = root.NullTrace || {};
    Object.assign(root.NullTrace, factory());
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const latinDecoder = new TextDecoder('iso-8859-1');
  const asciiEncoder = new TextEncoder();

  function readFourCC(bytes, offset) {
    return latinDecoder.decode(bytes.subarray(offset, offset + 4));
  }

  /**
   * Parses RIFF WAVE PCM streams (8-bit unsigned, 16-bit/24-bit signed LE, 32-bit float) into normalized mono Float32Array samples.
   */
  function parseWavPcm(inputBytes) {
    const bytes = inputBytes instanceof Uint8Array ? inputBytes : new Uint8Array(inputBytes);
    if (bytes.length < 44 || readFourCC(bytes, 0) !== 'RIFF' || readFourCC(bytes, 8) !== 'WAVE') {
      throw new Error('Not a valid RIFF WAVE container.');
    }

    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let fmt = null;
    let fmtRaw = null;
    let dataRange = null;
    const strippedChunkIds = [];
    let pos = 12;

    while (pos + 8 <= bytes.length) {
      const id = readFourCC(bytes, pos);
      const size = view.getUint32(pos + 4, true);
      const dataStart = pos + 8;
      const dataEnd = Math.min(bytes.length, dataStart + size);

      if (id === 'fmt ' && size >= 16) {
        fmt = {
          audioFormat: view.getUint16(dataStart, true),
          channels: view.getUint16(dataStart + 2, true),
          sampleRate: view.getUint32(dataStart + 4, true),
          byteRate: view.getUint32(dataStart + 8, true),
          blockAlign: view.getUint16(dataStart + 12, true),
          bitsPerSample: view.getUint16(dataStart + 14, true)
        };
        fmtRaw = bytes.subarray(dataStart, dataEnd);
      } else if (id === 'data') {
        dataRange = { start: dataStart, end: dataEnd, size: dataEnd - dataStart };
      } else {
        strippedChunkIds.push(id.trim());
      }

      pos = dataEnd + (size & 1);
    }

    if (!fmt || !dataRange) {
      throw new Error('Missing fmt or data chunk in WAV file.');
    }
    if (![1, 3].includes(fmt.audioFormat) || ![8, 16, 24, 32].includes(fmt.bitsPerSample)) {
      throw new Error(`Unsupported WAV PCM encoding (format=${fmt.audioFormat}, ${fmt.bitsPerSample}-bit).`);
    }

    const bytesPerSample = fmt.bitsPerSample / 8;
    const frameSize = Math.max(1, fmt.channels * bytesPerSample);
    const frameCount = Math.floor(dataRange.size / frameSize);
    const monoSamples = new Float32Array(frameCount);

    for (let f = 0; f < frameCount; f++) {
      let sum = 0;
      const frameOff = dataRange.start + f * frameSize;
      for (let ch = 0; ch < fmt.channels; ch++) {
        const sOff = frameOff + ch * bytesPerSample;
        let v = 0;
        if (fmt.bitsPerSample === 8) {
          v = (bytes[sOff] - 128) / 128;
        } else if (fmt.bitsPerSample === 16) {
          v = view.getInt16(sOff, true) / 32768;
        } else if (fmt.bitsPerSample === 24) {
          let raw = bytes[sOff] | (bytes[sOff + 1] << 8) | (bytes[sOff + 2] << 16);
          if (raw & 0x800000) raw |= 0xff000000;
          v = raw / 8388608;
        } else if (fmt.bitsPerSample === 32) {
          v = fmt.audioFormat === 3 ? view.getFloat32(sOff, true) : view.getInt32(sOff, true) / 2147483648;
        }
        sum += v;
      }
      monoSamples[f] = sum / Math.max(1, fmt.channels);
    }

    return {
      fmt,
      fmtRaw,
      dataRange,
      frameCount,
      frameSize,
      durationSec: frameCount / Math.max(1, fmt.sampleRate),
      monoSamples,
      strippedChunkIds
    };
  }

  /**
   * Computes min/max/RMS bins for fast interactive waveform visualization.
   */
  function computeWaveformPeaks(monoSamples, binCount = 240) {
    if (!monoSamples || monoSamples.length === 0) return [];
    const bins = Math.max(16, Math.min(binCount, monoSamples.length));
    const step = monoSamples.length / bins;
    const peaks = [];

    for (let b = 0; b < bins; b++) {
      const start = Math.floor(b * step);
      const end = Math.max(start + 1, Math.min(monoSamples.length, Math.floor((b + 1) * step)));
      let min = 1;
      let max = -1;
      let sq = 0;
      for (let i = start; i < end; i++) {
        const v = monoSamples[i];
        if (v < min) min = v;
        if (v > max) max = v;
        sq += v * v;
      }
      peaks.push({
        min: Number(min.toFixed(4)),
        max: Number(max.toFixed(4)),
        rms: Number(Math.sqrt(sq / (end - start)).toFixed(4))
      });
    }

    return peaks;
  }

  /**
   * Redacts time intervals ([startSec, endSec]) in a WAV stream with zero silence OR a clean 1kHz censor tone,
   * while simultaneously stripping all non-essential RIFF metadata chunks (LIST, INFO, bext, id3, iXML).
   */
  function redactWavTimeRanges(inputBytes, ranges = [], options = {}) {
    const bytes = inputBytes instanceof Uint8Array ? inputBytes : new Uint8Array(inputBytes);
    const parsed = parseWavPcm(bytes);
    const mode = options.mode === 'beep' ? 'beep' : 'silence';
    const beepFreq = Number(options.frequencyHz) || 1000;

    const cleanData = bytes.slice(parsed.dataRange.start, parsed.dataRange.end);
    const outView = new DataView(cleanData.buffer);
    const { channels, bitsPerSample, sampleRate, audioFormat } = parsed.fmt;
    const bytesPerSample = bitsPerSample / 8;

    let redactedFrames = 0;
    const normalizedRanges = (ranges || [])
      .map((r) => ({
        start: Math.max(0, Math.min(parsed.frameCount, Math.floor((r.startSec || 0) * sampleRate))),
        end: Math.max(0, Math.min(parsed.frameCount, Math.ceil((r.endSec || 0) * sampleRate)))
      }))
      .filter((r) => r.end > r.start);

    const fadeFrames = Math.min(240, Math.round(sampleRate * 0.006));

    for (const r of normalizedRanges) {
      const span = r.end - r.start;
      redactedFrames += span;

      for (let f = r.start; f < r.end; f++) {
        let sampleVal = 0;
        if (mode === 'beep') {
          const edgeDist = Math.min(f - r.start, r.end - 1 - f);
          const env = edgeDist < fadeFrames ? edgeDist / Math.max(1, fadeFrames) : 1;
          sampleVal = Math.sin((2 * Math.PI * beepFreq * (f - r.start)) / sampleRate) * 0.25 * env;
        }

        const frameOff = f * parsed.frameSize;
        for (let ch = 0; ch < channels; ch++) {
          const sOff = frameOff + ch * bytesPerSample;
          if (bitsPerSample === 8) {
            outView.setUint8(sOff, Math.max(0, Math.min(255, Math.round(sampleVal * 127 + 128))));
          } else if (bitsPerSample === 16) {
            outView.setInt16(sOff, Math.max(-32768, Math.min(32767, Math.round(sampleVal * 32767))), true);
          } else if (bitsPerSample === 24) {
            const clamped = Math.max(-8388608, Math.min(8388607, Math.round(sampleVal * 8388607)));
            const u24 = clamped < 0 ? clamped + 0x1000000 : clamped;
            cleanData[sOff] = u24 & 0xff;
            cleanData[sOff + 1] = (u24 >> 8) & 0xff;
            cleanData[sOff + 2] = (u24 >> 16) & 0xff;
          } else if (bitsPerSample === 32) {
            if (audioFormat === 3) outView.setFloat32(sOff, sampleVal, true);
            else outView.setInt32(sOff, Math.round(sampleVal * 2147483647), true);
          }
        }
      }
    }

    // Reconstruct minimal metadata-free RIFF WAVE file ('fmt ' + 'data' only)
    const fmtLen = parsed.fmtRaw.length;
    const fmtPad = fmtLen & 1;
    const dataPad = cleanData.length & 1;
    const totalLen = 12 + (8 + fmtLen + fmtPad) + (8 + cleanData.length + dataPad);
    const outBytes = new Uint8Array(totalLen);
    const hdrView = new DataView(outBytes.buffer);

    outBytes.set(asciiEncoder.encode('RIFF'), 0);
    hdrView.setUint32(4, totalLen - 8, true);
    outBytes.set(asciiEncoder.encode('WAVE'), 8);

    let wPos = 12;
    outBytes.set(asciiEncoder.encode('fmt '), wPos);
    hdrView.setUint32(wPos + 4, fmtLen, true);
    outBytes.set(parsed.fmtRaw, wPos + 8);
    wPos += 8 + fmtLen + fmtPad;

    outBytes.set(asciiEncoder.encode('data'), wPos);
    hdrView.setUint32(wPos + 4, cleanData.length, true);
    outBytes.set(cleanData, wPos + 8);

    return {
      bytes: outBytes,
      durationSec: parsed.durationSec,
      sampleRate,
      channels,
      redactedSeconds: Number((redactedFrames / Math.max(1, sampleRate)).toFixed(3)),
      strippedChunks: parsed.strippedChunkIds
    };
  }

  return {
    parseWavPcm,
    computeWaveformPeaks,
    redactWavTimeRanges
  };
});
