import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlignImagesDialog } from '@/components/dialogs/AlignImagesDialog';
import { ShortcutsDialog } from '@/components/dialogs/ShortcutsDialog';
import { BodyPartsPanel } from '@/components/sidebar/BodyPartsPanel';
import { ProModePanel } from '@/components/sidebar/ProModePanel';
import { RightSidebar } from '@/components/sidebar/RightSidebar';
import {
  SampleRangePanel,
  type SampleRegionPreviewItem,
} from '@/components/sidebar/SampleRangePanel';
import { MagnifierLoupe } from '@/components/viewport/MagnifierLoupe';
import { SplitViewport } from '@/components/viewport/SplitViewport';
import { ViewportToolbar } from '@/components/viewport/ViewportToolbar';
import {
  renderComparisonScene,
  renderCompositeExportCanvas,
  resolveCanvasPalette,
} from '@/core/canvas/diffCanvasRenderer';
import {
  disposeImageAsset,
  extractAlignedPixelBuffer,
  extractRegionPreviewDataUrl,
  loadImageAssetFromFile,
} from '@/core/canvas/imageLoader';
import { createLocalSamplePair } from '@/core/canvas/samplePairs';
import {
  computeDirectionalInvertDiff,
  computePixelDiff,
  diffBufferToCanvas,
  extractDiffSampleRegions,
  samplePixelPair,
  sizePresetToRadiusPx,
} from '@/core/diff/pixelDiffEngine';
import { compareBodyParts } from '@/core/pose/bodyPartClassifier';
import { poseService, type PoseEngineStatus } from '@/core/pose/poseService';
import type {
  BodyPartId,
  ComparisonMode,
  DiffChannelFilter,
  DiffDisplayMode,
  DiffSampleRegion,
  DividerTheme,
  ImageCoordinate,
  ImageSlotId,
  LoadedImageAsset,
  PoseDetectionResult,
  SampleSizePreset,
  SidebarTabId,
  SplitOrientation,
  ViewportTransform,
} from '@/core/types';
import {
  clampSplitRatio,
  clampTransformToModeBounds,
  computeFitTransform,
  DEFAULT_SPLIT_RATIO,
  frameNormalizedBounds,
  zoomAtPoint,
} from '@/core/viewport/viewportMath';
import { useKeyboardShortcuts } from '@/hooks/useKeyboardShortcuts';
import { useViewportInteraction } from '@/hooks/useViewportInteraction';
import { createLogger } from '@/lib/logger';

const logger = createLogger('App');

const MODE_CYCLE: readonly ComparisonMode[] = [
  'side-by-side',
  'split',
  'fade',
  'flicker',
  'diff',
  'invert',
];

const MODE_LABELS: Record<ComparisonMode, string> = {
  'side-by-side': 'Side Mode',
  split: 'Slide Mode',
  fade: 'Fade Mode',
  flicker: 'Flicker Mode',
  diff: 'Diff Mode',
  invert: 'Invert Mode',
};

function sampleSizeToThresholdBoost(size: SampleSizePreset): number {
  switch (size) {
    case 'XS':
      return 1;
    case 'S':
      return 2;
    case 'M':
      return 4;
    case 'L':
      return 8;
    case 'XL':
      return 14;
  }
}

