export type AnimatedExportMode = 'split' | 'fade' | 'flicker';
export type AnimatedExportFormat = 'gif' | 'webm';

export interface AnimatedFrameInput {
  width: number;
  height: number;
  data: Uint8ClampedArray;
  delayCs?: number;
}

export interface AnimationFrameState {
  splitRatio: number;
  fadeAlpha: number;
  flickerShowRight: boolean;
}

export interface ExportAnimatedComparisonOptions {
  width: number;
  height: number;
  mode: AnimatedExportMode;
  format: AnimatedExportFormat;
  fps?: number;
  durationSec?: number;
  frameIntervalMs?: number;
  renderFrame: (ctx: CanvasRenderingContext2D, state: AnimationFrameState, width: number, height: number) => void;
  mediaRecorderClass?: typeof MediaRecorder;
}

export interface ExportedAnimationResult {
  blob: Blob;
  mimeType: string;
  extension: AnimatedExportFormat;
}

/**
 * Generates deterministic frame states for Slide wipe, Fade oscillation, or Flicker toggling.
 */
export function buildAnimationFrameStates(
  mode: AnimatedExportMode,
  totalFrames: number,
): AnimationFrameState[] {
  const count = Math.max(2, Math.floor(totalFrames));
  const states: AnimationFrameState[] = [];

  for (let i = 0; i < count; i += 1) {
    const t = count > 1 ? i / (count - 1) : 0;
    const wave = 0.5 - 0.5 * Math.cos(t * Math.PI * 2); // 0 -> 1 -> 0 smooth cycle
    if (mode === 'split') {
      states.push({
        splitRatio: 0.15 + wave * 0.7,
        fadeAlpha: 0.5,
        flickerShowRight: false,
      });
    } else if (mode === 'fade') {
      states.push({
        splitRatio: 0.5,
        fadeAlpha: wave,
        flickerShowRight: false,
      });
    } else {
      states.push({
        splitRatio: 0.5,
        fadeAlpha: 0.5,
        flickerShowRight: i % 2 === 1,
      });
    }
  }
  return states;
}

// 256-color global palette: 216-color 6x6x6 RGB cube + 40 grayscale shades
const GLOBAL_PALETTE = (() => {
  const palette = new Uint8Array(256 * 3);
  let idx = 0;
  for (let r = 0; r < 6; r += 1) {
    for (let g = 0; g < 6; g += 1) {
      for (let b = 0; b < 6; b += 1) {
        palette[idx++] = r * 51;
        palette[idx++] = g * 51;
        palette[idx++] = b * 51;
      }
    }
  }
  for (let k = 0; k < 40; k += 1) {
    const v = Math.round((k / 39) * 255);
    palette[idx++] = v;
    palette[idx++] = v;
    palette[idx++] = v;
  }
  return palette;
})();

function quantizeRgbToPaletteIndex(r: number, g: number, b: number): number {
  const ri = Math.min(5, Math.floor((r * 6) / 256));
  const gi = Math.min(5, Math.floor((g * 6) / 256));
  const bi = Math.min(5, Math.floor((b * 6) / 256));
  return ri * 36 + gi * 6 + bi;
}

