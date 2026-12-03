import type {
  FaceLandmarker,
  HandLandmarker,
  MPMask,
  PoseLandmarker,
} from '@mediapipe/tasks-vision';
import type {
  DetectedHandInfo,
  FaceDetectionResult,
  HandDetectionResult,
  ImageSlotId,
  LoadedImageAsset,
  PoseDetectionResult,
  PoseLandmarkPoint,
  SilhouetteMask,
} from '../types';
import { classifyPoseLandmarks } from './bodyPartClassifier';
import {
  computeFaceSymmetryMetrics,
  computeHandSpreadDeg,
  thresholdConfidenceMask,
} from './visionAnalytics';
import { createLogger } from '@/lib/logger';

const logger = createLogger('PoseService');

const LOCAL_WASM_BASE_PATH = '/mediapipe/wasm';
const POSE_MODEL_ASSET_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
const FACE_MODEL_ASSET_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const HAND_MODEL_ASSET_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

const MAX_POSES = 4;
const MAX_FACES = 2;
const MAX_HANDS = 4;

export type PoseEngineStatus = 'idle' | 'initializing' | 'ready' | 'detecting' | 'error';

export type VisionModule = typeof import('@mediapipe/tasks-vision');

export interface MediaPipePoseServiceOptions {
  visionLoader?: () => Promise<VisionModule>;
}

export interface PoseDetectorService {
  getStatus(): PoseEngineStatus;
  initialize(): Promise<void>;
  detectPose(asset: LoadedImageAsset, paddingNormalized?: number): Promise<PoseDetectionResult | null>;
  detectFace(asset: LoadedImageAsset): Promise<FaceDetectionResult | null>;
  detectHand(asset: LoadedImageAsset): Promise<HandDetectionResult | null>;
  dispose(): void;
}

interface CachedPoseEntry {
  allPoses: PoseLandmarkPoint[][];
  segmentationMask: SilhouetteMask | null;
}

function normalizeLandmarkList(
  raw: ReadonlyArray<{ x: number; y: number; z: number; visibility?: number }>,
): PoseLandmarkPoint[] {
  return raw.map((lm) => ({
    x: Number.isFinite(lm.x) ? lm.x : 0,
    y: Number.isFinite(lm.y) ? lm.y : 0,
    z: Number.isFinite(lm.z) ? lm.z : 0,
    visibility: Number.isFinite(lm.visibility) ? (lm.visibility as number) : 1,
  }));
}

function extractCombinedSilhouetteMask(masks: MPMask[] | undefined): SilhouetteMask | null {
  if (!masks || masks.length === 0) return null;
  let combined: SilhouetteMask | null = null;
  try {
    for (const mask of masks) {
      const w = mask.width;
      const h = mask.height;
      if (!w || !h) continue;
      const floats = mask.getAsFloat32Array();
      const binary = thresholdConfidenceMask(floats, w, h, 0.5);
      if (!combined) {
        combined = binary;
      } else if (combined.width === binary.width && combined.height === binary.height) {
        for (let i = 0; i < combined.data.length; i += 1) {
          if (binary.data[i] > 0) combined.data[i] = 1;
        }
      }
    }
  } finally {
    for (const mask of masks) {
      try {
        mask.close();
      } catch {
        // Ignore already-closed masks
      }
    }
  }
  return combined;
}

/**
 * Decoupled client-side MediaPipe Vision service supporting multi-person Pose Landmarker
 * (with foreground silhouette segmentation masks), Face Landmarker, and Hand Landmarker.
 * Loads WASM locally from /mediapipe/wasm and runs inference strictly inside the browser.
 */
export class MediaPipePoseService implements PoseDetectorService {
  private readonly visionLoader: () => Promise<VisionModule>;
  private visionFilesetPromise: Promise<Awaited<ReturnType<VisionModule['FilesetResolver']['forVisionTasks']>>> | null = null;

  private landmarker: PoseLandmarker | null = null;
  private faceLandmarker: FaceLandmarker | null = null;
  private handLandmarker: HandLandmarker | null = null;

  private initPromise: Promise<void> | null = null;
  private faceInitPromise: Promise<void> | null = null;
  private handInitPromise: Promise<void> | null = null;

