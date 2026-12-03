import {
  applyAlignmentToCanvasContext,
  isIdentityAlignment,
  normalizeAlignment,
} from '../alignment/imageAlignment';
import type {
  BoundingBoxNormalized,
  ImageCoordinate,
  ImageSlotId,
  LoadedImageAsset,
  RightAlignmentTransform,
} from '../types';
import { createLogger } from '@/lib/logger';

const logger = createLogger('ImageLoader');

const ALLOWED_IMAGE_EXTENSIONS = /\.(png|jpe?g|webp|gif|bmp|avif|svg)$/i;

interface PooledScratchCanvas {
  doc: Document;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
}

let alignedScratchPool: PooledScratchCanvas | null = null;
let thumbScratchPool: PooledScratchCanvas | null = null;

function acquireScratchCanvas(
  width: number,
  height: number,
  willReadFrequently: boolean,
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (typeof document === 'undefined') return null;

  const existing = willReadFrequently ? alignedScratchPool : thumbScratchPool;
  if (existing && existing.doc === document) {
    const { canvas, ctx } = existing;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    } else {
      ctx.clearRect(0, 0, width, height);
    }
    return { canvas, ctx };
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', willReadFrequently ? { willReadFrequently: true } : undefined);
  if (!ctx) return null;

  const entry: PooledScratchCanvas = { doc: document, canvas, ctx };
  if (willReadFrequently) {
    alignedScratchPool = entry;
  } else {
    thumbScratchPool = entry;
  }
  return { canvas, ctx };
}

function clamp01(value: number, fallback = 0): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(1, Math.max(0, value));
}

/**
 * Validates whether a File represents a supported browser-decodable image.
 */
export function isSupportedImageFile(file: File): boolean {
  if (file.type && file.type.startsWith('image/')) {
    return true;
  }
  return ALLOWED_IMAGE_EXTENSIONS.test(file.name);
}

/**
 * Loads an image File locally in the browser, extracts its ImageBitmap and ImageData,
 * and returns an immutable LoadedImageAsset without any network transmission.
 */
export async function loadImageAssetFromFile(
  file: File,
  slot: ImageSlotId,
): Promise<LoadedImageAsset> {
  if (!isSupportedImageFile(file)) {
    throw new Error(`Unsupported file format for "${file.name}". Please upload PNG, JPEG, WebP, or AVIF.`);
  }
  if (file.size === 0) {
    throw new Error(`Image file "${file.name}" is empty.`);
  }

  const objectUrl = URL.createObjectURL(file);
  let bitmap: ImageBitmap | null = null;
  let canvas: HTMLCanvasElement | null = null;

  try {
    bitmap = await createImageBitmap(file);
    if (bitmap.width <= 0 || bitmap.height <= 0) {
      throw new Error(`Image "${file.name}" has invalid zero dimensions (${bitmap.width}x${bitmap.height}).`);
    }

    canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;

    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      throw new Error('Unable to acquire 2D canvas context for pixel extraction.');
    }

    ctx.drawImage(bitmap, 0, 0);
    const imageData = ctx.getImageData(0, 0, bitmap.width, bitmap.height);

    logger.info('Loaded local image asset', {
      slot,
      name: file.name,
      width: bitmap.width,
      height: bitmap.height,
    });

    return {
      id: slot,
      name: file.name,
      width: bitmap.width,
      height: bitmap.height,
      originalWidth: bitmap.width,
      originalHeight: bitmap.height,
      isAligned: false,
      sizeBytes: file.size,
      mimeType: file.type || 'image/unknown',
      objectUrl,
      bitmap,
      imageData,
    };
  } catch (error) {
    if (bitmap) {
      try {
        bitmap.close();
      } catch {
        // Ignore already-closed bitmap
      }
    }
    try {
      URL.revokeObjectURL(objectUrl);
    } catch {
      // Ignore revoke errors
    }
    throw error;
  } finally {
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
  }
}

/**
 * Builds an aligned PixelBuffer at (targetWidth x targetHeight) for diff calculation
 * without mutating or degrading the original LoadedImageAsset bitmap.
 */
