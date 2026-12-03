import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LoadedImageAsset, PoseDetectionResult } from '../types';
import {
  computeAlignedDrawRect,
  renderComparisonScene,
  renderCompositeExportCanvas,
  resolveCanvasPalette,
  type CanvasPaletteTokens,
} from './diffCanvasRenderer';

const PALETTE: CanvasPaletteTokens = {
  canvas: '#000000',
  poseA: '#38bdf8',
  poseB: '#fb923c',
  poseActive: '#f4f4f6',
  dividerWhite: 'rgba(255,255,255,0.36)',
  dividerBlack: 'rgba(0,0,0,0.55)',
};

function makeMockAsset(id: 'left' | 'right', width: number, height: number): LoadedImageAsset {
  return {
    id,
    name: `${id}.png`,
    width,
    height,
    originalWidth: width,
    originalHeight: height,
    isAligned: false,
    sizeBytes: width * height * 4,
    mimeType: 'image/png',
    objectUrl: `blob:${id}`,
    bitmap: { width, height, close: vi.fn() } as unknown as ImageBitmap,
    imageData: { width, height, data: new Uint8ClampedArray(width * height * 4) } as ImageData,
  };
}

function makeMockCtx() {
  const ops: Array<{ op: string; args: unknown[] }> = [];
  const ctx = {
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    font: '',
    imageSmoothingEnabled: true,
    imageSmoothingQuality: 'low',
    save: vi.fn(() => ops.push({ op: 'save', args: [] })),
    restore: vi.fn(() => ops.push({ op: 'restore', args: [] })),
    setTransform: vi.fn((...args: unknown[]) => ops.push({ op: 'setTransform', args })),
    clearRect: vi.fn((...args: unknown[]) => ops.push({ op: 'clearRect', args })),
    fillRect: vi.fn((...args: unknown[]) => ops.push({ op: 'fillRect', args: [ctx.globalCompositeOperation, ctx.fillStyle, ...args] })),
    strokeRect: vi.fn((...args: unknown[]) => ops.push({ op: 'strokeRect', args })),
    beginPath: vi.fn(),
    rect: vi.fn((...args: unknown[]) => ops.push({ op: 'rect', args })),
    clip: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    setLineDash: vi.fn(),
    fillText: vi.fn(),
    drawImage: vi.fn((...args: unknown[]) => ops.push({ op: 'drawImage', args: [ctx.globalAlpha, ...args] })),
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, raw: ctx, ops };
}

