export type ImageSlotId = 'left' | 'right';

export type DividerTheme = 'white' | 'black';

export type SplitOrientation = 'vertical' | 'horizontal';

export type ComparisonMode = 'side-by-side' | 'split' | 'fade' | 'flicker' | 'diff' | 'invert';

export type DiffDisplayMode = 'heatmap' | 'mask' | 'rgb';

export type DiffChannelFilter = 'all' | 'luma' | 'r' | 'g' | 'b';

export type SidebarTabId = 'body-parts' | 'sample-range' | 'pro-mode';

export type SampleSizePreset = 'XS' | 'S' | 'M' | 'L' | 'XL';

export type BodyPartCategoryId = 'head_face' | 'torso_hips' | 'arms_hands' | 'legs_feet';

export type BodyPartId =
  | 'full_body'
  | 'head'
  | 'eyes'
  | 'nose'
  | 'mouth'
  | 'left_ear'
  | 'right_ear'
  | 'neck'
  | 'shoulders'
  | 'torso'
  | 'hips'
  | 'left_arm'
  | 'right_arm'
  | 'left_elbow'
  | 'right_elbow'
  | 'left_wrist'
  | 'right_wrist'
  | 'left_hand'
  | 'right_hand'
  | 'left_leg'
  | 'right_leg'
  | 'left_knee'
  | 'right_knee'
  | 'left_foot'
  | 'right_foot';

export interface LoadedImageAsset {
  id: ImageSlotId;
  name: string;
  width: number;
  height: number;
  originalWidth: number;
  originalHeight: number;
  isAligned: boolean;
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
  channel?: DiffChannelFilter;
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

export interface DiffSampleRegion {
  id: string;
  index: number;
  boundingBox: BoundingBoxNormalized;
  widthPx: number;
  heightPx: number;
  diffPercent: number;
}

export interface PoseLandmarkPoint {
  x: number;
  y: number;
  z: number;
  visibility: number;
}

export interface BodyPartRegion {
  id: BodyPartId;
  category: BodyPartCategoryId;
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
  category: BodyPartCategoryId;
  label: string;
  leftRegion: BodyPartRegion | null;
  rightRegion: BodyPartRegion | null;
  angleDeltaDeg: number | null;
  centroidShiftPx: number | null;
  regionDiffPercent: number | null;
}

export interface SampleRangeSettings {
  degree: number;
  percent: number;
  pixel: number;
  size: SampleSizePreset;
}