  private status: PoseEngineStatus = 'idle';
  private activeDelegate: 'GPU' | 'CPU' | null = null;
  private faceDelegate: 'GPU' | 'CPU' | null = null;
  private handDelegate: 'GPU' | 'CPU' | null = null;

  private activeDetections = 0;
  private generation = 0;
  private queue: Promise<void> = Promise.resolve();

  private poseCache = new WeakMap<ImageBitmap, CachedPoseEntry | null>();
  private faceCache = new WeakMap<ImageBitmap, PoseLandmarkPoint[][] | null>();
  private handCache = new WeakMap<ImageBitmap, DetectedHandInfo[] | null>();

  constructor(options: MediaPipePoseServiceOptions = {}) {
    this.visionLoader = options.visionLoader ?? (() => import('@mediapipe/tasks-vision'));
  }

  getStatus(): PoseEngineStatus {
    return this.status;
  }

  private async getVisionFileset() {
    if (!this.visionFilesetPromise) {
      this.visionFilesetPromise = (async () => {
        const { FilesetResolver } = await this.visionLoader();
        return FilesetResolver.forVisionTasks(LOCAL_WASM_BASE_PATH);
      })();
    }
    return this.visionFilesetPromise;
  }

  private buildPoseOptions(delegate: 'GPU' | 'CPU') {
    return {
      baseOptions: {
        modelAssetPath: POSE_MODEL_ASSET_URL,
        delegate,
      },
      runningMode: 'IMAGE' as const,
      numPoses: MAX_POSES,
      minPoseDetectionConfidence: 0.35,
      minPosePresenceConfidence: 0.35,
      outputSegmentationMasks: true,
    };
  }

  private buildFaceOptions(delegate: 'GPU' | 'CPU') {
    return {
      baseOptions: {
        modelAssetPath: FACE_MODEL_ASSET_URL,
        delegate,
      },
      runningMode: 'IMAGE' as const,
      numFaces: MAX_FACES,
      minFaceDetectionConfidence: 0.35,
      minFacePresenceConfidence: 0.35,
    };
  }

  private buildHandOptions(delegate: 'GPU' | 'CPU') {
    return {
      baseOptions: {
        modelAssetPath: HAND_MODEL_ASSET_URL,
        delegate,
      },
      runningMode: 'IMAGE' as const,
      numHands: MAX_HANDS,
      minHandDetectionConfidence: 0.35,
      minHandPresenceConfidence: 0.35,
    };
  }

  private async createWithFallback<T extends { close(): void }>(
    createFn: (vision: Awaited<ReturnType<VisionModule['FilesetResolver']['forVisionTasks']>>, delegate: 'GPU' | 'CPU') => Promise<T>,
    label: string,
  ): Promise<{ instance: T; delegate: 'GPU' | 'CPU' }> {
    const vision = await this.getVisionFileset();
    try {
      const instance = await createFn(vision, 'GPU');
      return { instance, delegate: 'GPU' };
    } catch (gpuError) {
      logger.warn(`${label} GPU delegate initialization failed, falling back to CPU`, {
        error: gpuError instanceof Error ? gpuError.message : String(gpuError),
      });
      const instance = await createFn(vision, 'CPU');
      return { instance, delegate: 'CPU' };
    }
  }

  private async createPoseLandmarker(delegate: 'GPU' | 'CPU'): Promise<PoseLandmarker> {
    const { PoseLandmarker } = await this.visionLoader();
    const vision = await this.getVisionFileset();
    return PoseLandmarker.createFromOptions(vision, this.buildPoseOptions(delegate));
  }