function lzwEncode(indices: Uint8Array, minCodeSize = 8): Uint8Array {
  const clearCode = 1 << minCodeSize;
  const endCode = clearCode + 1;
  let codeSize = minCodeSize + 1;
  let nextCode = endCode + 1;

  // Dictionary: key = (prefix << 8) | suffix -> code
  const dict = new Map<number, number>();
  const outBytes: number[] = [];
  let bitBuffer = 0;
  let bitCount = 0;

  const emitCode = (code: number) => {
    bitBuffer |= code << bitCount;
    bitCount += codeSize;
    while (bitCount >= 8) {
      outBytes.push(bitBuffer & 0xff);
      bitBuffer >>= 8;
      bitCount -= 8;
    }
  };

  const resetDict = () => {
    dict.clear();
    codeSize = minCodeSize + 1;
    nextCode = endCode + 1;
  };

  emitCode(clearCode);
  if (indices.length === 0) {
    emitCode(endCode);
    if (bitCount > 0) outBytes.push(bitBuffer & 0xff);
    return new Uint8Array(outBytes);
  }

  let prefix = indices[0];
  for (let i = 1; i < indices.length; i += 1) {
    const k = indices[i];
    const key = (prefix << 8) | k;
    const existing = dict.get(key);
    if (existing !== undefined) {
      prefix = existing;
    } else {
      emitCode(prefix);
      if (nextCode < 4096) {
        dict.set(key, nextCode);
        if (nextCode === 1 << codeSize && codeSize < 12) {
          codeSize += 1;
        }
        nextCode += 1;
      } else {
        emitCode(clearCode);
        resetDict();
      }
      prefix = k;
    }
  }

  emitCode(prefix);
  emitCode(endCode);
  if (bitCount > 0) {
    outBytes.push(bitBuffer & 0xff);
  }
  return new Uint8Array(outBytes);
}

function pushU16LE(out: number[], val: number): void {
  out.push(val & 0xff, (val >> 8) & 0xff);
}

/**
 * Pure zero-dependency GIF89a encoder producing infinitely looping animated GIF binaries.
 */
export function encodeAnimatedGif(frames: readonly AnimatedFrameInput[]): Uint8Array {
  if (!frames || frames.length === 0) {
    throw new Error('At least one frame is required to encode an animated GIF.');
  }

  const width = Math.max(1, Math.floor(frames[0].width));
  const height = Math.max(1, Math.floor(frames[0].height));
  const bytes: number[] = [];

  // Header "GIF89a"
  bytes.push(0x47, 0x49, 0x46, 0x38, 0x39, 0x61);

  // Logical Screen Descriptor
  pushU16LE(bytes, width);
  pushU16LE(bytes, height);
  // Global Color Table flag (1), color res (7), sort (0), size (7 => 256 colors)
  bytes.push(0xf7, 0x00, 0x00);

  // Global Color Table (256 * 3 bytes)
  for (let i = 0; i < GLOBAL_PALETTE.length; i += 1) {
    bytes.push(GLOBAL_PALETTE[i]);
  }

  // Netscape 2.0 Application Extension for infinite looping
  bytes.push(0x21, 0xff, 0x0b);
  const netscape = 'NETSCAPE2.0';
  for (let i = 0; i < netscape.length; i += 1) {
    bytes.push(netscape.charCodeAt(i));
  }
  bytes.push(0x03, 0x01, 0x00, 0x00, 0x00);

  const pixelCount = width * height;
  const indexed = new Uint8Array(pixelCount);

  for (const frame of frames) {
    const delayCs = Math.max(2, Math.min(65535, Math.round(frame.delayCs ?? 8)));
    // Graphic Control Extension
    bytes.push(0x21, 0xf9, 0x04, 0x00);
    pushU16LE(bytes, delayCs);
    bytes.push(0x00, 0x00);

    // Image Descriptor
    bytes.push(0x2c);
    pushU16LE(bytes, 0);
    pushU16LE(bytes, 0);
    pushU16LE(bytes, width);
    pushU16LE(bytes, height);
    bytes.push(0x00); // No local color table

    const src = frame.data;
    for (let p = 0; p < pixelCount; p += 1) {
      const idx = p * 4;
      indexed[p] = quantizeRgbToPaletteIndex(src[idx] ?? 0, src[idx + 1] ?? 0, src[idx + 2] ?? 0);
    }

    const minCodeSize = 8;
    bytes.push(minCodeSize);
    const compressed = lzwEncode(indexed, minCodeSize);
    for (let offset = 0; offset < compressed.length; offset += 255) {
      const subLen = Math.min(255, compressed.length - offset);
      bytes.push(subLen);
      for (let j = 0; j < subLen; j += 1) {
        bytes.push(compressed[offset + j]);
      }
    }
    bytes.push(0x00); // Block terminator
  }

  bytes.push(0x3b); // GIF Trailer
  return new Uint8Array(bytes);
}

