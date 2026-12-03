import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LoadedImageAsset, PoseLandmarkPoint } from '../types';
import { MediaPipePoseService } from './poseService';

function makeAsset(id: 'left' | 'right', width = 100, height = 100): LoadedImageAsset {
  return {
    id,
    name: `${id}.png`,
    width,
    height,
    originalWidth: width,
    originalHeight: height,
    isAligned: false,
    sizeBytes: width * height * 4,
    mimeType: 'image/png',
    objectUrl: `blob:${id}`,
    bitmap: { width, height, close: vi.fn() } as unknown as ImageBitmap,
    imageData: {
      width,
      height,
      data: new Uint8ClampedArray(width * height * 4),
    } as ImageData,
  };
}

function makePosePoints(offsetX: number): PoseLandmarkPoint[] {
  return Array.from({ length: 33 }, (_, i) => ({
    x: offsetX + (i % 3) * 0.02,
    y: 0.2 + (i / 33) * 0.6,
    z: 0,
    visibility: 0.95,
  }));
}

describe('MediaPipePoseService (Phase 3 multi-pose, segmentation, face & hand)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('extracts multi-person poses and silhouette mask while closing MPMask native handles', async () => {
    const closeMaskMock = vi.fn();
    const mockDetect = vi.fn(() => ({
      landmarks: [makePosePoints(0.25), makePosePoints(0.75)],
      worldLandmarks: [],
      segmentationMasks: [
        {
          width: 2,
          height: 2,
          getAsFloat32Array: () => new Float32Array([0.1, 0.9, 0.85, 0.2]),
          close: closeMaskMock,
        },
      ],
    }));

    const service = new MediaPipePoseService({
      visionLoader: async () =>
        ({
          FilesetResolver: {
            forVisionTasks: vi.fn(async () => ({})),
          },
          PoseLandmarker: {
            createFromOptions: vi.fn(async () => ({
              detect: mockDetect,
              close: vi.fn(),
            })),
          },
        }) as unknown as typeof import('@mediapipe/tasks-vision'),
    });

    const asset = makeAsset('left');
    const result = await service.detectPose(asset);

    expect(result).not.toBeNull();
    expect(result?.allPoses).toHaveLength(2);
    expect(result?.selectedPoseIndex).toBe(0);
    expect(result?.segmentationMask?.width).toBe(2);
    expect(Array.from(result?.segmentationMask?.data ?? [])).toEqual([0, 1, 1, 0]);
    expect(closeMaskMock).toHaveBeenCalledTimes(1);

    // Cached second call returns cloned result without invoking landmarker.detect again
    const cached = await service.detectPose(asset);
    expect(cached?.allPoses).toHaveLength(2);
    expect(mockDetect).toHaveBeenCalledTimes(1);

    service.dispose();
  });

  it('returns null gracefully when 0 poses are detected', async () => {
    const service = new MediaPipePoseService({
      visionLoader: async () =>
        ({
          FilesetResolver: { forVisionTasks: vi.fn(async () => ({})) },
          PoseLandmarker: {
            createFromOptions: vi.fn(async () => ({
              detect: () => ({ landmarks: [], worldLandmarks: [] }),
              close: vi.fn(),
            })),
          },
        }) as unknown as typeof import('@mediapipe/tasks-vision'),
    });

    const res = await service.detectPose(makeAsset('right'));
    expect(res).toBeNull();
    service.dispose();
  });

  it('detects face landmarks + symmetry metrics and hand landmarks + handedness', async () => {
    const facePts = Array.from({ length: 468 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
    facePts[33] = { x: 0.35, y: 0.4, z: 0 };
    facePts[133] = { x: 0.43, y: 0.4, z: 0 };
    facePts[159] = { x: 0.39, y: 0.38, z: 0 };
    facePts[145] = { x: 0.39, y: 0.42, z: 0 };
    facePts[362] = { x: 0.57, y: 0.4, z: 0 };
    facePts[263] = { x: 0.65, y: 0.4, z: 0 };
    facePts[386] = { x: 0.61, y: 0.38, z: 0 };
    facePts[374] = { x: 0.61, y: 0.42, z: 0 };
    facePts[105] = { x: 0.39, y: 0.33, z: 0 };
    facePts[334] = { x: 0.61, y: 0.33, z: 0 };
    facePts[61] = { x: 0.42, y: 0.65, z: 0 };
    facePts[291] = { x: 0.58, y: 0.65, z: 0 };

    const handPts = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
    handPts[0] = { x: 0.5, y: 0.8, z: 0 };
    handPts[4] = { x: 0.3, y: 0.8, z: 0 };
    handPts[20] = { x: 0.5, y: 0.6, z: 0 };

    const service = new MediaPipePoseService({
      visionLoader: async () =>
        ({
          FilesetResolver: { forVisionTasks: vi.fn(async () => ({})) },
          FaceLandmarker: {
            createFromOptions: vi.fn(async () => ({
              detect: () => ({ faceLandmarks: [facePts] }),
              close: vi.fn(),
            })),
          },
          HandLandmarker: {
            createFromOptions: vi.fn(async () => ({
              detect: () => ({
                landmarks: [handPts],
                handedness: [[{ categoryName: 'Right', score: 0.96 }]],
              }),
              close: vi.fn(),
            })),
          },
        }) as unknown as typeof import('@mediapipe/tasks-vision'),
    });

    const asset = makeAsset('left');
    const faceRes = await service.detectFace(asset);
    expect(faceRes).not.toBeNull();
    expect(faceRes?.faces).toHaveLength(1);
    expect(faceRes?.metrics?.eyeSymmetryPercent).toBeCloseTo(100, 1);

    const handRes = await service.detectHand(asset);
    expect(handRes).not.toBeNull();
    expect(handRes?.hands).toHaveLength(1);
    expect(handRes?.hands[0].handedness).toBe('Right');
    expect(handRes?.hands[0].fingerSpreadDeg).toBeCloseTo(90, 2);

    service.dispose();
  });
});