export function extractAlignedPixelBuffer(
  asset: LoadedImageAsset,
  targetWidth: number,
  targetHeight: number,
  alignment: ImageCoordinate | Partial<RightAlignmentTransform> = { x: 0, y: 0 },
): { width: number; height: number; data: Uint8ClampedArray } {
  const tw = Number.isFinite(targetWidth) ? Math.floor(targetWidth) : 0;
  const th = Number.isFinite(targetHeight) ? Math.floor(targetHeight) : 0;
  if (tw <= 0 || th <= 0 || asset.width <= 0 || asset.height <= 0) {
    return { width: 0, height: 0, data: new Uint8ClampedArray(0) };
  }

  const norm = normalizeAlignment(alignment);
  const hasTransform = !isIdentityAlignment(norm);
  if (asset.width === tw && asset.height === th && !hasTransform) {
    return { width: asset.width, height: asset.height, data: asset.imageData.data };
  }

  const pooled = acquireScratchCanvas(tw, th, true);
  if (!pooled) {
    return { width: asset.width, height: asset.height, data: asset.imageData.data };
  }

  try {
    const { ctx } = pooled;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const scale = Math.min(tw / asset.width, th / asset.height);
    const drawW = asset.width * scale;
    const drawH = asset.height * scale;
    const offsetX = (tw - drawW) / 2;
    const offsetY = (th - drawH) / 2;

    const hasRotOrScale =
      Math.abs(norm.rotationDeg) >= 1e-4 || Math.abs(norm.scale - 1) >= 1e-4;
    if (hasRotOrScale) {
      ctx.save();
      applyAlignmentToCanvasContext(ctx, tw * 0.5, th * 0.5, norm);
      ctx.drawImage(asset.bitmap, offsetX, offsetY, drawW, drawH);
      ctx.restore();
    } else {
      ctx.drawImage(asset.bitmap, offsetX + norm.x, offsetY + norm.y, drawW, drawH);
    }
    const imgData = ctx.getImageData(0, 0, tw, th);
    return { width: tw, height: th, data: imgData.data };
  } catch (error) {
    logger.warn('Failed to extract aligned pixel buffer; falling back to source buffer', {
      error: error instanceof Error ? error.message : String(error),
    });
    return { width: asset.width, height: asset.height, data: asset.imageData.data };
  }
}

/**
 * Resamples an image asset onto a target canvas size (fitted proportionally centered)
 * so mismatched Before/After resolutions align accurately in split-screen and diff modes.
 */
export async function alignImageAssetToDimensions(
  asset: LoadedImageAsset,
  targetWidth: number,
  targetHeight: number,
): Promise<LoadedImageAsset> {
  const tw = Number.isFinite(targetWidth) ? Math.floor(targetWidth) : 0;
  const th = Number.isFinite(targetHeight) ? Math.floor(targetHeight) : 0;
  if (tw <= 0 || th <= 0 || asset.width <= 0 || asset.height <= 0) {
    throw new Error(`Invalid alignment dimensions (${tw}x${th}).`);
  }
  if (asset.width === tw && asset.height === th) {
    return asset;
  }

  const canvas = document.createElement('canvas');
  canvas.width = tw;
  canvas.height = th;

  try {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      throw new Error('Unable to acquire 2D canvas context for image alignment.');
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    const scale = Math.min(tw / asset.width, th / asset.height);
    const drawW = asset.width * scale;
    const drawH = asset.height * scale;
    const offsetX = (tw - drawW) / 2;
    const offsetY = (th - drawH) / 2;

    ctx.drawImage(asset.bitmap, offsetX, offsetY, drawW, drawH);
    const imageData = ctx.getImageData(0, 0, tw, th);
    const alignedBitmap = await createImageBitmap(canvas);

    return {
      ...asset,
      width: tw,
      height: th,
      isAligned: true,
      bitmap: alignedBitmap,
      imageData,
    };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

/**
 * Crops a normalized bounding box from an image asset into a thumbnail data URL.
 */
export function extractRegionPreviewDataUrl(
  asset: LoadedImageAsset,
  bounds: BoundingBoxNormalized,
  maxThumbSize = 220,
): string {
  if (asset.width <= 0 || asset.height <= 0 || !Number.isFinite(maxThumbSize) || maxThumbSize <= 0) {
    return '';
  }

  const minX = clamp01(bounds.minX, 0);
  const minY = clamp01(bounds.minY, 0);
  const boxW = clamp01(bounds.width, 0);
  const boxH = clamp01(bounds.height, 0);

  const sx = Math.min(asset.width - 1, Math.max(0, Math.floor(minX * asset.width)));
  const sy = Math.min(asset.height - 1, Math.max(0, Math.floor(minY * asset.height)));
  const sw = Math.max(1, Math.min(asset.width - sx, Math.ceil(boxW * asset.width)));
  const sh = Math.max(1, Math.min(asset.height - sy, Math.ceil(boxH * asset.height)));

  const scale = Math.min(1, maxThumbSize / Math.max(sw, sh));
  const dw = Math.max(1, Math.round(sw * scale));
  const dh = Math.max(1, Math.round(sh * scale));

  const pooled = acquireScratchCanvas(dw, dh, false);
  if (!pooled) return '';

  try {
    const { canvas, ctx } = pooled;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(asset.bitmap, sx, sy, sw, sh, 0, 0, dw, dh);
    return canvas.toDataURL('image/png');
  } catch (error) {
    logger.warn('Failed to render region preview thumbnail', {
      error: error instanceof Error ? error.message : String(error),
    });
    return '';
  }
}

/**
 * Releases GPU bitmap memory and object URL for a replaced or cleared image asset.
 */
export function disposeImageAsset(asset: LoadedImageAsset | null | undefined): void {
  if (!asset) return;
  try {
    asset.bitmap?.close?.();
  } catch {
    // Bitmap may already be closed
  }
  if (asset.objectUrl) {
    try {
      URL.revokeObjectURL(asset.objectUrl);
    } catch {
      // Object URL may already be revoked
    }
  }
}
