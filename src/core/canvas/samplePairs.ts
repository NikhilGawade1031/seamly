import type { ImageSlotId, LoadedImageAsset } from '../types';
import { loadImageAssetFromFile } from './imageLoader';

function canvasToPngFile(canvas: HTMLCanvasElement, filename: string): Promise<File> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('Failed to generate sample image blob.'));
        return;
      }
      resolve(new File([blob], filename, { type: 'image/png' }));
    }, 'image/png');
  });
}

function drawSampleStudioFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  variant: 'before' | 'after',
): void {
  // Neutral dark studio backdrop
  ctx.fillStyle = '#111215';
  ctx.fillRect(0, 0, width, height);

  // Subtle calibration grid
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
  ctx.lineWidth = 1;
  for (let x = 80; x < width; x += 80) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let y = 80; y < height; y += 80) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  // Studio card container
  const cardX = 120;
  const cardY = 100;
  const cardW = width - 240;
  const cardH = height - 200;
  ctx.fillStyle = '#1a1b20';
  ctx.beginPath();
  ctx.roundRect(cardX, cardY, cardW, cardH, 24);
  ctx.fill();

  // Header bar inside card
  ctx.fillStyle = '#25272e';
  ctx.beginPath();
  ctx.roundRect(cardX + 32, cardY + 28, cardW - 64, 56, 14);
  ctx.fill();

  // Header status badge (changed color + width between Before and After)
  ctx.fillStyle = variant === 'before' ? '#38bdf8' : '#34d399';
  ctx.beginPath();
  ctx.roundRect(cardX + 52, cardY + 44, variant === 'before' ? 118 : 146, 24, 12);
  ctx.fill();

  ctx.fillStyle = '#09090b';
  ctx.font = '600 13px system-ui, sans-serif';
  ctx.fillText(variant === 'before' ? 'BUILD 1.0' : 'BUILD 1.1', cardX + 74, cardY + 61);

  // Portrait / figure calibration silhouette on left
  const figCx = cardX + 240;
  const figCy = cardY + 340;
  ctx.fillStyle = '#23252c';
  ctx.beginPath();
  ctx.roundRect(cardX + 48, cardY + 116, 384, cardH - 156, 18);
  ctx.fill();

  // Stylized studio figure (arm angle shifts cleanly between Before and After)
  ctx.strokeStyle = variant === 'before' ? '#e4e4e7' : '#f4f4f6';
  ctx.lineWidth = 18;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Head
  ctx.fillStyle = '#e4e4e7';
  ctx.beginPath();
  ctx.arc(figCx, figCy - 140, 34, 0, Math.PI * 2);
  ctx.fill();

  // Torso
  ctx.beginPath();
  ctx.moveTo(figCx, figCy - 98);
  ctx.lineTo(figCx, figCy + 20);
  ctx.stroke();

  // Left arm (raised higher in After)
  ctx.beginPath();
  ctx.moveTo(figCx, figCy - 82);
  ctx.lineTo(figCx - 66, variant === 'before' ? figCy - 20 : figCy - 56);
  ctx.lineTo(figCx - 102, variant === 'before' ? figCy + 34 : figCy - 108);
  ctx.stroke();

  // Right arm
  ctx.beginPath();
  ctx.moveTo(figCx, figCy - 82);
  ctx.lineTo(figCx + 68, figCy - 24);
  ctx.lineTo(figCx + 88, variant === 'before' ? figCy + 38 : figCy + 22);
  ctx.stroke();

  // Legs
  ctx.beginPath();
  ctx.moveTo(figCx, figCy + 20);
  ctx.lineTo(figCx - 42, figCy + 144);
  ctx.moveTo(figCx, figCy + 20);
  ctx.lineTo(figCx + 42, figCy + 144);
  ctx.stroke();

  // Right column metrics & color swatches
  const colX = cardX + 468;
  const colW = cardW - 504;

  // Color accuracy bars (one bar shifts noticeably in After)
  const bars = [
    { label: 'Contrast', before: 0.72, after: 0.72, color: '#a1a1aa' },
    { label: 'Sharpness', before: 0.56, after: 0.84, color: '#fbbf24' },
    { label: 'Exposure', before: 0.64, after: 0.64, color: '#a1a1aa' },
    { label: 'Saturation', before: 0.48, after: 0.76, color: '#fb923c' },
  ];

  bars.forEach((bar, index) => {
    const rowY = cardY + 126 + index * 78;
    ctx.fillStyle = '#a1a1aa';
    ctx.font = '500 15px system-ui, sans-serif';
    ctx.fillText(bar.label, colX, rowY);

    ctx.fillStyle = '#2a2c34';
    ctx.beginPath();
    ctx.roundRect(colX, rowY + 14, colW, 18, 9);
    ctx.fill();

    const ratio = variant === 'before' ? bar.before : bar.after;
    ctx.fillStyle = bar.color;
    ctx.beginPath();
    ctx.roundRect(colX, rowY + 14, colW * ratio, 18, 9);
    ctx.fill();
  });

  // Bottom swatch strip (2nd swatch shifts hue in After)
  const swatchY = cardY + 458;
  const swatchColors =
    variant === 'before'
      ? ['#38bdf8', '#fb923c', '#34d399', '#e4e4e7']
      : ['#38bdf8', '#f87171', '#34d399', '#e4e4e7'];

  swatchColors.forEach((hex, i) => {
    ctx.fillStyle = hex;
    ctx.beginPath();
    ctx.roundRect(colX + i * 96, swatchY, 80, 80, 14);
    ctx.fill();
  });

  // Subtle corner alignment markers
  ctx.strokeStyle = '#71717a';
  ctx.lineWidth = 2;
  const m = 28;
  ctx.strokeRect(m, m, 20, 20);
  ctx.strokeRect(width - m - 20, height - m - 20, 20, 20);
}

/**
 * Generates a pair of crisp local sample images entirely in-browser (no network calls)
 * so new users can explore all comparison modes and diff tools in one click.
 */
export async function createLocalSamplePair(): Promise<Record<ImageSlotId, LoadedImageAsset>> {
  const width = 1200;
  const height = 840;

  const leftCanvas = document.createElement('canvas');
  leftCanvas.width = width;
  leftCanvas.height = height;
  const leftCtx = leftCanvas.getContext('2d');
  if (leftCtx) drawSampleStudioFrame(leftCtx, width, height, 'before');

  const rightCanvas = document.createElement('canvas');
  rightCanvas.width = width;
  rightCanvas.height = height;
  const rightCtx = rightCanvas.getContext('2d');
  if (rightCtx) drawSampleStudioFrame(rightCtx, width, height, 'after');

  const [leftFile, rightFile] = await Promise.all([
    canvasToPngFile(leftCanvas, 'sample-before.png'),
    canvasToPngFile(rightCanvas, 'sample-after.png'),
  ]);

  const [left, right] = await Promise.all([
    loadImageAssetFromFile(leftFile, 'left'),
    loadImageAssetFromFile(rightFile, 'right'),
  ]);

  return { left, right };
}
