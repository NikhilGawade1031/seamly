import { describe, expect, it } from 'vitest';
import {
  clampSplitRatio,
  clampTransformToModeBounds,
  computeActualSizeTransform,
  computeFitTransform,
  frameNormalizedBounds,
  imageToScreen,
  MAX_ZOOM,
  MIN_ZOOM,
  panByDelta,
  pointerXToSplitRatio,
  screenToImage,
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
});
