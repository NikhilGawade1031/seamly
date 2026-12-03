import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LoadedImageAsset } from '../types';
import {
  disposeImageAsset,
  extractAlignedPixelBuffer,
  extractRegionPreviewDataUrl,
  isSupportedImageFile,
  loadImageAssetFromFile,
} from './imageLoader';

function makeMockAsset(width: number, height: number): LoadedImageAsset {
  return {
    id: 'left',
    name: 'test.png',
    width,
    height,
    originalWidth: width,
    originalHeight: height,
    isAligned: false,
    sizeBytes: width * height * 4,
    mimeType: 'image/png',
    objectUrl: 'blob:mock-url',
    bitmap: { width, height, close: vi.fn() } as unknown as ImageBitmap,
    imageData: {
      width,
      height,
      data: new Uint8ClampedArray(width * height * 4),
    } as ImageData,
  };
}

describe('imageLoader', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('validates supported image files by mime type or extension', () => {
    expect(isSupportedImageFile({ name: 'a.png', type: 'image/png' } as File)).toBe(true);
    expect(isSupportedImageFile({ name: 'PHOTO.WEBP', type: '' } as File)).toBe(true);
    expect(isSupportedImageFile({ name: 'notes.txt', type: 'text/plain' } as File)).toBe(false);
    expect(isSupportedImageFile({ name: 'archive.zip', type: '' } as File)).toBe(false);
  });

  it('rejects empty files and releases bitmap + objectUrl if pixel extraction fails', async () => {
    const createObjectURL = vi.fn(() => 'blob:temp-1');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });

    const emptyFile = { name: 'empty.png', type: 'image/png', size: 0 } as File;
    await expect(loadImageAssetFromFile(emptyFile, 'left')).rejects.toThrow(/empty/i);
    expect(createObjectURL).not.toHaveBeenCalled();

    const close = vi.fn();
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 0, height: 10, close })));
    const validFile = { name: 'zero.png', type: 'image/png', size: 128 } as File;
    await expect(loadImageAssetFromFile(validFile, 'left')).rejects.toThrow(/zero dimensions/i);
    expect(close).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:temp-1');

    const closeOnCtxFail = vi.fn();
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 10, height: 10, close: closeOnCtxFail })));
    vi.stubGlobal('document', {
      createElement: vi.fn(() => ({
        width: 0,
        height: 0,
        getContext: vi.fn(() => null),
      })),
    });
    await expect(loadImageAssetFromFile(validFile, 'right')).rejects.toThrow(/canvas context/i);
    expect(closeOnCtxFail).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledTimes(2);
  });

  it('pools scratch canvas in extractAlignedPixelBuffer and guards invalid dims', () => {
    const asset = makeMockAsset(10, 10);
    const exact = extractAlignedPixelBuffer(asset, 10, 10);
    expect(exact.data).toBe(asset.imageData.data);

    const zero = extractAlignedPixelBuffer(asset, 0, 10);
    expect(zero).toEqual({ width: 0, height: 0, data: new Uint8ClampedArray(0) });

    const clearRect = vi.fn();
    const drawImage = vi.fn();
    const getImageData = vi.fn((_x: number, _y: number, w: number, h: number) => ({
      width: w,
      height: h,
      data: new Uint8ClampedArray(w * h * 4),
    }));
    const mockCanvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => ({
        clearRect,
        drawImage,
        getImageData,
        imageSmoothingEnabled: true,
        imageSmoothingQuality: 'low',
      })),
    };
    const createElement = vi.fn(() => mockCanvas);
    vi.stubGlobal('document', { createElement });

    extractAlignedPixelBuffer(asset, 20, 20, { x: 1, y: 0 });
    extractAlignedPixelBuffer(asset, 20, 20, { x: 2, y: 0 });
    expect(createElement).toHaveBeenCalledTimes(1);
    expect(clearRect).toHaveBeenCalledTimes(1);
    expect(drawImage).toHaveBeenCalledTimes(2);
  });

  it('returns empty thumbnail on zero-size assets and disposes assets safely', () => {
    const zeroAsset = makeMockAsset(0, 10);
    expect(
      extractRegionPreviewDataUrl(zeroAsset, {
        minX: 0,
        minY: 0,
        maxX: 1,
        maxY: 1,
        width: 1,
        height: 1,
        centerX: 0.5,
        centerY: 0.5,
      }),
    ).toBe('');

    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { revokeObjectURL });
    const asset = makeMockAsset(10, 10);
    disposeImageAsset(asset);
    expect(asset.bitmap.close).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-url');
    expect(() => disposeImageAsset(null)).not.toThrow();
  });
});