  private closeSafely(target: { close(): void } | null, label: string): void {
    if (!target) return;
    try {
      target.close();
    } catch (error) {
      logger.warn(`Error closing ${label}`, {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  async initialize(): Promise<void> {
    if (this.landmarker) {
      if (this.activeDetections === 0) {
        this.status = 'ready';
      }
      return;
    }
    if (this.initPromise) {
      return this.initPromise;
    }

    const gen = this.generation;
    this.status = 'initializing';

    this.initPromise = (async () => {
      try {
        const { PoseLandmarker } = await this.visionLoader();
        if (gen !== this.generation) return;

        const { instance, delegate } = await this.createWithFallback(
          (vision, del) => PoseLandmarker.createFromOptions(vision, this.buildPoseOptions(del)),
          'PoseLandmarker',
        );

        if (gen !== this.generation) {
          instance.close();
          return;
        }

        this.landmarker = instance;
        this.activeDelegate = delegate;
        this.status = this.activeDetections > 0 ? 'detecting' : 'ready';
        logger.info(`MediaPipe PoseLandmarker initialized (${delegate})`);
      } catch (error) {
        if (gen === this.generation) {
          this.status = 'error';
          this.initPromise = null;
          this.activeDelegate = null;
        }
        throw error;
      }
    })();

    return this.initPromise;
  }

  private async initializeFace(): Promise<void> {
    if (this.faceLandmarker) return;
    if (this.faceInitPromise) return this.faceInitPromise;

    const gen = this.generation;
    this.faceInitPromise = (async () => {
      try {
        const { FaceLandmarker } = await this.visionLoader();
        if (gen !== this.generation) return;
        const { instance, delegate } = await this.createWithFallback(
          (vision, del) => FaceLandmarker.createFromOptions(vision, this.buildFaceOptions(del)),
          'FaceLandmarker',
        );
        if (gen !== this.generation) {
          instance.close();
          return;
        }
        this.faceLandmarker = instance;
        this.faceDelegate = delegate;
        logger.info(`MediaPipe FaceLandmarker initialized (${delegate})`);
      } catch (error) {
        if (gen === this.generation) {
          this.faceInitPromise = null;
          this.faceDelegate = null;
        }
        throw error;
      }
    })();

    return this.faceInitPromise;
  }

  private async initializeHand(): Promise<void> {
    if (this.handLandmarker) return;
    if (this.handInitPromise) return this.handInitPromise;

    const gen = this.generation;
    this.handInitPromise = (async () => {
      try {
        const { HandLandmarker } = await this.visionLoader();
        if (gen !== this.generation) return;
        const { instance, delegate } = await this.createWithFallback(
          (vision, del) => HandLandmarker.createFromOptions(vision, this.buildHandOptions(del)),
          'HandLandmarker',
        );
        if (gen !== this.generation) {
          instance.close();
          return;
        }
        this.handLandmarker = instance;
        this.handDelegate = delegate;
        logger.info(`MediaPipe HandLandmarker initialized (${delegate})`);
      } catch (error) {
        if (gen === this.generation) {
          this.handInitPromise = null;
          this.handDelegate = null;
        }
        throw error;
      }
    })();

    return this.handInitPromise;
  }

  private runQueued<T>(task: () => Promise<T>): Promise<T> {
    const next = this.queue.then(task, task);
    this.queue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  private buildPoseResult(
    slot: ImageSlotId,
    entry: CachedPoseEntry,
    inferenceMs: number,
    paddingNormalized: number,
  ): PoseDetectionResult {
    const classified = classifyPoseLandmarks(
      slot,
      entry.allPoses[0],
      inferenceMs,
      paddingNormalized,
    );
    return {
      ...classified,
      allPoses: entry.allPoses,
      selectedPoseIndex: 0,
      segmentationMask: entry.segmentationMask,
    };
  }

  async detectPose(
    asset: LoadedImageAsset,
    paddingNormalized = 0.04,
  ): Promise<PoseDetectionResult | null> {
    if (!asset?.bitmap || asset.bitmap.width <= 0 || asset.bitmap.height <= 0) {
      logger.warn('Skipping pose detection for invalid or closed bitmap', { slot: asset?.id });
      return null;
    }

    if (this.poseCache.has(asset.bitmap)) {
      const cached = this.poseCache.get(asset.bitmap) ?? null;
      if (!cached) return null;
      return this.buildPoseResult(asset.id as ImageSlotId, cached, 0, paddingNormalized);
    }

    const gen = this.generation;

    return this.runQueued(async () => {
      if (gen !== this.generation) return null;
      if (asset.bitmap.width <= 0 || asset.bitmap.height <= 0) return null;

      if (this.poseCache.has(asset.bitmap)) {
        const cached = this.poseCache.get(asset.bitmap) ?? null;
        if (!cached) return null;
        return this.buildPoseResult(asset.id as ImageSlotId, cached, 0, paddingNormalized);
      }

      await this.initialize();
      if (gen !== this.generation || !this.landmarker) return null;

      this.activeDetections += 1;
      this.status = 'detecting';
      const start = performance.now();

      try {
        let result;
        try {
          result = this.landmarker.detect(asset.bitmap);
        } catch (detectError) {
          if (this.activeDelegate === 'GPU' && gen === this.generation) {
            logger.warn('GPU pose inference failed, retrying with CPU delegate', {
              error: detectError instanceof Error ? detectError.message : String(detectError),
            });
            this.closeSafely(this.landmarker, 'PoseLandmarker');
            this.landmarker = null;
            this.initPromise = null;
            const cpuLandmarker = await this.createPoseLandmarker('CPU');
            if (gen !== this.generation) {
              cpuLandmarker.close();
              return null;
            }
            this.landmarker = cpuLandmarker;
            this.activeDelegate = 'CPU';
            result = this.landmarker.detect(asset.bitmap);
          } else {
            throw detectError;
          }
        }

        const elapsed = performance.now() - start;
        const segmentationMask = extractCombinedSilhouetteMask(result.segmentationMasks);
        const allPoses = (result.landmarks ?? [])
          .filter((pose) => pose && pose.length > 0)
          .map((pose) => normalizeLandmarkList(pose));

        if (allPoses.length === 0) {
          this.poseCache.set(asset.bitmap, null);
          logger.info('No pose detected in image', { slot: asset.id });
          return null;
        }

        const entry: CachedPoseEntry = { allPoses, segmentationMask };
        this.poseCache.set(asset.bitmap, entry);
        return this.buildPoseResult(
          asset.id as ImageSlotId,
          entry,
          Math.round(elapsed),
          paddingNormalized,
        );
      } catch (error) {
        if (gen === this.generation) {
          this.closeSafely(this.landmarker, 'PoseLandmarker');
          this.landmarker = null;
          this.initPromise = null;
          this.status = 'error';
        }
        throw error;
      } finally {
        this.activeDetections = Math.max(0, this.activeDetections - 1);
        if (gen === this.generation && this.status === 'detecting' && this.activeDetections === 0) {
          this.status = this.landmarker ? 'ready' : 'idle';
        }
      }
    });
  }

  async detectFace(asset: LoadedImageAsset): Promise<FaceDetectionResult | null> {
    if (!asset?.bitmap || asset.bitmap.width <= 0 || asset.bitmap.height <= 0) {
      return null;
    }

    if (this.faceCache.has(asset.bitmap)) {
      const cached = this.faceCache.get(asset.bitmap) ?? null;
      if (!cached || cached.length === 0) return null;
      return {
        slot: asset.id,
        faces: cached,
        metrics: computeFaceSymmetryMetrics(cached[0]),
        detectedAt: Date.now(),
        inferenceMs: 0,
      };
    }

    const gen = this.generation;
    return this.runQueued(async () => {
      if (gen !== this.generation) return null;
      if (asset.bitmap.width <= 0 || asset.bitmap.height <= 0) return null;

      await this.initializeFace();
      if (gen !== this.generation || !this.faceLandmarker) return null;

      const start = performance.now();
      let result;
      try {
        result = this.faceLandmarker.detect(asset.bitmap);
      } catch (err) {
        if (this.faceDelegate === 'GPU' && gen === this.generation) {
          this.closeSafely(this.faceLandmarker, 'FaceLandmarker');
          this.faceLandmarker = null;
          this.faceInitPromise = null;
          const { FaceLandmarker } = await this.visionLoader();
          const vision = await this.getVisionFileset();
          const cpu = await FaceLandmarker.createFromOptions(vision, this.buildFaceOptions('CPU'));
          if (gen !== this.generation) {
            cpu.close();
            return null;
          }
          this.faceLandmarker = cpu;
          this.faceDelegate = 'CPU';
          result = this.faceLandmarker.detect(asset.bitmap);
        } else {
          throw err;
        }
      }

      const elapsed = Math.round(performance.now() - start);
      const faces = (result.faceLandmarks ?? [])
        .filter((f) => f && f.length > 0)
        .map((f) => normalizeLandmarkList(f));

      if (faces.length === 0) {
        this.faceCache.set(asset.bitmap, null);
        return null;
      }

      this.faceCache.set(asset.bitmap, faces);
      return {
        slot: asset.id,
        faces,
        metrics: computeFaceSymmetryMetrics(faces[0]),
        detectedAt: Date.now(),
        inferenceMs: elapsed,
      };
    });
  }

  async detectHand(asset: LoadedImageAsset): Promise<HandDetectionResult | null> {
    if (!asset?.bitmap || asset.bitmap.width <= 0 || asset.bitmap.height <= 0) {
      return null;
    }

    if (this.handCache.has(asset.bitmap)) {
      const cached = this.handCache.get(asset.bitmap) ?? null;
      if (!cached || cached.length === 0) return null;
      return {
        slot: asset.id,
        hands: cached,
        detectedAt: Date.now(),
        inferenceMs: 0,
      };
    }

    const gen = this.generation;
    return this.runQueued(async () => {
      if (gen !== this.generation) return null;
      if (asset.bitmap.width <= 0 || asset.bitmap.height <= 0) return null;

      await this.initializeHand();
      if (gen !== this.generation || !this.handLandmarker) return null;

      const start = performance.now();
      let result;
      try {
        result = this.handLandmarker.detect(asset.bitmap);
      } catch (err) {
        if (this.handDelegate === 'GPU' && gen === this.generation) {
          this.closeSafely(this.handLandmarker, 'HandLandmarker');
          this.handLandmarker = null;
          this.handInitPromise = null;
          const { HandLandmarker } = await this.visionLoader();
          const vision = await this.getVisionFileset();
          const cpu = await HandLandmarker.createFromOptions(vision, this.buildHandOptions('CPU'));
          if (gen !== this.generation) {
            cpu.close();
            return null;
          }
          this.handLandmarker = cpu;
          this.handDelegate = 'CPU';
          result = this.handLandmarker.detect(asset.bitmap);
        } else {
          throw err;
        }
      }

      const elapsed = Math.round(performance.now() - start);
      const rawHands = result.landmarks ?? [];
      if (rawHands.length === 0) {
        this.handCache.set(asset.bitmap, null);
        return null;
      }

      const hands: DetectedHandInfo[] = rawHands.map((lmList, idx) => {
        const landmarks = normalizeLandmarkList(lmList);
        const cat = result.handedness?.[idx]?.[0];
        const rawLabel = cat?.categoryName ?? '';
        const handedness: DetectedHandInfo['handedness'] =
          rawLabel === 'Left' || rawLabel === 'Right' ? rawLabel : 'Unknown';
        return {
          handedness,
          score: Number.isFinite(cat?.score) ? (cat!.score as number) : 1,
          landmarks,
          fingerSpreadDeg: computeHandSpreadDeg(landmarks),
        };
      });

      this.handCache.set(asset.bitmap, hands);
      return {
        slot: asset.id,
        hands,
        detectedAt: Date.now(),
        inferenceMs: elapsed,
      };
    });
  }

  dispose(): void {
    this.generation += 1;
    this.activeDetections = 0;

    this.closeSafely(this.landmarker, 'PoseLandmarker');
    this.closeSafely(this.faceLandmarker, 'FaceLandmarker');
    this.closeSafely(this.handLandmarker, 'HandLandmarker');

    this.landmarker = null;
    this.faceLandmarker = null;
    this.handLandmarker = null;

    this.initPromise = null;
    this.faceInitPromise = null;
    this.handInitPromise = null;
    this.visionFilesetPromise = null;

    this.activeDelegate = null;
    this.faceDelegate = null;
    this.handDelegate = null;

    this.poseCache = new WeakMap();
    this.faceCache = new WeakMap();
    this.handCache = new WeakMap();
    this.status = 'idle';
  }
}

export const poseService = new MediaPipePoseService();
