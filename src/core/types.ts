export type ImageSlotId = 'left' | 'right';

export type DividerTheme = 'white' | 'black';

export type SplitOrientation = 'vertical' | 'horizontal';

export type ComparisonMode = 'side-by-side' | 'split' | 'fade' | 'flicker' | 'diff' | 'invert';

export type DiffDisplayMode = 'heatmap' | 'mask' | 'rgb';

export type DiffChannelFilter = 'all' | 'luma' | 'r' | 'g' | 'b';

export type DiffMetric = 'rgba' | 'cielab' | 'yiq';

export interface SubjectMaskBuffer {
  width: number;
  height: number;
  data: Uint8Array;
}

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

export interface RightAlignmentTransform {
  x: number;
  y: number;
  rotationDeg: number;
  scale: number;
}

export type AutoAlignMethod = 'cross-correlation' | 'pose-guided';

export interface AnchorSnapState {
  active: boolean;
  leftAnchor: ImageCoordinate | null;
  rightAnchor: ImageCoordinate | null;
}

export type CanvasToolMode = 'inspect' | 'ruler' | 'protractor' | 'pin';

export interface RulerMeasurement {
  id: string;
  a: ImageCoordinate;
  b: ImageCoordinate;
  dx: number;
  dy: number;
  distancePx: number;
  angleDeg: number;
}

export interface ProtractorMeasurement {
  id: string;
  a: ImageCoordinate;
  vertex: ImageCoordinate;
  b: ImageCoordinate;
  angleDeg: number;
}

export interface ReviewPin {
  id: string;
  index: number;
  x: number;
  y: number;
  note: string;
  createdAt: number;
}

export interface BatchPairItem {
  id: string;
  label: string;
  leftFile: File;
  rightFile: File;
  status: 'pending' | 'ready' | 'error';
  changedPercent: number | null;
  ssim: number | null;
  passed: boolean | null;
}

export interface InspectionSettings {
  mode: ComparisonMode;
  dividerTheme: DividerTheme;
  splitOrientation: SplitOrientation;
  diffMode: DiffDisplayMode;
  diffChannel: DiffChannelFilter;
  diffMetric: DiffMetric;
  ignoreAntiAliasing: boolean;
  thresholdPercent: number;
  amplificationPercent: number;
  diffOpacityPercent: number;
  degreeThreshold: number;
  passThresholdPercent: number;
}

export interface NamedPreset {
  id: string;
  name: string;
  builtIn: boolean;
  settings: InspectionSettings;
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
  metric?: DiffMetric;
  ignoreAntiAliasing?: boolean;
  subjectMask?: SubjectMaskBuffer | null;
  sampleRadiusPx: number;
}

export interface DiffSummaryStats {
  totalPixels: number;
  changedPixels: number;
  changedPercent: number;
  meanDeltaPercent: number;
  maxDeltaPercent: number;
  ssim: number;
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

export type VisionMode = 'pose' | 'face' | 'hand';

export interface SilhouetteMask {
  width: number;
  height: number;
  data: Uint8Array;
}

export interface SilhouetteComparisonStats {
  iouPercent: number;
  intersectionPixels: number;
  unionPixels: number;
  growthPixels: number;
  shrinkagePixels: number;
  growthPercent: number;
  shrinkagePercent: number;
}

export interface FaceSymmetryMetrics {
  eyeOpennessLeft: number;
  eyeOpennessRight: number;
  eyeSymmetryPercent: number;
  browHeightDeltaNorm: number;
  mouthWidthNorm: number;
  mouthTiltDeg: number;
  overallSymmetryPercent: number;
}

export interface FaceDetectionResult {
  slot: ImageSlotId;
  faces: PoseLandmarkPoint[][];
  metrics: FaceSymmetryMetrics | null;
  detectedAt: number;
  inferenceMs: number;
}

export interface DetectedHandInfo {
  handedness: 'Left' | 'Right' | 'Unknown';
  score: number;
  landmarks: PoseLandmarkPoint[];
  fingerSpreadDeg: number;
}

export interface HandDetectionResult {
  slot: ImageSlotId;
  hands: DetectedHandInfo[];
  detectedAt: number;
  inferenceMs: number;
}

export interface PoseDetectionResult {
  slot: ImageSlotId;
  landmarks: PoseLandmarkPoint[];
  regions: Record<BodyPartId, BodyPartRegion | null>;
  allPoses?: PoseLandmarkPoint[][];
  selectedPoseIndex?: number;
  segmentationMask?: SilhouetteMask | null;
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