export function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewportContainerRef = useRef<HTMLDivElement | null>(null);
  const detectionRunIdRef = useRef(0);
  const animFrameRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const [leftImage, setLeftImage] = useState<LoadedImageAsset | null>(null);
  const [rightImage, setRightImage] = useState<LoadedImageAsset | null>(null);

  const [mode, setMode] = useState<ComparisonMode>('side-by-side');
  const [toastLabel, setToastLabel] = useState<string | null>(null);
  const [syncZoom, setSyncZoom] = useState(true);
  const [dividerTheme, setDividerTheme] = useState<DividerTheme>('white');
  const [splitOrientation, setSplitOrientation] = useState<SplitOrientation>('vertical');
  const [splitRatio, setSplitRatio] = useState<number>(DEFAULT_SPLIT_RATIO);

  const [leftTransform, setLeftTransform] = useState<ViewportTransform>({ zoom: 1, panX: 0, panY: 0 });
  const [rightTransform, setRightTransform] = useState<ViewportTransform>({ zoom: 1, panX: 0, panY: 0 });
  const [viewportSize, setViewportSize] = useState<{ width: number; height: number }>({
    width: 1200,
    height: 800,
  });

  const [activeTab, setActiveTab] = useState<SidebarTabId>('body-parts');
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
  const [isAlignModalOpen, setIsAlignModalOpen] = useState(false);
  const [isAutoAligned, setIsAutoAligned] = useState(false);
  const [rightOffset, setRightOffset] = useState<ImageCoordinate>({ x: 0, y: 0 });
  const [isLoadingSample, setIsLoadingSample] = useState(false);

  const [isLoupeEnabled, setIsLoupeEnabled] = useState(false);
  const [showPoseOverlay, setShowPoseOverlay] = useState(false);
  const [degreeThreshold, setDegreeThreshold] = useState(15);
  const [isPeekingBefore, setIsPeekingBefore] = useState(false);

  const [cursorCoord, setCursorCoord] = useState<ImageCoordinate | null>(null);
  const [isPixelLocked, setIsPixelLocked] = useState(false);
  const [pixelSampleSize, setPixelSampleSize] = useState<SampleSizePreset>('XS');
  const [sampleRangeSize, setSampleRangeSize] = useState<SampleSizePreset>('M');

  const [thresholdPercent, setThresholdPercent] = useState(4);
  const [amplificationPercent, setAmplificationPercent] = useState(200);
  const [diffOpacityPercent, setDiffOpacityPercent] = useState(85);
  const [diffMode, setDiffMode] = useState<DiffDisplayMode>('heatmap');
  const [diffChannel, setDiffChannel] = useState<DiffChannelFilter>('all');
  const [soloDiff, setSoloDiff] = useState(false);

  const [fadeSpeedMs, setFadeSpeedMs] = useState(2400);
  const [fadeAlpha, setFadeAlpha] = useState(0.5);
  const [isFadePlaying, setIsFadePlaying] = useState(true);
  const [flickerIntervalMs, setFlickerIntervalMs] = useState(380);
  const [flickerShowRight, setFlickerShowRight] = useState(false);
  const [isFlickerPlaying, setIsFlickerPlaying] = useState(true);

  const [poseLeft, setPoseLeft] = useState<PoseDetectionResult | null>(null);
  const [poseRight, setPoseRight] = useState<PoseDetectionResult | null>(null);
  const [poseStatus, setPoseStatus] = useState<PoseEngineStatus>('idle');
  const [poseError, setPoseError] = useState<string | null>(null);
  const [activeBodyPart, setActiveBodyPart] = useState<BodyPartId | null>(null);
  const [activeSampleRegionId, setActiveSampleRegionId] = useState<string | null>(null);

  const isMobileViewport = viewportSize.width < 640;
  const isStackedSide = isMobileViewport && viewportSize.height > viewportSize.width;
  const primaryImage = leftImage ?? rightImage;
  const hasAnyImage = Boolean(leftImage || rightImage);
  const hasBothImages = Boolean(leftImage && rightImage);
  const hasResolutionMismatch = Boolean(
    leftImage &&
      rightImage &&
      (leftImage.width !== rightImage.width || leftImage.height !== rightImage.height),
  );

  const showToast = useCallback((label: string) => {
    setToastLabel(label);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastLabel(null);
      toastTimerRef.current = null;
    }, 1100);
  }, []);

  const referenceDimensions = useMemo(() => {
    if (isAutoAligned && leftImage && rightImage) {
      return {
        width: Math.max(leftImage.width, rightImage.width),
        height: Math.max(leftImage.height, rightImage.height),
      };
    }
    if (primaryImage) {
      return { width: primaryImage.width, height: primaryImage.height };
    }
    return null;
  }, [isAutoAligned, leftImage, primaryImage, rightImage]);

  const computeModeFitTransform = useCallback(
    (
      width: number,
      height: number,
      viewportWidth: number,
      viewportHeight: number,
      targetMode: ComparisonMode,
    ): ViewportTransform => {
      const stacked =
        targetMode === 'side-by-side' &&
        viewportWidth < 640 &&
        viewportHeight > viewportWidth;
      if (stacked) {
        const availH = Math.max(160, viewportHeight * 0.5);
        const base = computeFitTransform(width, height, { width: viewportWidth, height: availH }, 0);
        return {
          zoom: base.zoom,
          panX: base.panX,
          panY: (viewportHeight - height * base.zoom) / 2,
        };
      }

      const availW = targetMode === 'side-by-side' ? Math.max(160, viewportWidth * 0.5) : viewportWidth;
      const base = computeFitTransform(width, height, { width: availW, height: viewportHeight }, 0);
      if (targetMode === 'side-by-side') {
        return {
          zoom: base.zoom,
          panX: (viewportWidth - width * base.zoom) / 2,
          panY: base.panY,
        };
      }
      return base;
    },
    [],
  );

  const currentModeFitTransform = useMemo(() => {
    if (!referenceDimensions) return null;
    return computeModeFitTransform(
      referenceDimensions.width,
      referenceDimensions.height,
      viewportSize.width,
      viewportSize.height,
      mode,
    );
  }, [computeModeFitTransform, mode, referenceDimensions, viewportSize.height, viewportSize.width]);

  const minZoom = currentModeFitTransform?.zoom ?? 0.05;
  const prevFitZoomRef = useRef<number | null>(null);

  const leftBounds = useMemo(() => {
    if (isAutoAligned && referenceDimensions) return referenceDimensions;
    if (leftImage) return { width: leftImage.width, height: leftImage.height };
    return referenceDimensions;
  }, [isAutoAligned, leftImage, referenceDimensions]);

  const rightBounds = useMemo(() => {
    if (isAutoAligned && referenceDimensions) return referenceDimensions;
    if (rightImage) return { width: rightImage.width, height: rightImage.height };
    return referenceDimensions;
  }, [isAutoAligned, referenceDimensions, rightImage]);

  // Keep transforms strictly contained & refitted when viewport resizes (e.g. sidebar toggle)
  useEffect(() => {
    if (!currentModeFitTransform || !referenceDimensions) {
      prevFitZoomRef.current = null;
      return;
    }

    const prevFitZoom = prevFitZoomRef.current;
    prevFitZoomRef.current = currentModeFitTransform.zoom;

    setLeftTransform((prev) => {
      const wasAtFit = prevFitZoom !== null && Math.abs(prev.zoom - prevFitZoom) < 0.025;
      if (wasAtFit || prev.zoom < currentModeFitTransform.zoom) {
        return currentModeFitTransform;
      }
      const bounds = leftBounds ?? referenceDimensions;
      return clampTransformToModeBounds(
        prev,
        bounds.width,
        bounds.height,
        viewportSize,
        mode,
        isStackedSide,
        currentModeFitTransform.zoom,
      );
    });

    setRightTransform((prev) => {
      const wasAtFit = prevFitZoom !== null && Math.abs(prev.zoom - prevFitZoom) < 0.025;
      if (wasAtFit || prev.zoom < currentModeFitTransform.zoom) {
        return currentModeFitTransform;
      }
      const bounds = rightBounds ?? referenceDimensions;
      return clampTransformToModeBounds(
        prev,
        bounds.width,
        bounds.height,
        viewportSize,
        mode,
        isStackedSide,
        currentModeFitTransform.zoom,
      );
    });
  }, [
    currentModeFitTransform,
    isStackedSide,
    leftBounds,
    mode,
    referenceDimensions,
    rightBounds,
    viewportSize,
  ]);

  const switchMode = useCallback(
    (nextMode: ComparisonMode) => {
      setMode(nextMode);
      setIsPeekingBefore(false);
      showToast(MODE_LABELS[nextMode]);

      if (referenceDimensions) {
        const nextFit = computeModeFitTransform(
          referenceDimensions.width,
          referenceDimensions.height,
          viewportSize.width,
          viewportSize.height,
          nextMode,
        );
        const wasAtFit =
          currentModeFitTransform !== null &&
          Math.abs(leftTransform.zoom - currentModeFitTransform.zoom) < 0.02;
        if (wasAtFit || leftTransform.zoom < nextFit.zoom) {
          setLeftTransform(nextFit);
          setRightTransform(nextFit);
        } else {
          const nextStacked =
            nextMode === 'side-by-side' &&
            viewportSize.width < 640 &&
            viewportSize.height > viewportSize.width;
          setLeftTransform((prev) =>
            clampTransformToModeBounds(
              prev,
              referenceDimensions.width,
              referenceDimensions.height,
              viewportSize,
              nextMode,
              nextStacked,
              nextFit.zoom,
            ),
          );
          setRightTransform((prev) =>
            clampTransformToModeBounds(
              prev,
              referenceDimensions.width,
              referenceDimensions.height,
              viewportSize,
              nextMode,
              nextStacked,
              nextFit.zoom,
            ),
          );
        }
      }
    },
    [
      computeModeFitTransform,
      currentModeFitTransform,
      leftTransform.zoom,
      referenceDimensions,
      showToast,
      viewportSize.height,
      viewportSize.width,
    ],
  );

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // Fade mode smooth oscillation loop (respects manual pause/scrub)
  useEffect(() => {
    if (mode !== 'fade' || !isFadePlaying) return;
    let rafId = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const elapsed = now - start;
      const alpha = 0.5 - 0.5 * Math.cos((elapsed / fadeSpeedMs) * Math.PI * 2);
      setFadeAlpha(alpha);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [fadeSpeedMs, isFadePlaying, mode]);

  // Flicker mode alternating A/B timer (respects manual pause)
  useEffect(() => {
    if (mode !== 'flicker' || !isFlickerPlaying) return;
    const id = window.setInterval(() => {
      setFlickerShowRight((v) => !v);
    }, flickerIntervalMs);
    return () => window.clearInterval(id);
  }, [flickerIntervalMs, isFlickerPlaying, mode]);

  const cancelAnimation = useCallback(() => {
    if (animFrameRef.current !== null) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
  }, []);

  const animateTransformsTo = useCallback(
    (targetRaw: ViewportTransform, durationMs = 180) => {
      cancelAnimation();
      const target =
        referenceDimensions && viewportSize.width > 0 && viewportSize.height > 0
          ? clampTransformToModeBounds(
              targetRaw,
              referenceDimensions.width,
              referenceDimensions.height,
              viewportSize,
              mode,
              isStackedSide,
              minZoom,
            )
          : targetRaw;
      const startLeft = leftTransform;
      const startRight = rightTransform;
      const startTime = performance.now();

      const step = (now: number) => {
        const rawT = Math.min(1, (now - startTime) / durationMs);
        const eased = 1 - (1 - rawT) ** 3;

        const nextLeft: ViewportTransform = {
          zoom: startLeft.zoom + (target.zoom - startLeft.zoom) * eased,
          panX: startLeft.panX + (target.panX - startLeft.panX) * eased,
          panY: startLeft.panY + (target.panY - startLeft.panY) * eased,
        };

        setLeftTransform(nextLeft);
        if (syncZoom) {
          setRightTransform(nextLeft);
        } else {
          setRightTransform({
            zoom: startRight.zoom + (target.zoom - startRight.zoom) * eased,
            panX: startRight.panX + (target.panX - startRight.panX) * eased,
            panY: startRight.panY + (target.panY - startRight.panY) * eased,
          });
        }

        if (rawT < 1) {
          animFrameRef.current = requestAnimationFrame(step);
        } else {
          animFrameRef.current = null;
        }
      };

      animFrameRef.current = requestAnimationFrame(step);
    },
    [
      cancelAnimation,
      isStackedSide,
      leftTransform,
      minZoom,
      mode,
      referenceDimensions,
      rightTransform,
      syncZoom,
      viewportSize,
    ],
  );

  const fitToViewportImmediate = useCallback(
    (
      imgA: LoadedImageAsset | null,
      imgB: LoadedImageAsset | null,
      aligned = false,
      targetMode: ComparisonMode = mode,
    ) => {
      const target = imgA ?? imgB;
      const container = viewportContainerRef.current;
      if (!target || !container) return;
      const rect = container.getBoundingClientRect();
      const targetW = aligned && imgA && imgB ? Math.max(imgA.width, imgB.width) : target.width;
      const targetH = aligned && imgA && imgB ? Math.max(imgA.height, imgB.height) : target.height;
      const fit = computeModeFitTransform(targetW, targetH, rect.width, rect.height, targetMode);
      setLeftTransform(fit);
      setRightTransform(fit);
    },
    [computeModeFitTransform, mode],
  );

  const runPoseDetectionForAssets = useCallback(
    async (imgA: LoadedImageAsset | null, imgB: LoadedImageAsset | null) => {
      if (!imgA && !imgB) {
        setPoseLeft(null);
        setPoseRight(null);
        setPoseStatus('idle');
        return;
      }

      const runId = ++detectionRunIdRef.current;
      setPoseError(null);
      setPoseStatus(poseService.getStatus() === 'idle' ? 'initializing' : 'detecting');

      try {
        const [resLeft, resRight] = await Promise.all([
          imgA ? poseService.detectPose(imgA, 0.05) : Promise.resolve(null),
          imgB ? poseService.detectPose(imgB, 0.05) : Promise.resolve(null),
        ]);

        if (runId !== detectionRunIdRef.current) return;
        setPoseLeft(resLeft);
        setPoseRight(resRight);
        setPoseStatus('ready');
      } catch (error) {
        if (runId !== detectionRunIdRef.current) return;
        const message =
          error instanceof Error
            ? error.message
            : 'Unable to initialize MediaPipe Pose Landmarker.';
        logger.warn('Pose detection error', { message });
        setPoseStatus('error');
        setPoseError(message);
      }
    },
    [],
  );

  const viewportInteraction = useViewportInteraction({
    containerRef: viewportContainerRef,
    leftTransform,
    rightTransform,
    syncZoom,
    mode,
    isStackedSide,
    splitRatio,
    splitOrientation,
    minZoom,
    leftBounds,
    rightBounds,
    fitTransform: currentModeFitTransform,
    isPixelLocked,
    rightInsetPx: 0,
    onLeftTransformChange: (t) => {
      cancelAnimation();
      setLeftTransform(t);
    },
    onRightTransformChange: (t) => {
      cancelAnimation();
      setRightTransform(t);
    },
    onCursorImageCoordChange: setCursorCoord,
    onTogglePixelLock: (coord) => {
      if (coord) {
        setCursorCoord(coord);
        setIsPixelLocked((v) => !v);
      }
    },
  });

  const handleUploadFile = useCallback(
    async (file: File, slot: ImageSlotId) => {
      try {
        setPoseError(null);
        const asset = await loadImageAssetFromFile(file, slot);

        let nextLeft = leftImage;
        let nextRight = rightImage;

        if (slot === 'left') {
          disposeImageAsset(leftImage);
          nextLeft = asset;
          setLeftImage(asset);
        } else {
          disposeImageAsset(rightImage);
          nextRight = asset;
          setRightImage(asset);
        }

        setIsSidebarOpen(true);
        setIsAutoAligned(false);
        setRightOffset({ x: 0, y: 0 });
        setActiveBodyPart(null);
        setActiveSampleRegionId(null);
        fitToViewportImmediate(nextLeft, nextRight, false, mode);

        if (
          nextLeft &&
          nextRight &&
          (nextLeft.width !== nextRight.width || nextLeft.height !== nextRight.height)
        ) {
          setIsAlignModalOpen(true);
        }

        void runPoseDetectionForAssets(nextLeft, nextRight);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to load image.';
        logger.warn('Image upload failed', { slot, message });
        setPoseError(message);
        setIsSidebarOpen(true);
      }
    },
    [fitToViewportImmediate, leftImage, mode, rightImage, runPoseDetectionForAssets],
  );

  // Global clipboard image paste (Ctrl+V / Cmd+V)
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      const items = e.clipboardData?.items;
      if (!items) return;

      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (!file) continue;
          e.preventDefault();
          const slot: ImageSlotId = !leftImage ? 'left' : 'right';
          showToast(slot === 'left' ? 'Pasted to Before' : 'Pasted to After');
          void handleUploadFile(file, slot);
          break;
        }
      }
    };

    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [handleUploadFile, leftImage, showToast]);

  const handleLoadSamplePair = useCallback(async () => {
    if (isLoadingSample) return;
    setIsLoadingSample(true);
    try {
      const { left, right } = await createLocalSamplePair();
      disposeImageAsset(leftImage);
      disposeImageAsset(rightImage);
      setLeftImage(left);
      setRightImage(right);
      setIsAutoAligned(false);
      setRightOffset({ x: 0, y: 0 });
      setActiveBodyPart(null);
      setActiveSampleRegionId(null);
      setActiveTab('sample-range');
      setIsSidebarOpen(true);
      fitToViewportImmediate(left, right, false, mode);
      showToast('Sample pair loaded');
      void runPoseDetectionForAssets(left, right);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to generate sample pair.';
      logger.warn('Sample pair error', { message });
    } finally {
      setIsLoadingSample(false);
    }
  }, [fitToViewportImmediate, isLoadingSample, leftImage, mode, rightImage, runPoseDetectionForAssets, showToast]);

  const handleConfirmAlign = useCallback(() => {
    if (!leftImage || !rightImage) {
      setIsAlignModalOpen(false);
      return;
    }
    setIsAutoAligned(true);
    fitToViewportImmediate(leftImage, rightImage, true, mode);
    setIsAlignModalOpen(false);
  }, [fitToViewportImmediate, leftImage, mode, rightImage]);

  const handleSwapImages = useCallback(() => {
    setLeftImage(rightImage);
    setRightImage(leftImage);
    setPoseLeft(poseRight);
    setPoseRight(poseLeft);
    setRightOffset((prev) => ({ x: -prev.x, y: -prev.y }));
    showToast('Swapped Before & After');
  }, [leftImage, poseLeft, poseRight, rightImage, showToast]);

  const handleClearSlot = useCallback(
    (slot: ImageSlotId) => {
      detectionRunIdRef.current += 1;
      cancelAnimation();
      setIsAutoAligned(false);
      setRightOffset({ x: 0, y: 0 });
      setActiveBodyPart(null);
      setActiveSampleRegionId(null);

      if (slot === 'left') {
        disposeImageAsset(leftImage);
        setLeftImage(null);
        setPoseLeft(null);
        if (!rightImage) {
          setIsSidebarOpen(false);
          setIsLoupeEnabled(false);
          setPoseStatus('idle');
        }
      } else {
        disposeImageAsset(rightImage);
        setRightImage(null);
        setPoseRight(null);
        if (!leftImage) {
          setIsSidebarOpen(false);
          setIsLoupeEnabled(false);
          setPoseStatus('idle');
        }
      }
    },
    [cancelAnimation, leftImage, rightImage],
  );

  const handleClearImages = useCallback(() => {
    detectionRunIdRef.current += 1;
    cancelAnimation();
    setLeftImage((prev) => {
      disposeImageAsset(prev);
      return null;
    });
    setRightImage((prev) => {
      disposeImageAsset(prev);
      return null;
    });
    setPoseLeft(null);
    setPoseRight(null);
    setPoseStatus('idle');
    setPoseError(null);
    setActiveBodyPart(null);
    setActiveSampleRegionId(null);
    setLeftTransform({ zoom: 1, panX: 0, panY: 0 });
    setRightTransform({ zoom: 1, panX: 0, panY: 0 });
    setCursorCoord(null);
    setIsPixelLocked(false);
    setIsLoupeEnabled(false);
    setIsSidebarOpen(false);
    setIsAlignModalOpen(false);
    setIsAutoAligned(false);
    setRightOffset({ x: 0, y: 0 });
  }, [cancelAnimation]);

  const alignedPixelBuffers = useMemo(() => {
    if (!leftImage && !rightImage) return { left: null, right: null };
    const hasOffset = rightOffset.x !== 0 || rightOffset.y !== 0;
    if ((isAutoAligned || hasOffset) && leftImage && rightImage && referenceDimensions) {
      return {
        left: extractAlignedPixelBuffer(
          leftImage,
          referenceDimensions.width,
          referenceDimensions.height,
        ),
        right: extractAlignedPixelBuffer(
          rightImage,
          referenceDimensions.width,
          referenceDimensions.height,
          rightOffset,
        ),
      };
    }
    return {
      left: leftImage
        ? { width: leftImage.width, height: leftImage.height, data: leftImage.imageData.data }
        : null,
      right: rightImage
        ? { width: rightImage.width, height: rightImage.height, data: rightImage.imageData.data }
        : null,
    };
  }, [isAutoAligned, leftImage, referenceDimensions, rightImage, rightOffset]);

  const computedDiff = useMemo(() => {
    if (!alignedPixelBuffers.left || !alignedPixelBuffers.right) return null;
    const buffer = computePixelDiff(alignedPixelBuffers.left, alignedPixelBuffers.right, {
      thresholdPercent,
      amplificationPercent,
      opacityPercent: 100,
      mode: diffMode,
      channel: diffChannel,
      sampleRadiusPx: 1,
    });
    return {
      stats: buffer.stats,
      canvas: diffBufferToCanvas(buffer),
    };
  }, [
    alignedPixelBuffers.left,
    alignedPixelBuffers.right,
    amplificationPercent,
    diffChannel,
    diffMode,
    thresholdPercent,
  ]);

  const computedInvert = useMemo(() => {
    if (mode !== 'invert' || !alignedPixelBuffers.left || !alignedPixelBuffers.right) return null;
    const buffer = computeDirectionalInvertDiff(
      alignedPixelBuffers.left,
      alignedPixelBuffers.right,
      thresholdPercent,
      amplificationPercent,
      diffChannel,
    );
    return {
      stats: buffer.stats,
      canvas: diffBufferToCanvas(buffer),
    };
  }, [
    alignedPixelBuffers.left,
    alignedPixelBuffers.right,
    amplificationPercent,
    diffChannel,
    mode,
    thresholdPercent,
  ]);

  const bodyPartComparisons = useMemo(
    () =>
      compareBodyParts(
        poseLeft,
        poseRight,
        alignedPixelBuffers.left,
        alignedPixelBuffers.right,
        thresholdPercent,
      ),
    [alignedPixelBuffers.left, alignedPixelBuffers.right, poseLeft, poseRight, thresholdPercent],
  );

  const bodyPartLeftPreviewUrls = useMemo(() => {
    if (!leftImage) return {};
    const urls: Partial<Record<BodyPartId, string>> = {};
    for (const item of bodyPartComparisons) {
      const region = item.leftRegion;
      if (!region) continue;
      urls[item.id] = extractRegionPreviewDataUrl(leftImage, region.boundingBox);
    }
    return urls;
  }, [bodyPartComparisons, leftImage]);

  const bodyPartRightPreviewUrls = useMemo(() => {
    if (!rightImage) return {};
    const urls: Partial<Record<BodyPartId, string>> = {};
    for (const item of bodyPartComparisons) {
      const region = item.rightRegion;
      if (!region) continue;
      urls[item.id] = extractRegionPreviewDataUrl(rightImage, region.boundingBox);
    }
    return urls;
  }, [bodyPartComparisons, rightImage]);

  // Sample range clustered diff patches with Before/After crops & target zoom levels
  const sampleRegionItems: SampleRegionPreviewItem[] = useMemo(() => {
    if (!leftImage || !rightImage || !alignedPixelBuffers.left || !alignedPixelBuffers.right) {
      return [];
    }
    const effectiveThreshold = Math.max(thresholdPercent, sampleSizeToThresholdBoost(sampleRangeSize));
    const regions = extractDiffSampleRegions(
      alignedPixelBuffers.left,
      alignedPixelBuffers.right,
      effectiveThreshold,
      12,
    );
    const container = viewportContainerRef.current;
    const rect = container?.getBoundingClientRect() ?? { width: 1200, height: 800 };
    const refW = alignedPixelBuffers.left.width;
    const refH = alignedPixelBuffers.left.height;
    const paneW = mode === 'side-by-side' ? rect.width * 0.5 : rect.width;

    return regions.map((region) => {
      const target = frameNormalizedBounds(region.boundingBox, refW, refH, {
        width: paneW,
        height: rect.height,
      });
      return {
        region,
        zoomPercent: Math.round(target.zoom * 100),
        leftPreviewUrl: extractRegionPreviewDataUrl(leftImage, region.boundingBox, 160),
        rightPreviewUrl: extractRegionPreviewDataUrl(rightImage, region.boundingBox, 160),
      };
    });
  }, [
    alignedPixelBuffers.left,
    alignedPixelBuffers.right,
    leftImage,
    mode,
    rightImage,
    sampleRangeSize,
    thresholdPercent,
  ]);

  const frameRegionInCurrentMode = useCallback(
    (bounds: DiffSampleRegion['boundingBox']) => {
      const container = viewportContainerRef.current;
      if (!container || !referenceDimensions) return;
      const rect = container.getBoundingClientRect();
      const paneW = mode === 'side-by-side' && !isStackedSide ? rect.width * 0.5 : rect.width;
      const paneH = mode === 'side-by-side' && isStackedSide ? rect.height * 0.5 : rect.height;
      const framed = frameNormalizedBounds(
        bounds,
        referenceDimensions.width,
        referenceDimensions.height,
        { width: paneW, height: paneH },
      );
      const targetZoom = Math.max(minZoom, framed.zoom);
      if (targetZoom <= minZoom + 1e-4 && currentModeFitTransform) {
        animateTransformsTo(currentModeFitTransform);
        return;
      }

      const centerImgX = bounds.centerX * referenceDimensions.width;
      const centerImgY = bounds.centerY * referenceDimensions.height;
      animateTransformsTo({
        zoom: targetZoom,
        panX: rect.width / 2 - centerImgX * targetZoom,
        panY: rect.height / 2 - centerImgY * targetZoom,
      });
    },
    [animateTransformsTo, currentModeFitTransform, isStackedSide, minZoom, mode, referenceDimensions],
  );

  const handleSelectBodyPart = useCallback(
    (partId: BodyPartId | null) => {
      setActiveBodyPart(partId);
      setActiveSampleRegionId(null);
      const container = viewportContainerRef.current;
      if (!container || !referenceDimensions) return;
      const rect = container.getBoundingClientRect();

      if (!partId || partId === 'full_body') {
        animateTransformsTo(
          computeModeFitTransform(
            referenceDimensions.width,
            referenceDimensions.height,
            rect.width,
            rect.height,
            mode,
          ),
        );
        return;
      }

      const comparison = bodyPartComparisons.find((c) => c.id === partId);
      const targetRegion = comparison?.rightRegion ?? comparison?.leftRegion;
      if (!targetRegion) return;

      frameRegionInCurrentMode(targetRegion.boundingBox);
    },
    [
      animateTransformsTo,
      bodyPartComparisons,
      computeModeFitTransform,
      frameRegionInCurrentMode,
      mode,
      referenceDimensions,
    ],
  );

  const handleSelectSampleRegion = useCallback(
    (region: DiffSampleRegion | null) => {
      setActiveSampleRegionId(region?.id ?? null);
      setActiveBodyPart(null);
      const container = viewportContainerRef.current;
      if (!container || !referenceDimensions) return;
      const rect = container.getBoundingClientRect();

      if (!region) {
        animateTransformsTo(
          computeModeFitTransform(
            referenceDimensions.width,
            referenceDimensions.height,
            rect.width,
            rect.height,
            mode,
          ),
        );
        return;
      }

      frameRegionInCurrentMode(region.boundingBox);
    },
    [animateTransformsTo, computeModeFitTransform, frameRegionInCurrentMode, mode, referenceDimensions],
  );

  const handleDoubleClickViewport = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const container = viewportContainerRef.current;
      if (!container || !referenceDimensions) return;
      const rect = container.getBoundingClientRect();
      const fit = computeModeFitTransform(
        referenceDimensions.width,
        referenceDimensions.height,
        rect.width,
        rect.height,
        mode,
      );
      const isNearFit = Math.abs(leftTransform.zoom - fit.zoom) < 0.08;
      if (isNearFit) {
        let anchorX = e.clientX - rect.left;
        let anchorY = e.clientY - rect.top;
        if (mode === 'side-by-side') {
          if (isStackedSide) {
            const isBottomPane = anchorY >= rect.height * 0.5;
            anchorY -= isBottomPane ? rect.height * 0.25 : -rect.height * 0.25;
          } else {
            const isRightPane = anchorX >= rect.width * 0.5;
            anchorX -= isRightPane ? rect.width * 0.25 : -rect.width * 0.25;
          }
        }
        animateTransformsTo(zoomAtPoint(leftTransform, Math.max(2, fit.zoom * 2.5), anchorX, anchorY));
      } else {
        animateTransformsTo(fit);
      }
    },
    [animateTransformsTo, computeModeFitTransform, isStackedSide, leftTransform, mode, referenceDimensions],
  );

  const pixelSample = useMemo(() => {
    if (!cursorCoord || (!alignedPixelBuffers.left && !alignedPixelBuffers.right)) return null;
    return samplePixelPair(
      alignedPixelBuffers.left,
      alignedPixelBuffers.right,
      cursorCoord.x,
      cursorCoord.y,
      sizePresetToRadiusPx(pixelSampleSize),
    );
  }, [alignedPixelBuffers.left, alignedPixelBuffers.right, cursorCoord, pixelSampleSize]);

  const handleExportDiffPng = useCallback(() => {
    if (!computedDiff) return;
    computedDiff.canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `seamly-diff-${Date.now()}.png`;
      link.click();
      URL.revokeObjectURL(url);
      showToast('Exported Diff PNG');
    }, 'image/png');
  }, [computedDiff, showToast]);

  const handleExportCompositePng = useCallback(() => {
    const container = viewportContainerRef.current;
    if (!container || !hasAnyImage) return;
    const palette = resolveCanvasPalette(container);
    const outCanvas = renderCompositeExportCanvas({
      viewportWidth: viewportSize.width,
      viewportHeight: viewportSize.height,
      leftImage,
      rightImage,
      isAutoAligned,
      crispPixelGrid: false,
      isStackedSide,
      splitOrientation,
      rightOffset,
      transform: leftTransform,
      rightTransform: syncZoom ? leftTransform : rightTransform,
      mode,
      splitRatio,
      fadeAlpha: isPeekingBefore ? 0 : fadeAlpha,
      flickerShowRight: isPeekingBefore ? false : flickerShowRight,
      diffCanvas: computedDiff?.canvas ?? null,
      invertCanvas: computedInvert?.canvas ?? null,
      soloDiff,
      diffOpacity: diffOpacityPercent / 100,
      showPoseOverlay,
      poseLeft,
      poseRight,
      activeBodyPart,
      palette,
      dividerColor: dividerTheme === 'white' ? palette.dividerWhite : palette.dividerBlack,
    });
    outCanvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `seamly-${mode}-${Date.now()}.png`;
      link.click();
      URL.revokeObjectURL(url);
      showToast('Exported View PNG');
    }, 'image/png');
  }, [
    activeBodyPart,
    computedDiff?.canvas,
    computedInvert?.canvas,
    diffOpacityPercent,
    dividerTheme,
    fadeAlpha,
    flickerShowRight,
    hasAnyImage,
    isAutoAligned,
    isPeekingBefore,
    isStackedSide,
    leftImage,
    leftTransform,
    mode,
    poseLeft,
    poseRight,
    rightImage,
    rightOffset,
    rightTransform,
    showPoseOverlay,
    showToast,
    soloDiff,
    splitOrientation,
    splitRatio,
    syncZoom,
    viewportSize.height,
    viewportSize.width,
  ]);

  const detectedPartIds = useMemo(
    () =>
      bodyPartComparisons
        .filter((item) => Boolean(bodyPartRightPreviewUrls[item.id] || bodyPartLeftPreviewUrls[item.id]))
        .map((item) => item.id),
    [bodyPartComparisons, bodyPartLeftPreviewUrls, bodyPartRightPreviewUrls],
  );

  const handleZoomFit = useCallback(() => {
    if (!referenceDimensions) return;
    const container = viewportContainerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    animateTransformsTo(
      computeModeFitTransform(
        referenceDimensions.width,
        referenceDimensions.height,
        rect.width,
        rect.height,
        mode,
      ),
    );
  }, [animateTransformsTo, computeModeFitTransform, mode, referenceDimensions]);

  const shortcutHandlers = useMemo(
    () => ({
      onToggleDividerTheme: () => setDividerTheme((t) => (t === 'white' ? 'black' : 'white')),
      onToggleSplitOrientation: () =>
        setSplitOrientation((o) => {
          const next = o === 'vertical' ? 'horizontal' : 'vertical';
          showToast(next === 'vertical' ? 'Vertical Split' : 'Horizontal Split');
          return next;
        }),
      onSetMode: (nextMode: ComparisonMode) => switchMode(nextMode),
      onCycleMode: () => {
        const nextMode = MODE_CYCLE[(MODE_CYCLE.indexOf(mode) + 1) % MODE_CYCLE.length];
        switchMode(nextMode);
      },
      onToggleSidebar: () => setIsSidebarOpen((v) => !v),
      onToggleSyncZoom: () =>
        setSyncZoom((prev) => {
          const next = !prev;
          if (next) setRightTransform(leftTransform);
          showToast(next ? 'Zoom Synced' : 'Zoom Independent');
          return next;
        }),
      onTogglePixelLock: () => setIsPixelLocked((v) => !v),
      onTogglePoseOverlay: () =>
        setShowPoseOverlay((v) => {
          const next = !v;
          showToast(next ? 'Pose Overlay On' : 'Pose Overlay Off');
          return next;
        }),
      onToggleLoupe: () =>
        setIsLoupeEnabled((v) => {
          const next = !v;
          showToast(next ? 'Loupe On' : 'Loupe Off');
          return next;
        }),
      onTogglePlaybackOrPeek: () => {
        if (mode === 'fade') {
          setIsFadePlaying((v) => !v);
        } else if (mode === 'flicker') {
          setIsFlickerPlaying((v) => !v);
        } else {
          setIsPeekingBefore((v) => !v);
        }
      },
      onEscape: () => {
        if (isPeekingBefore) setIsPeekingBefore(false);
        else if (isLoupeEnabled) setIsLoupeEnabled(false);
        else if (isPixelLocked) setIsPixelLocked(false);
      },
      onCenterSplit: () => setSplitRatio(DEFAULT_SPLIT_RATIO),
      onNudgeSplit: (delta: number) => setSplitRatio((r) => clampSplitRatio(r + delta)),
      onZoomIn: () => viewportInteraction.zoomByFactor(1.25),
      onZoomOut: () => viewportInteraction.zoomByFactor(0.8),
      onZoomActual: () => {
        if (referenceDimensions) {
          viewportInteraction.zoomToActual(referenceDimensions.width, referenceDimensions.height);
        }
      },
      onZoomFit: handleZoomFit,
      onCycleBodyPart: (direction: -1 | 1) => {
        if (detectedPartIds.length === 0) return;
        const currIdx = activeBodyPart ? detectedPartIds.indexOf(activeBodyPart) : -1;
        const nextIdx =
          currIdx === -1
            ? 0
            : (currIdx + direction + detectedPartIds.length) % detectedPartIds.length;
        handleSelectBodyPart(detectedPartIds[nextIdx]);
      },
      onToggleShortcutsDialog: () => setIsShortcutsOpen((v) => !v),
    }),
    [
      activeBodyPart,
      detectedPartIds,
      handleSelectBodyPart,
      handleZoomFit,
      isLoupeEnabled,
      isPeekingBefore,
      isPixelLocked,
      leftTransform,
      mode,
      referenceDimensions,
      showToast,
      switchMode,
      viewportInteraction,
    ],
  );

  useKeyboardShortcuts(shortcutHandlers);

  // Effective scene values honoring temporary "Peek Before"
  const effectiveMode: ComparisonMode = isPeekingBefore && mode !== 'side-by-side' ? 'fade' : mode;
  const effectiveFadeAlpha = isPeekingBefore ? 0 : fadeAlpha;

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = viewportContainerRef.current;
    if (!canvas || !container) return;

    const render = () => {
      const rect = container.getBoundingClientRect();
      setViewportSize((prev) =>
        Math.abs(prev.width - rect.width) < 1 && Math.abs(prev.height - rect.height) < 1
          ? prev
          : { width: rect.width, height: rect.height },
      );
      const dpr = window.devicePixelRatio || 1;
      const targetW = Math.max(1, Math.round(rect.width * dpr));
      const targetH = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      renderComparisonScene({
        ctx,
        viewportWidth: rect.width,
        viewportHeight: rect.height,
        dpr,
        leftImage,
        rightImage,
        isAutoAligned,
        crispPixelGrid: true,
        isStackedSide,
        splitOrientation,
        rightOffset,
        lockedPixelCoord: isPixelLocked ? cursorCoord : null,
        transform: leftTransform,
        rightTransform: syncZoom ? leftTransform : rightTransform,
        mode: effectiveMode,
        splitRatio,
        fadeAlpha: effectiveFadeAlpha,
        flickerShowRight,
        diffCanvas: computedDiff?.canvas ?? null,
        invertCanvas: computedInvert?.canvas ?? null,
        soloDiff,
        diffOpacity: diffOpacityPercent / 100,
        showPoseOverlay,
        poseLeft,
        poseRight,
        activeBodyPart,
        palette: resolveCanvasPalette(container),
      });
    };

    render();
    const observer = new ResizeObserver(render);
    observer.observe(container);
    return () => observer.disconnect();
  }, [
    activeBodyPart,
    computedDiff,
    computedInvert,
    cursorCoord,
    diffOpacityPercent,
    effectiveFadeAlpha,
    effectiveMode,
    flickerShowRight,
    isAutoAligned,
    isPixelLocked,
    isStackedSide,
    leftImage,
    leftTransform,
    poseLeft,
    poseRight,
    rightImage,
    rightOffset,
    rightTransform,
    showPoseOverlay,
    soloDiff,
    splitOrientation,
    splitRatio,
    syncZoom,
  ]);

  const hasPoseData = Boolean(poseLeft || poseRight);

  return (
    <main className="relative flex h-dvh w-full overflow-hidden bg-canvas text-text-primary">
      <div className="relative min-w-0 flex-1">
        <SplitViewport
          canvasRef={canvasRef}
          containerRef={viewportContainerRef}
          leftImage={leftImage}
          rightImage={rightImage}
          splitRatio={splitRatio}
          splitOrientation={splitOrientation}
          dividerTheme={dividerTheme}
          isSplitMode={mode === 'split' && !isPeekingBefore}
          isSideBySideMode={mode === 'side-by-side'}
          isStackedSide={isStackedSide}
          isPanning={viewportInteraction.isPanning}
          isLoadingSample={isLoadingSample}
          onSplitRatioChange={setSplitRatio}
          onUploadFile={handleUploadFile}
          onClearSlot={handleClearSlot}
          onSwapImages={handleSwapImages}
          onLoadSamplePair={handleLoadSamplePair}
          onPointerDownViewport={viewportInteraction.handlePointerDown}
          onPointerMoveViewport={viewportInteraction.handlePointerMove}
          onPointerUpViewport={viewportInteraction.handlePointerUp}
          onPointerLeaveViewport={viewportInteraction.handlePointerLeave}
          onDoubleClickViewport={handleDoubleClickViewport}
        >
          <MagnifierLoupe
            enabled={isLoupeEnabled && hasAnyImage}
            containerRef={viewportContainerRef}
            leftImage={leftImage}
            rightImage={rightImage}
            leftBuffer={alignedPixelBuffers.left}
            rightBuffer={alignedPixelBuffers.right}
            isAutoAligned={isAutoAligned}
            isStackedSide={isStackedSide}
            syncZoom={syncZoom}
            splitRatio={splitRatio}
            splitOrientation={splitOrientation}
            mode={mode}
            leftTransform={leftTransform}
            rightTransform={syncZoom ? leftTransform : rightTransform}
            rightOffset={rightOffset}
          />

          {/* 1-second mode / action indicator chip */}
          {(toastLabel || isPeekingBefore) && (
            <div
              role="status"
              aria-live="polite"
              className="pointer-events-none absolute top-12 left-1/2 z-40 -translate-x-1/2 rounded-full bg-panel/95 px-3.5 py-1.5 text-xs font-medium text-text-primary shadow-md sm:top-14"
            >
              {isPeekingBefore ? 'Peeking Before (A)' : toastLabel}
            </div>
          )}

          {hasAnyImage && (
            <ViewportToolbar
              mode={mode}
              syncZoom={syncZoom}
              zoom={leftTransform.zoom}
              rightZoom={rightTransform.zoom}
              splitOrientation={splitOrientation}
              isLoupeEnabled={isLoupeEnabled}
              showPoseOverlay={showPoseOverlay}
              hasPoseData={hasPoseData}
              isSidebarOpen={isSidebarOpen}
              isFadePlaying={isFadePlaying}
              fadeAlpha={fadeAlpha}
              isFlickerPlaying={isFlickerPlaying}
              flickerShowRight={flickerShowRight}
              isPeekingBefore={isPeekingBefore}
              hasBothImages={hasBothImages}
              diffStats={computedDiff?.stats ?? null}
              onModeChange={switchMode}
              onToggleSyncZoom={shortcutHandlers.onToggleSyncZoom}
              onZoomActual={shortcutHandlers.onZoomActual}
              onZoomFit={handleZoomFit}
              onToggleSplitOrientation={shortcutHandlers.onToggleSplitOrientation}
              onCenterSplit={shortcutHandlers.onCenterSplit}
              onToggleLoupe={shortcutHandlers.onToggleLoupe}
              onTogglePoseOverlay={shortcutHandlers.onTogglePoseOverlay}
              onToggleSidebar={() => setIsSidebarOpen((v) => !v)}
              onToggleFadePlay={() => setIsFadePlaying((v) => !v)}
              onFadeAlphaChange={(alpha) => {
                setIsFadePlaying(false);
                setFadeAlpha(alpha);
              }}
              onToggleFlickerPlay={() => setIsFlickerPlaying((v) => !v)}
              onStepFlicker={() => {
                setIsFlickerPlaying(false);
                setFlickerShowRight((v) => !v);
              }}
              onPeekBeforeChange={setIsPeekingBefore}
              onOpenShortcuts={() => setIsShortcutsOpen(true)}
            />
          )}
        </SplitViewport>
      </div>

      <RightSidebar
        activeTab={activeTab}
        isOpen={isSidebarOpen}
        canGestureOpen={hasAnyImage}
        onTabChange={setActiveTab}
        onOpenChange={setIsSidebarOpen}
      >
        {activeTab === 'body-parts' && (
          <BodyPartsPanel
            comparisons={bodyPartComparisons}
            leftPreviewUrls={bodyPartLeftPreviewUrls}
            rightPreviewUrls={bodyPartRightPreviewUrls}
            activeBodyPart={activeBodyPart}
            poseStatus={poseStatus}
            poseError={poseError}
            hasAnyImage={hasAnyImage}
            showPoseOverlay={showPoseOverlay}
            degreeThreshold={degreeThreshold}
            onTogglePoseOverlay={shortcutHandlers.onTogglePoseOverlay}
            onDegreeThresholdChange={setDegreeThreshold}
            onSelectBodyPart={handleSelectBodyPart}
          />
        )}
        {activeTab === 'sample-range' && (
          <SampleRangePanel
            items={sampleRegionItems}
            activeRegionId={activeSampleRegionId}
            hasBothImages={hasBothImages}
            sampleSize={sampleRangeSize}
            onSampleSizeChange={setSampleRangeSize}
            onSelectRegion={handleSelectSampleRegion}
          />
        )}
        {activeTab === 'pro-mode' && (
          <ProModePanel
            mode={mode}
            syncZoom={syncZoom}
            diffMode={diffMode}
            diffChannel={diffChannel}
            soloDiff={soloDiff}
            thresholdPercent={thresholdPercent}
            amplificationPercent={amplificationPercent}
            diffOpacityPercent={diffOpacityPercent}
            fadeSpeedMs={fadeSpeedMs}
            flickerIntervalMs={flickerIntervalMs}
            dividerTheme={dividerTheme}
            splitOrientation={splitOrientation}
            zoom={leftTransform.zoom}
            pixelSample={pixelSample}
            pixelSampleSize={pixelSampleSize}
            isPixelLocked={isPixelLocked}
            hasAnyImage={hasAnyImage}
            hasBothImages={hasBothImages}
            hasResolutionMismatch={hasResolutionMismatch}
            isAutoAligned={isAutoAligned}
            rightOffset={rightOffset}
            diffStats={computedDiff?.stats ?? null}
            canExportDiff={Boolean(computedDiff)}
            onModeChange={switchMode}
            onToggleSyncZoom={shortcutHandlers.onToggleSyncZoom}
            onDiffModeChange={setDiffMode}
            onDiffChannelChange={setDiffChannel}
            onToggleSoloDiff={() => setSoloDiff((v) => !v)}
            onThresholdChange={setThresholdPercent}
            onAmplificationChange={setAmplificationPercent}
            onDiffOpacityChange={setDiffOpacityPercent}
            onFadeSpeedChange={setFadeSpeedMs}
            onFlickerIntervalChange={setFlickerIntervalMs}
            onDividerThemeChange={setDividerTheme}
            onSplitOrientationChange={setSplitOrientation}
            onPixelSampleSizeChange={setPixelSampleSize}
            onRightOffsetChange={setRightOffset}
            onToggleAutoAlign={() => setIsAutoAligned((v) => !v)}
            onZoomFit={handleZoomFit}
            onZoomActual={shortcutHandlers.onZoomActual}
            onOpenAlignModal={() => setIsAlignModalOpen(true)}
            onSwapImages={handleSwapImages}
            onClearImages={handleClearImages}
            onTogglePixelLock={() => setIsPixelLocked((v) => !v)}
            onExportDiffPng={handleExportDiffPng}
            onExportCompositePng={handleExportCompositePng}
            onOpenShortcuts={() => setIsShortcutsOpen(true)}
          />
        )}
      </RightSidebar>

      <AlignImagesDialog
        open={isAlignModalOpen}
        leftDimensions={
          leftImage ? { width: leftImage.originalWidth, height: leftImage.originalHeight } : null
        }
        rightDimensions={
          rightImage ? { width: rightImage.originalWidth, height: rightImage.originalHeight } : null
        }
        isAligning={false}
        onOpenChange={setIsAlignModalOpen}
        onConfirmAlign={handleConfirmAlign}
        onKeepOriginal={() => setIsAlignModalOpen(false)}
      />

      <ShortcutsDialog open={isShortcutsOpen} onOpenChange={setIsShortcutsOpen} />
    </main>
  );
}