describe('diffCanvasRenderer', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('computes aligned draw rects and guards zero or non-finite dimensions', () => {
    expect(computeAlignedDrawRect(100, 100, 100, 100)).toEqual({ x: 0, y: 0, width: 100, height: 100 });
    expect(computeAlignedDrawRect(100, 50, 200, 200)).toEqual({ x: 0, y: 50, width: 200, height: 100 });
    expect(computeAlignedDrawRect(0, 100, 200, 200)).toEqual({ x: 0, y: 0, width: 0, height: 0 });
    expect(computeAlignedDrawRect(100, 100, Number.NaN, 200)).toEqual({ x: 0, y: 0, width: 0, height: 0 });
  });

  it('ignores invalid viewport/DPR/zoom inputs safely', () => {
    const { ctx, raw } = makeMockCtx();
    const left = makeMockAsset('left', 100, 100);
    renderComparisonScene({
      ctx,
      viewportWidth: 0,
      viewportHeight: 400,
      dpr: 1,
      leftImage: left,
      rightImage: null,
      transform: { zoom: 1, panX: 0, panY: 0 },
      mode: 'fade',
      splitRatio: 0.5,
      fadeAlpha: 0.5,
      flickerShowRight: false,
      diffCanvas: null,
      diffOpacity: 0.8,
      showPoseOverlay: false,
      poseLeft: null,
      poseRight: null,
      activeBodyPart: null,
      palette: PALETTE,
    });
    expect(raw.setTransform).not.toHaveBeenCalled();

    renderComparisonScene({
      ctx,
      viewportWidth: 400,
      viewportHeight: 400,
      dpr: 2,
      leftImage: left,
      rightImage: null,
      transform: { zoom: 0, panX: 0, panY: 0 },
      mode: 'fade',
      splitRatio: 0.5,
      fadeAlpha: 0.5,
      flickerShowRight: false,
      diffCanvas: null,
      diffOpacity: 0.8,
      showPoseOverlay: false,
      poseLeft: null,
      poseRight: null,
      activeBodyPart: null,
      palette: PALETTE,
    });
    expect(raw.drawImage).not.toHaveBeenCalled();
  });

  it('clamps fadeAlpha and skips right draw when fadeAlpha <= 0', () => {
    const { ctx, raw } = makeMockCtx();
    const left = makeMockAsset('left', 100, 100);
    const right = makeMockAsset('right', 100, 100);

    renderComparisonScene({
      ctx,
      viewportWidth: 500,
      viewportHeight: 400,
      dpr: 1,
      leftImage: left,
      rightImage: right,
      transform: { zoom: 1, panX: 0, panY: 0 },
      mode: 'fade',
      splitRatio: 0.5,
      fadeAlpha: 0,
      flickerShowRight: false,
      diffCanvas: null,
      diffOpacity: 1,
      showPoseOverlay: false,
      poseLeft: null,
      poseRight: null,
      activeBodyPart: null,
      palette: PALETTE,
    });
    expect(raw.drawImage).toHaveBeenCalledTimes(1);
    expect(raw.drawImage).toHaveBeenCalledWith(left.bitmap, 0, 0);
  });

  it('renders right pose overlay in flicker mode when only right image is present', () => {
    const { ctx, raw } = makeMockCtx();
    const right = makeMockAsset('right', 200, 200);
    const poseRight: PoseDetectionResult = {
      slot: 'right',
      landmarks: Array.from({ length: 33 }, (_, i) => ({
        x: i === 0 ? 0.5 : Number.NaN,
        y: 0.5,
        z: 0,
        visibility: i === 0 ? 0.9 : 0.1,
      })),
      regions: {} as PoseDetectionResult['regions'],
      detectedAt: 0,
      inferenceMs: 1,
    };

    renderComparisonScene({
      ctx,
      viewportWidth: 400,
      viewportHeight: 400,
      dpr: 1,
      leftImage: null,
      rightImage: right,
      transform: { zoom: 1, panX: 0, panY: 0 },
      mode: 'flicker',
      splitRatio: 0.5,
      fadeAlpha: 0.5,
      flickerShowRight: false,
      diffCanvas: null,
      diffOpacity: 0.8,
      showPoseOverlay: true,
      poseLeft: null,
      poseRight,
      activeBodyPart: null,
      palette: PALETTE,
    });

    expect(raw.drawImage).toHaveBeenCalledWith(right.bitmap, 0, 0);
    // Only the single valid visible landmark should draw an arc (NaN & low-visibility skipped)
    expect(raw.arc).toHaveBeenCalledTimes(1);
  });

  it('resolves --color-canvas token and paints export backdrop via destination-over', () => {
    vi.stubGlobal('getComputedStyle', () => ({
      getPropertyValue: (name: string) => (name === '--color-canvas' ? ' #010203 ' : ''),
    }));
    const resolved = resolveCanvasPalette({} as HTMLElement);
    expect(resolved.canvas).toBe('#010203');

    const { ctx, ops } = makeMockCtx();
    const mockCanvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => ctx),
    } as unknown as HTMLCanvasElement;
    vi.stubGlobal('document', { createElement: vi.fn(() => mockCanvas) });

    const left = makeMockAsset('left', 100, 100);
    const right = makeMockAsset('right', 100, 100);

    renderCompositeExportCanvas({
      viewportWidth: 300,
      viewportHeight: 200,
      leftImage: left,
      rightImage: right,
      transform: { zoom: 1, panX: 0, panY: 0 },
      mode: 'split',
      splitRatio: 1,
      fadeAlpha: 0.5,
      flickerShowRight: false,
      diffCanvas: null,
      diffOpacity: 0.85,
      showPoseOverlay: false,
      poseLeft: null,
      poseRight: null,
      activeBodyPart: null,
      palette: resolved,
      dividerColor: '#ffffff',
    });

    const clearIdx = ops.findIndex((o) => o.op === 'clearRect');
    const bgFillIdx = ops.findIndex(
      (o) => o.op === 'fillRect' && o.args[0] === 'destination-over' && o.args[1] === '#010203',
    );
    expect(clearIdx).toBeGreaterThan(-1);
    expect(bgFillIdx).toBeGreaterThan(clearIdx);

    // Split divider at ratio 1 is clamped to x = 299 (inside 300px width)
    const dividerFill = ops.find(
      (o) => o.op === 'fillRect' && o.args[1] === '#ffffff',
    );
    expect(dividerFill?.args.slice(2)).toEqual([299, 0, 1, 200]);
  });

  it('renders subtle 1px pixel grid automatically when zoom >= 8 and skips when zoom < 8', () => {
    const left = makeMockAsset('left', 10, 10);

    const lowZoom = makeMockCtx();
    renderComparisonScene({
      ctx: lowZoom.ctx,
      viewportWidth: 200,
      viewportHeight: 200,
      dpr: 1,
      leftImage: left,
      rightImage: null,
      crispPixelGrid: true,
      transform: { zoom: 7.9, panX: 0, panY: 0 },
      mode: 'fade',
      splitRatio: 0.5,
      fadeAlpha: 0,
      flickerShowRight: false,
      diffCanvas: null,
      diffOpacity: 0.85,
      showPoseOverlay: false,
      poseLeft: null,
      poseRight: null,
      activeBodyPart: null,
      palette: PALETTE,
    });
    expect(lowZoom.raw.stroke).not.toHaveBeenCalled();

    const highZoom = makeMockCtx();
    renderComparisonScene({
      ctx: highZoom.ctx,
      viewportWidth: 200,
      viewportHeight: 200,
      dpr: 1,
      leftImage: left,
      rightImage: null,
      crispPixelGrid: true,
      transform: { zoom: 8, panX: 0, panY: 0 },
      mode: 'fade',
      splitRatio: 0.5,
      fadeAlpha: 0,
      flickerShowRight: false,
      diffCanvas: null,
      diffOpacity: 0.85,
      showPoseOverlay: false,
      poseLeft: null,
      poseRight: null,
      activeBodyPart: null,
      palette: PALETTE,
    });
    expect(highZoom.raw.stroke).toHaveBeenCalled();
    expect(highZoom.raw.moveTo).toHaveBeenCalledWith(0.5, 0);
    expect(highZoom.raw.moveTo).toHaveBeenCalledWith(8.5, 0);
  });

  it('renders ruler, protractor, and numbered review pins across pan/zoom', () => {
    const { ctx, raw } = makeMockCtx();
    const left = makeMockAsset('left', 100, 100);
    const mockMeasureCtx = raw as unknown as Record<string, unknown>;
    mockMeasureCtx.measureText = vi.fn(() => ({ width: 32 }));
    mockMeasureCtx.roundRect = vi.fn();

    renderComparisonScene({
      ctx,
      viewportWidth: 400,
      viewportHeight: 400,
      dpr: 1,
      leftImage: left,
      rightImage: null,
      transform: { zoom: 2, panX: 20, panY: 10 },
      mode: 'fade',
      splitRatio: 0.5,
      fadeAlpha: 0,
      flickerShowRight: false,
      diffCanvas: null,
      diffOpacity: 0.85,
      showPoseOverlay: false,
      poseLeft: null,
      poseRight: null,
      activeBodyPart: null,
      palette: PALETTE,
      rulers: [
        {
          id: 'r1',
          a: { x: 10, y: 10 },
          b: { x: 40, y: 10 },
          dx: 30,
          dy: 0,
          distancePx: 30,
          angleDeg: 0,
        },
      ],
      protractors: [
        {
          id: 'p1',
          a: { x: 20, y: 30 },
          vertex: { x: 20, y: 10 },
          b: { x: 40, y: 10 },
          angleDeg: 90,
        },
      ],
      reviewPins: [
        {
          id: 'pin-1',
          index: 1,
          x: 25,
          y: 25,
          note: 'Check edge',
          createdAt: 0,
        },
      ],
    });

    // Ruler and protractor lines + pin badge text rendered in transformed screen space
    expect(raw.fillText).toHaveBeenCalledWith('30.0 px', expect.any(Number), expect.any(Number));
    expect(raw.fillText).toHaveBeenCalledWith('90.0°', expect.any(Number), expect.any(Number));
    expect(raw.fillText).toHaveBeenCalledWith('1', 70, 60); // 25*2 + 20 = 70, 25*2 + 10 = 60
  });
});
