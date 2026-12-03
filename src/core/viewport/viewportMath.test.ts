import { describe, expect, it } from 'vitest';
import {
  clamp,
  clampSplitRatio,
  clampTransformToModeBounds,
  computeActualSizeTransform,
  computeFitTransform,
  DEFAULT_SPLIT_RATIO,
  frameNormalizedBounds,
  imageToScreen,
  MAX_ZOOM,
  MIN_ZOOM,
  panByDelta,
  pointerXToSplitRatio,
  screenToImage,
  syncTransformAcrossBounds,
  zoomAtPoint,
} from './viewportMath';

describe('viewportMath', () => {
  it('clamps split ratio between 0 and 1', () => {
    expect(clampSplitRatio(-0.4)).toBe(0);
    expect(clampSplitRatio(1.4)).toBe(1);
    expect(clampSplitRatio(0.5)).toBe(0.5);
    expect(pointerXToSplitRatio(250, 500)).toBe(0.5);
    expect(pointerXToSplitRatio(100, 0)).toBe(0.5);
  });

  it('computes centered fit transform', () => {
    const transform = computeFitTransform(1000, 500, { width: 600, height: 600 }, 50);
    expect(transform.zoom).toBeCloseTo(0.5, 5);
    expect(transform.panX).toBeCloseTo(50, 5);
    expect(transform.panY).toBeCloseTo(175, 5);
  });

  it('computes 1:1 actual size transform', () => {
    const transform = computeActualSizeTransform(400, 200, { width: 800, height: 600 });
    expect(transform).toEqual({ zoom: 1, panX: 200, panY: 200 });
  });

  it('preserves anchor pixel coordinate when zooming at point', () => {
    const initial = { zoom: 1, panX: 100, panY: 50 };
    const anchorX = 300;
    const anchorY = 200;
    const beforeImg = screenToImage(anchorX, anchorY, initial);

    const zoomed = zoomAtPoint(initial, 2.5, anchorX, anchorY);
    const afterImg = screenToImage(anchorX, anchorY, zoomed);

    expect(afterImg.x).toBeCloseTo(beforeImg.x, 5);
    expect(afterImg.y).toBeCloseTo(beforeImg.y, 5);
  });

  it('clamps zoom to MIN_ZOOM, custom minZoom, and MAX_ZOOM', () => {
    const t = { zoom: 1, panX: 0, panY: 0 };
    expect(zoomAtPoint(t, 0.001, 0, 0).zoom).toBe(MIN_ZOOM);
    expect(zoomAtPoint(t, 0.2, 0, 0, 0.5).zoom).toBe(0.5);
    expect(zoomAtPoint(t, 999, 0, 0).zoom).toBe(MAX_ZOOM);
  });

  it('pans by delta and round-trips screen/image coordinates', () => {
    const panned = panByDelta({ zoom: 2, panX: 10, panY: 20 }, 30, -10);
    expect(panned).toEqual({ zoom: 2, panX: 40, panY: 10 });

    const screen = imageToScreen(100, 50, panned);
    const img = screenToImage(screen.x, screen.y, panned);
    expect(img.x).toBeCloseTo(100, 5);
    expect(img.y).toBeCloseTo(50, 5);
  });

  it('frames normalized bounding boxes inside the viewport', () => {
    const transform = frameNormalizedBounds(
      {
        minX: 0.25,
        minY: 0.25,
        maxX: 0.5,
        maxY: 0.5,
        width: 0.25,
        height: 0.25,
        centerX: 0.375,
        centerY: 0.375,
      },
      1000,
      1000,
      { width: 800, height: 800 },
      0,
    );
    expect(transform.zoom).toBeCloseTo(3.2, 5);
    const screenCenter = imageToScreen(375, 375, transform);
    expect(screenCenter.x).toBeCloseTo(400, 4);
    expect(screenCenter.y).toBeCloseTo(400, 4);
  });

  it('contains zoomed and panned transforms inside full viewport and side-by-side panes', () => {
    // Full viewport (split/diff): image smaller than viewport stays centered
    const centered = clampTransformToModeBounds(
      { zoom: 0.5, panX: -500, panY: 500 },
      1000,
      800,
      { width: 1200, height: 800 },
      'split',
    );
    expect(centered.panX).toBeCloseTo(350, 5);
    expect(centered.panY).toBeCloseTo(200, 5);

    // Full viewport zoomed in: clamps edges flush to viewport
    const clampedZoomed = clampTransformToModeBounds(
      { zoom: 2, panX: 150, panY: -2000 },
      1000,
      800,
      { width: 1000, height: 800 },
      'diff',
    );
    expect(clampedZoomed.panX).toBe(0);
    expect(clampedZoomed.panY).toBe(-800);

    // Side-by-side horizontal: image zoomed in clamps cleanly within 50% pane bounds
    const sideClamped = clampTransformToModeBounds(
      { zoom: 1, panX: 900, panY: -500 },
      1000,
      800,
      { width: 1000, height: 800 },
      'side-by-side',
      false,
    );
    expect(sideClamped.panX).toBe(250);
    expect(sideClamped.panY).toBe(0);

    // Side-by-side stacked mobile: clamps Y cleanly within top/bottom 50% pane
    const stackedClamped = clampTransformToModeBounds(
      { zoom: 1, panX: 500, panY: -1000 },
      800,
      1000,
      { width: 400, height: 800 },
      'side-by-side',
      true,
    );
    expect(stackedClamped.panX).toBe(0);
    expect(stackedClamped.panY).toBe(-400);
  });

  it('guards against NaN, Infinity, zero, and inverted bounds safely', () => {
    expect(clamp(NaN, 2, 10)).toBe(2);
    expect(clamp(50, 10, 2)).toBe(10);
    expect(clamp(-5, 10, 2)).toBe(2);

    expect(pointerXToSplitRatio(NaN, 500)).toBe(DEFAULT_SPLIT_RATIO);
    expect(pointerXToSplitRatio(100, -10)).toBe(DEFAULT_SPLIT_RATIO);

    expect(computeFitTransform(NaN, 500, { width: 800, height: 600 })).toEqual({
      zoom: 1,
      panX: 0,
      panY: 0,
    });
    expect(computeActualSizeTransform(NaN, 200, { width: 800, height: 600 })).toEqual({
      zoom: 1,
      panX: 0,
      panY: 0,
    });

    const base = { zoom: 2, panX: 10, panY: 20 };
    expect(zoomAtPoint(base, NaN, 100, 100)).toBe(base);
    expect(zoomAtPoint(base, 3, NaN, 100)).toBe(base);
    expect(zoomAtPoint(base, 2, 100, 100, NaN)).toBe(base);
    expect(zoomAtPoint({ zoom: 0, panX: 0, panY: 0 }, 2, 100, 100)).toEqual({
      zoom: MIN_ZOOM,
      panX: 0,
      panY: 0,
    });

    expect(panByDelta(base, 0, 0)).toBe(base);
    expect(panByDelta(base, NaN, 10)).toBe(base);

    expect(screenToImage(100, 50, { zoom: 0, panX: 0, panY: 0 })).toEqual({ x: 100, y: 50 });

    const sanitized = clampTransformToModeBounds(
      { zoom: NaN, panX: NaN, panY: NaN },
      1000,
      800,
      { width: 1000, height: 800 },
      'split',
      false,
      NaN,
    );
    expect(Number.isFinite(sanitized.zoom)).toBe(true);
    expect(Number.isFinite(sanitized.panX)).toBe(true);
    expect(Number.isFinite(sanitized.panY)).toBe(true);

    expect(
      frameNormalizedBounds(
        {
          minX: 0,
          minY: 0,
          maxX: 0,
          maxY: 0,
          width: NaN,
          height: 0.2,
          centerX: 0.5,
          centerY: 0.5,
        },
        1000,
        1000,
        { width: 800, height: 800 },
      ),
    ).toEqual({ zoom: 1, panX: 0, panY: 0 });
  });

  it('syncs pan and clamps smaller target bounds without exposing black gaps in Side mode', () => {
    const leftBounds = { width: 2000, height: 3000 };
    const rightBounds = { width: 1000, height: 1500 };
    const viewport = { width: 1000, height: 800 };

    const leftTransform = clampTransformToModeBounds(
      { zoom: 1, panX: -1200, panY: -1000 },
      leftBounds.width,
      leftBounds.height,
      viewport,
      'side-by-side',
      false,
      0.25,
    );

    const syncedRight = syncTransformAcrossBounds(
      leftTransform,
      leftBounds,
      rightBounds,
      viewport,
      'side-by-side',
      false,
      0.5,
    );

    // Right image (width 1000 * zoom 1 = 1000) must cover [500..1000] right pane:
    // rendered panX = syncedRight.panX + 250; right edge = syncedRight.panX + 250 + 1000 >= 1000 => panX >= -250
    expect(syncedRight.panX).toBeGreaterThanOrEqual(-250);
    expect(syncedRight.panX).toBeLessThanOrEqual(250);
    expect(syncedRight.zoom).toBeGreaterThanOrEqual(0.5);
  });
});
