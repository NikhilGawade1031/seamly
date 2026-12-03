import { describe, expect, it } from 'vitest';
import { IDENTITY_ALIGNMENT } from '../alignment/imageAlignment';
import type { BodyPartComparison } from '../types';
import {
  buildQaReportBundle,
  computeProtractorMeasurement,
  computeRulerMeasurement,
  createReviewPin,
  removeReviewPin,
  updateReviewPinNote,
} from './measurementAndReport';

describe('measurementAndReport', () => {
  it('computes 2-point ruler dx, dy, Euclidean pixel distance, and angle', () => {
    const horiz = computeRulerMeasurement({ x: 10, y: 20 }, { x: 40, y: 20 }, 'r1');
    expect(horiz).toEqual({
      id: 'r1',
      a: { x: 10, y: 20 },
      b: { x: 40, y: 20 },
      dx: 30,
      dy: 0,
      distancePx: 30,
      angleDeg: 0,
    });

    const diag = computeRulerMeasurement({ x: 0, y: 0 }, { x: 3, y: 4 }, 'r2');
    expect(diag?.dx).toBe(3);
    expect(diag?.dy).toBe(4);
    expect(diag?.distancePx).toBeCloseTo(5, 5);
    expect(diag?.angleDeg).toBeCloseTo((Math.atan2(4, 3) * 180) / Math.PI, 4);

    const zero = computeRulerMeasurement({ x: 5, y: 5 }, { x: 5, y: 5 });
    expect(zero?.distancePx).toBe(0);
    expect(zero?.angleDeg).toBe(0);

    expect(computeRulerMeasurement({ x: Number.NaN, y: 0 }, { x: 1, y: 1 })).toBeNull();
  });

  it('computes 3-point protractor interior angles cleanly across right, straight, and degenerate rays', () => {
    const rightAngle = computeProtractorMeasurement(
      { x: 0, y: 10 },
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      'p1',
    );
    expect(rightAngle?.angleDeg).toBeCloseTo(90, 5);

    const straightAngle = computeProtractorMeasurement(
      { x: -10, y: 0 },
      { x: 0, y: 0 },
      { x: 10, y: 0 },
    );
    expect(straightAngle?.angleDeg).toBeCloseTo(180, 5);

    const zeroDeg = computeProtractorMeasurement(
      { x: 10, y: 0 },
      { x: 0, y: 0 },
      { x: 20, y: 0 },
    );
    expect(zeroDeg?.angleDeg).toBeCloseTo(0, 5);

    const coincident = computeProtractorMeasurement(
      { x: 5, y: 5 },
      { x: 5, y: 5 },
      { x: 10, y: 5 },
    );
    expect(coincident?.angleDeg).toBe(0);

    expect(
      computeProtractorMeasurement({ x: 0, y: 0 }, { x: Number.NaN, y: 0 }, { x: 1, y: 1 }),
    ).toBeNull();
  });

  it('creates, edits, removes, and reindexes numbered review pins cleanly', () => {
    const pin1 = createReviewPin([], { x: 120.4, y: 88.6 }, 'Seam alignment mismatch');
    expect(pin1).not.toBeNull();
    expect(pin1?.index).toBe(1);
    expect(pin1?.x).toBe(120);
    expect(pin1?.y).toBe(89);

    const pin2 = createReviewPin([pin1!], { x: 240, y: 150 }, 'Sleeve crease');
    expect(pin2?.index).toBe(2);

    const updated = updateReviewPinNote([pin1!, pin2!], pin2!.id, 'Updated sleeve crease');
    expect(updated[1].note).toBe('Updated sleeve crease');

    const afterDelete = removeReviewPin(updated, pin1!.id);
    expect(afterDelete).toHaveLength(1);
    expect(afterDelete[0].id).toBe(pin2!.id);
    expect(afterDelete[0].index).toBe(1);

    expect(createReviewPin([], { x: Number.NaN, y: 10 }, 'bad')).toBeNull();
  });

  it('builds a structured JSON and Markdown QA report bundle', () => {
    const ruler = computeRulerMeasurement({ x: 10, y: 10 }, { x: 13, y: 14 }, 'r1')!;
    const protractor = computeProtractorMeasurement(
      { x: 0, y: 10 },
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      'a1',
    )!;
    const pin = createReviewPin([], { x: 50, y: 60 }, 'Check collar stitching')!;

    const comparisons: BodyPartComparison[] = [
      {
        id: 'left_arm',
        category: 'arms_hands',
        label: 'Left Arm',
        leftRegion: null,
        rightRegion: null,
        angleDeltaDeg: 14.5,
        centroidShiftPx: 6.2,
        regionDiffPercent: 8.4,
      },
    ];

    const bundle = buildQaReportBundle({
      generatedAtIso: '2026-12-03T15:00:00.000Z',
      leftName: 'before.png',
      rightName: 'after.png',
      leftDimensions: { width: 1024, height: 1024 },
      rightDimensions: { width: 1024, height: 1024 },
      mode: 'diff',
      diffMetric: 'cielab',
      diffStats: {
        totalPixels: 1048576,
        changedPixels: 12345,
        changedPercent: 1.18,
        meanDeltaPercent: 0.42,
        maxDeltaPercent: 48.5,
        ssim: 0.964,
      },
      silhouetteStats: {
        iouPercent: 93.2,
        intersectionPixels: 180000,
        unionPixels: 193133,
        growthPixels: 8000,
        shrinkagePixels: 5133,
        growthPercent: 4.14,
        shrinkagePercent: 2.66,
      },
      rightAlignment: { ...IDENTITY_ALIGNMENT, x: -3, y: 2 },
      bodyPartComparisons: comparisons,
      rulers: [ruler],
      protractors: [protractor],
      pins: [pin],
    });

    expect(bundle.data.leftName).toBe('before.png');
    expect(bundle.data.diffStats?.ssim).toBe(0.964);
    expect(bundle.data.pins).toHaveLength(1);
    expect(JSON.parse(bundle.jsonText).diffMetric).toBe('cielab');

    expect(bundle.markdown).toContain('# Seamly QA Inspection Report');
    expect(bundle.markdown).toContain('before.png');
    expect(bundle.markdown).toContain('0.964');
    expect(bundle.markdown).toContain('93.2%');
    expect(bundle.markdown).toContain('Left Arm');
    expect(bundle.markdown).toContain('5.0 px');
    expect(bundle.markdown).toContain('90.0°');
    expect(bundle.markdown).toContain('Check collar stitching');

    // Minimal empty state without throwing
    const emptyBundle = buildQaReportBundle({
      generatedAtIso: '2026-12-03T15:00:00.000Z',
      leftName: null,
      rightName: null,
      leftDimensions: null,
      rightDimensions: null,
      mode: 'side-by-side',
      diffMetric: 'rgba',
      diffStats: null,
      silhouetteStats: null,
      rightAlignment: IDENTITY_ALIGNMENT,
      bodyPartComparisons: [],
      rulers: [],
      protractors: [],
      pins: [],
    });
    expect(emptyBundle.markdown).toContain('# Seamly QA Inspection Report');
  });
});