function pickSupportedRecorderMime(RecorderCtor: typeof MediaRecorder): string {
  const candidates = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'];
  if (typeof RecorderCtor.isTypeSupported === 'function') {
    for (const mime of candidates) {
      if (RecorderCtor.isTypeSupported(mime)) return mime;
    }
  }
  return 'video/webm';
}

/**
 * Exports an animated comparison (Slide wipe, Fade oscillation, or Flicker toggle)
 * as a looping GIF89a or WebM video directly from the Canvas2D pipeline.
 */
export async function exportAnimatedComparison(
  options: ExportAnimatedComparisonOptions,
): Promise<ExportedAnimationResult> {
  const fps = Math.max(2, Math.min(30, Math.round(options.fps ?? 12)));
  const durationSec = Math.max(0.2, Math.min(8, options.durationSec ?? 2.4));
  const totalFrames = Math.max(2, Math.round(fps * durationSec));

  // Scale export canvas cleanly so GIF encoding stays fast & lightweight
  const maxDim = options.format === 'gif' ? 640 : 1280;
  const scale = Math.min(1, maxDim / Math.max(1, options.width, options.height));
  const w = Math.max(2, Math.round(options.width * scale));
  const h = Math.max(2, Math.round(options.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: options.format === 'gif' });
  if (!ctx) {
    throw new Error('Unable to acquire 2D context for animated export.');
  }

  const states = buildAnimationFrameStates(options.mode, totalFrames);

  if (options.format === 'gif') {
    const delayCs = Math.max(2, Math.round(100 / fps));
    const captured: AnimatedFrameInput[] = [];
    for (const state of states) {
      options.renderFrame(ctx, state, w, h);
      const imgData = ctx.getImageData(0, 0, w, h);
      captured.push({
        width: w,
        height: h,
        data: new Uint8ClampedArray(imgData.data),
        delayCs,
      });
    }
    const gifBytes = encodeAnimatedGif(captured);
    const copy = new Uint8Array(gifBytes.length);
    copy.set(gifBytes);
    return {
      blob: new Blob([copy.buffer], { type: 'image/gif' }),
      mimeType: 'image/gif',
      extension: 'gif',
    };
  }

  const RecorderCtor = options.mediaRecorderClass ?? (typeof MediaRecorder !== 'undefined' ? MediaRecorder : undefined);
  if (!RecorderCtor || typeof canvas.captureStream !== 'function') {
    throw new Error('WebM recording is not supported in this browser; try GIF export instead.');
  }

  const mimeType = pickSupportedRecorderMime(RecorderCtor);
  const stream = canvas.captureStream(fps);
  const chunks: BlobPart[] = [];

  return new Promise<ExportedAnimationResult>((resolve, reject) => {
    const recorder = new RecorderCtor(stream, { mimeType });
    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) {
        chunks.push(event.data);
      }
    };
    recorder.onerror = () => {
      reject(new Error('Failed during animated WebM recording.'));
    };
    recorder.onstop = () => {
      for (const track of stream.getTracks()) {
        track.stop();
      }
      resolve({
        blob: new Blob(chunks, { type: mimeType }),
        mimeType,
        extension: 'webm',
      });
    };

    const intervalMs = options.frameIntervalMs ?? Math.round(1000 / fps);
    recorder.start();
    let frameIdx = 0;

    const pump = () => {
      if (frameIdx >= states.length) {
        recorder.stop();
        return;
      }
      options.renderFrame(ctx, states[frameIdx], w, h);
      frameIdx += 1;
      globalThis.setTimeout(pump, intervalMs);
    };
    pump();
  });
}
