export type ImageSlotId = 'left' | 'right';

export type DividerTheme = 'white' | 'black';

export type ComparisonMode = 'split' | 'diff' | 'overlay' | 'side-by-side';

export type DiffDisplayMode = 'heatmap' | 'mask' | 'rgb';

export type SidebarTabId = 'body-parts' | 'sample-range' | 'pro-mode';

export type SampleSizePreset = 'XS' | 'S' | 'M' | 'L' | 'XL';

export type BodyPartId =
  | 'full_body'
  | 'head'
  | 'torso'
  | 'left_arm'
  | 'right_arm'
  | 'left_leg'
  | 'right_leg';

export interface LoadedImageAsset {
  id: ImageSlotId;
  name: string;
  width: number;
  height: number;
  sizeBytes: number;
  mimeType: string;
  objectUrl: string;
  bitmap: ImageBitmap;
  imageData: ImageData;
}

export interface ViewportTransform {
  zoom: number;
  panX: number;
  panY: number;
}

export interface ViewportDimensions {
  width: number;
  height: number;
}

export interface ImageCoordinate {
  x: number;
  y: number;
}

export interface BoundingBoxNormalized {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
  centerX: number;
  centerY: number;
}

export interface PixelRGBA {
  r: number;
  g: number;
  b: number;
  a: number;
}

export interface PixelSample {
  x: number;
  y: number;
  left: PixelRGBA | null;
  right: PixelRGBA | null;
  deltaR: number;
  deltaG: number;
  deltaB: number;
  deltaPercent: number;
  euclideanDistance: number;
}

export interface DiffComputationOptions {
  thresholdPercent: number;
  amplificationPercent: number;
  opacityPercent: number;
  mode: DiffDisplayMode;
  sampleRadiusPx: number;
}

export interface DiffSummaryStats {
  totalPixels: number;
  changedPixels: number;
  changedPercent: number;
  meanDeltaPercent: number;
  maxDeltaPercent: number;
}

export interface DiffResult {
  width: number;
  height: number;
  imageData: ImageData;
  stats: DiffSummaryStats;
}

export interface PoseLandmarkPoint {
  x: number;
  y: number;
  z: number;
  visibility: number;
}

export interface BodyPartRegion {
  id: BodyPartId;
  label: string;
  landmarkIndices: number[];
  boundingBox: BoundingBoxNormalized;
  confidence: number;
  primaryAngleDeg: number | null;
}

export interface PoseDetectionResult {
  slot: ImageSlotId;
  landmarks: PoseLandmarkPoint[];
  regions: Record<BodyPartId, BodyPartRegion | null>;
  detectedAt: number;
  inferenceMs: number;
}

export interface BodyPartComparison {
  id: BodyPartId;
  label: string;
  leftRegion: BodyPartRegion | null;
  rightRegion: BodyPartRegion | null;
  angleDeltaDeg: number | null;
  centroidShiftPx: number | null;
  regionDiffPercent: number | null;
}

export interface SampleRangeSettings {
  degree: number; // 0..180 angular tolerance / rotation sensitivity
  percent: number; // 0..100 diff threshold percentage
  pixel: number; // 0..64 pixel sample / padding radius
  size: SampleSizePreset;
}
