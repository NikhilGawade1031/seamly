import type { BoundingBoxNormalized, ImageCoordinate, ImageSlotId, LoadedImageAsset } from '../types';
import { createLogger } from '@/lib/logger';

const logger = createLogger('ImageLoader');

const ALLOWED_IMAGE_EXTENSIONS = /\.(png|jpe?g|webp|gif|bmp|avif|svg)$/i;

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

  const objectUrl = URL.createObjectURL(file);

  try {
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;

    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      bitmap.close();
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
    URL.revokeObjectURL(objectUrl);
    throw error;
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
  offset: ImageCoordinate = { x: 0, y: 0 },
): { width: number; height: number; data: Uint8ClampedArray } {
  const hasOffset = offset.x !== 0 || offset.y !== 0;
  if (asset.width === targetWidth && asset.height === targetHeight && !hasOffset) {
    return { width: asset.width, height: asset.height, data: asset.imageData.data };
  }

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return { width: asset.width, height: asset.height, data: asset.imageData.data };
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const scale = Math.min(targetWidth / asset.width, targetHeight / asset.height);
  const drawW = asset.width * scale;
  const drawH = asset.height * scale;
  const offsetX = (targetWidth - drawW) / 2 + offset.x;
  const offsetY = (targetHeight - drawH) / 2 + offset.y;

  ctx.drawImage(asset.bitmap, offsetX, offsetY, drawW, drawH);
  const imgData = ctx.getImageData(0, 0, targetWidth, targetHeight);
  return { width: targetWidth, height: targetHeight, data: imgData.data };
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
  if (asset.width === targetWidth && asset.height === targetHeight) {
    return asset;
  }

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Unable to acquire 2D canvas context for image alignment.');
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const scale = Math.min(targetWidth / asset.width, targetHeight / asset.height);
  const drawW = asset.width * scale;
  const drawH = asset.height * scale;
  const offsetX = (targetWidth - drawW) / 2;
  const offsetY = (targetHeight - drawH) / 2;

  ctx.drawImage(asset.bitmap, offsetX, offsetY, drawW, drawH);
  const imageData = ctx.getImageData(0, 0, targetWidth, targetHeight);
  const alignedBitmap = await createImageBitmap(canvas);

  return {
    ...asset,
    width: targetWidth,
    height: targetHeight,
    isAligned: true,
    bitmap: alignedBitmap,
    imageData,
  };
}

/**
 * Crops a normalized bounding box from an image asset into a thumbnail data URL.
 */
export function extractRegionPreviewDataUrl(
  asset: LoadedImageAsset,
  bounds: BoundingBoxNormalized,
  maxThumbSize = 220,
): string {
  const sx = Math.max(0, Math.floor(bounds.minX * asset.width));
  const sy = Math.max(0, Math.floor(bounds.minY * asset.height));
  const sw = Math.max(1, Math.min(asset.width - sx, Math.ceil(bounds.width * asset.width)));
  const sh = Math.max(1, Math.min(asset.height - sy, Math.ceil(bounds.height * asset.height)));

  const scale = Math.min(1, maxThumbSize / Math.max(sw, sh));
  const dw = Math.max(1, Math.round(sw * scale));
  const dh = Math.max(1, Math.round(sh * scale));

  const canvas = document.createElement('canvas');
  canvas.width = dw;
  canvas.height = dh;

  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(asset.bitmap, sx, sy, sw, sh, 0, 0, dw, dh);
  return canvas.toDataURL('image/png');
}

/**
 * Releases GPU bitmap memory and object URL for a replaced or cleared image asset.
 */
export function disposeImageAsset(asset: LoadedImageAsset | null | undefined): void {
  if (!asset) return;
  try {
    asset.bitmap.close();
  } catch {
    // Bitmap may already be closed
  }
  URL.revokeObjectURL(asset.objectUrl);
}
