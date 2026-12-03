import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildAnimationFrameStates,
  encodeAnimatedGif,
  exportAnimatedComparison,
} from './animatedExporter';

function makeRgbaFrame(
  width: number,
  height: number,
  rgba: [number, number, number, number],
  delayCs = 10,
) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    data[i * 4] = rgba[0];
    data[i * 4 + 1] = rgba[1];
    data[i * 4 + 2] = rgba[2];
    data[i * 4 + 3] = rgba[3];
  }
  return { width, height, data, delayCs };
}

describe('animatedExporter', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('builds deterministic animation frame schedules for split, fade, and flicker modes', () => {
    const splitFrames = buildAnimationFrameStates('split', 5);
    expect(splitFrames).toHaveLength(5);
    expect(splitFrames[0].splitRatio).toBeCloseTo(0.15, 2);
    expect(splitFrames[2].splitRatio).toBeCloseTo(0.85, 2);
    expect(splitFrames[4].splitRatio).toBeCloseTo(0.15, 2);

    const fadeFrames = buildAnimationFrameStates('fade', 5);
    expect(fadeFrames[0].fadeAlpha).toBeCloseTo(0, 3);
    expect(fadeFrames[2].fadeAlpha).toBeCloseTo(1, 3);
    expect(fadeFrames[4].fadeAlpha).toBeCloseTo(0, 3);

    const flickerFrames = buildAnimationFrameStates('flicker', 4);
    expect(flickerFrames.map((f) => f.flickerShowRight)).toEqual([false, true, false, true]);
  });

  it('encodes valid GIF89a binary with NETSCAPE2.0 loop extension and trailer', () => {
    const frames = [
      makeRgbaFrame(8, 8, [255, 0, 0, 255], 8),
      makeRgbaFrame(8, 8, [0, 128, 255, 255], 8),
    ];

    const bytes = encodeAnimatedGif(frames);
    expect(bytes.length).toBeGreaterThan(800);
    // Header "GIF89a"
    expect(String.fromCharCode(...bytes.slice(0, 6))).toBe('GIF89a');
    // Trailer ";"
    expect(bytes[bytes.length - 1]).toBe(0x3b);
    // Contains NETSCAPE2.0 extension string
    const ascii = new TextDecoder('ascii').decode(bytes);
    expect(ascii).toContain('NETSCAPE2.0');

    expect(() => encodeAnimatedGif([])).toThrow();
  });

  it('exports animated GIF end-to-end using canvas frame renderer', async () => {
    const mockImageData = new Uint8ClampedArray(16 * 12 * 4).fill(200);
    const mockCtx = {
      getImageData: vi.fn(() => ({ width: 16, height: 12, data: mockImageData })),
    } as unknown as CanvasRenderingContext2D;
    const mockCanvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => mockCtx),
    } as unknown as HTMLCanvasElement;
    vi.stubGlobal('document', { createElement: vi.fn(() => mockCanvas) });

    const renderFrame = vi.fn();
    const res = await exportAnimatedComparison({
      width: 16,
      height: 12,
      mode: 'split',
      format: 'gif',
      fps: 10,
      durationSec: 0.4,
      renderFrame,
    });

    expect(res.extension).toBe('gif');
    expect(res.mimeType).toBe('image/gif');
    expect(res.blob.size).toBeGreaterThan(800);
    expect(renderFrame).toHaveBeenCalledTimes(4);
  });

  it('exports WebM video when MediaRecorder is available', async () => {
    const mockCtx = {} as unknown as CanvasRenderingContext2D;
    const mockCanvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => mockCtx),
      captureStream: vi.fn(() => ({ getTracks: () => [] })),
    } as unknown as HTMLCanvasElement;
    vi.stubGlobal('document', { createElement: vi.fn(() => mockCanvas) });

    class MockRecorder {
      ondataavailable: ((e: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      onerror: (() => void) | null = null;
      static isTypeSupported = () => true;
      start() {}
      stop() {
        this.ondataavailable?.({ data: new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'video/webm' }) });
        this.onstop?.();
      }
    }

    const res = await exportAnimatedComparison({
      width: 32,
      height: 24,
      mode: 'fade',
      format: 'webm',
      fps: 10,
      durationSec: 0.2,
      frameIntervalMs: 1,
      renderFrame: vi.fn(),
      mediaRecorderClass: MockRecorder as unknown as typeof MediaRecorder,
    });

    expect(res.extension).toBe('webm');
    expect(res.mimeType).toContain('video/webm');
    expect(res.blob.size).toBe(4);
  });
});
