import type { PoseLandmarker } from '@mediapipe/tasks-vision';
import type { ImageSlotId, LoadedImageAsset, PoseDetectionResult } from '../types';
import { classifyPoseLandmarks } from './bodyPartClassifier';
import { createLogger } from '@/lib/logger';

const logger = createLogger('PoseService');

const LOCAL_WASM_BASE_PATH = '/mediapipe/wasm';
const POSE_MODEL_ASSET_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

export type PoseEngineStatus = 'idle' | 'initializing' | 'ready' | 'detecting' | 'error';

export interface PoseDetectorService {
  getStatus(): PoseEngineStatus;
  initialize(): Promise<void>;
  detectPose(asset: LoadedImageAsset, paddingNormalized?: number): Promise<PoseDetectionResult | null>;
  dispose(): void;
}

/**
 * Decoupled client-side MediaPipe Pose Landmarker service.
 * Loads WASM locally from /mediapipe/wasm and runs inference strictly inside the browser.
 */
export class MediaPipePoseService implements PoseDetectorService {
  private landmarker: PoseLandmarker | null = null;
  private initPromise: Promise<void> | null = null;
  private status: PoseEngineStatus = 'idle';

  getStatus(): PoseEngineStatus {
    return this.status;
  }

  async initialize(): Promise<void> {
    if (this.landmarker) {
      this.status = 'ready';
      return;
    }
    if (this.initPromise) {
      return this.initPromise;
    }

    this.status = 'initializing';
    this.initPromise = (async () => {
      try {
        const { FilesetResolver, PoseLandmarker } = await import('@mediapipe/tasks-vision');
        const vision = await FilesetResolver.forVisionTasks(LOCAL_WASM_BASE_PATH);
        this.landmarker = await PoseLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: POSE_MODEL_ASSET_URL,
            delegate: 'GPU',
          },
          runningMode: 'IMAGE',
          numPoses: 1,
          minPoseDetectionConfidence: 0.35,
          minPosePresenceConfidence: 0.35,
        });
        this.status = 'ready';
        logger.info('MediaPipe PoseLandmarker initialized');
      } catch (gpuError) {
        logger.warn('GPU delegate initialization failed, falling back to CPU', {
          error: gpuError instanceof Error ? gpuError.message : String(gpuError),
        });
        try {
          const { FilesetResolver, PoseLandmarker } = await import('@mediapipe/tasks-vision');
          const vision = await FilesetResolver.forVisionTasks(LOCAL_WASM_BASE_PATH);
          this.landmarker = await PoseLandmarker.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath: POSE_MODEL_ASSET_URL,
              delegate: 'CPU',
            },
            runningMode: 'IMAGE',
            numPoses: 1,
            minPoseDetectionConfidence: 0.35,
            minPosePresenceConfidence: 0.35,
          });
          this.status = 'ready';
          logger.info('MediaPipe PoseLandmarker initialized (CPU fallback)');
        } catch (cpuError) {
          this.status = 'error';
          this.initPromise = null;
          throw cpuError;
        }
      }
    })();

    return this.initPromise;
  }

  async detectPose(
    asset: LoadedImageAsset,
    paddingNormalized = 0.04,
  ): Promise<PoseDetectionResult | null> {
    await this.initialize();
    if (!this.landmarker) return null;

    this.status = 'detecting';
    const start = performance.now();

    try {
      const result = this.landmarker.detect(asset.bitmap);
      const elapsed = performance.now() - start;
      this.status = 'ready';

      const primaryPose = result.landmarks?.[0];
      if (!primaryPose || primaryPose.length === 0) {
        logger.info('No pose detected in image', { slot: asset.id });
        return null;
      }

      const normalizedLandmarks = primaryPose.map((lm) => ({
        x: lm.x,
        y: lm.y,
        z: lm.z,
        visibility: lm.visibility ?? 1,
      }));

      return classifyPoseLandmarks(
        asset.id as ImageSlotId,
        normalizedLandmarks,
        Math.round(elapsed),
        paddingNormalized,
      );
    } catch (error) {
      this.status = 'error';
      throw error;
    }
  }

  dispose(): void {
    if (this.landmarker) {
      this.landmarker.close();
      this.landmarker = null;
    }
    this.initPromise = null;
    this.status = 'idle';
  }
}

export const poseService = new MediaPipePoseService();
