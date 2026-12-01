import type { ImageSlotId, LoadedImageAsset } from '../types';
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
