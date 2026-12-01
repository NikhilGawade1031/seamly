import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlignImagesDialog } from '@/components/dialogs/AlignImagesDialog';
import { ShortcutsDialog } from '@/components/dialogs/ShortcutsDialog';
import { BodyPartsPanel } from '@/components/sidebar/BodyPartsPanel';
import { ProModePanel } from '@/components/sidebar/ProModePanel';
import { RightSidebar } from '@/components/sidebar/RightSidebar';
import { SampleRangePanel } from '@/components/sidebar/SampleRangePanel';
import { SplitViewport } from '@/components/viewport/SplitViewport';
import { renderComparisonScene, resolveCanvasPalette } from '@/core/canvas/diffCanvasRenderer';
import {
  disposeImageAsset,
  extractAlignedPixelBuffer,
  extractRegionPreviewDataUrl,
  loadImageAssetFromFile,
} from '@/core/canvas/imageLoader';
import {
  computePixelDiff,
  diffBufferToCanvas,
  samplePixelPair,
  sizePresetToRadiusPx,
} from '@/core/diff/pixelDiffEngine';
import {
  classifyPoseLandmarks,
  compareBodyParts,
} from '@/core/pose/bodyPartClassifier';
import { poseService, type PoseEngineStatus } from '@/core/pose/poseService';
import type {
  BodyPartId,
  ComparisonMode,
  DiffDisplayMode,
  DividerTheme,
  ImageCoordinate,
  ImageSlotId,
  LoadedImageAsset,
  PoseDetectionResult,
  SampleRangeSettings,
  SampleSizePreset,
  SidebarTabId,
  ViewportTransform,
} from '@/core/types';
import {
  clampSplitRatio,
  computeFitTransform,
  DEFAULT_SPLIT_RATIO,
  frameNormalizedBounds,
  zoomAtPoint,
} from '@/core/viewport/viewportMath';
import { useKeyboardShortcuts } from '@/hooks/useKeyboardShortcuts';
import { useViewportInteraction } from '@/hooks/useViewportInteraction';
import { createLogger } from '@/lib/logger';

const logger = createLogger('App');
const MODE_CYCLE: readonly ComparisonMode[] = ['split', 'diff', 'overlay', 'side-by-side'];

function sizePresetToNormalizedPadding(size: SampleSizePreset): number {
  switch (size) {
    case 'XS':
      return 0.015;
    case 'S':
      return 0.025;
    case 'M':
      return 0.04;
    case 'L':
      return 0.06;
    case 'XL':
      return 0.09;
  }
}

export function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewportContainerRef = useRef<HTMLDivElement | null>(null);
  const detectionRunIdRef = useRef(0);
  const animFrameRef = useRef<number | null>(null);

  const [leftImage, setLeftImage] = useState<LoadedImageAsset | null>(null);
  const [rightImage, setRightImage] = useState<LoadedImageAsset | null>(null);

  const [mode, setMode] = useState<ComparisonMode>('split');
  const [syncZoom, setSyncZoom] = useState(true);
  const [dividerTheme, setDividerTheme] = useState<DividerTheme>('white');
  const [splitRatio, setSplitRatio] = useState<number>(DEFAULT_SPLIT_RATIO);

  const [leftTransform, setLeftTransform] = useState<ViewportTransform>({ zoom: 1, panX: 0, panY: 0 });
  const [rightTransform, setRightTransform] = useState<ViewportTransform>({ zoom: 1, panX: 0, panY: 0 });

  const [activeTab, setActiveTab] = useState<SidebarTabId>('body-parts');
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
  const [isAlignModalOpen, setIsAlignModalOpen] = useState(false);
  const [isAutoAligned, setIsAutoAligned] = useState(false);

  const [cursorCoord, setCursorCoord] = useState<ImageCoordinate | null>(null);
  const [isPixelLocked, setIsPixelLocked] = useState(false);

  const [sampleRange, setSampleRange] = useState<SampleRangeSettings>({
    degree: 15,
    percent: 4,
    pixel: 16,
    size: 'L',
  });
  const [diffMode, setDiffMode] = useState<DiffDisplayMode>('heatmap');
  const [amplificationPercent, setAmplificationPercent] = useState(200);
  const [diffOpacityPercent, setDiffOpacityPercent] = useState(85);
  const [overlayOpacityPercent, setOverlayOpacityPercent] = useState(50);

  const [poseLeft, setPoseLeft] = useState<PoseDetectionResult | null>(null);
  const [poseRight, setPoseRight] = useState<PoseDetectionResult | null>(null);
  const [poseStatus, setPoseStatus] = useState<PoseEngineStatus>('idle');
  const [poseError, setPoseError] = useState<string | null>(null);
  const [activeBodyPart, setActiveBodyPart] = useState<BodyPartId | null>(null);

  const primaryImage = leftImage ?? rightImage;
  const hasResolutionMismatch = Boolean(
    leftImage &&
      rightImage &&
      (leftImage.width !== rightImage.width || leftImage.height !== rightImage.height),
  );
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

  const cancelAnimation = useCallback(() => {
    if (animFrameRef.current !== null) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
  }, []);

  const animateTransformsTo = useCallback(
    (target: ViewportTransform, durationMs = 180) => {
      cancelAnimation();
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
    [cancelAnimation, leftTransform, rightTransform, syncZoom],
  );

  const fitToViewportImmediate = useCallback(
    (imgA: LoadedImageAsset | null, imgB: LoadedImageAsset | null, aligned = false) => {
      const target = imgA ?? imgB;
      const container = viewportContainerRef.current;
      if (!target || !container) return;
      const rect = container.getBoundingClientRect();
      const targetW =
        aligned && imgA && imgB ? Math.max(imgA.width, imgB.width) : target.width;
      const targetH =
        aligned && imgA && imgB ? Math.max(imgA.height, imgB.height) : target.height;
      const fit = computeFitTransform(
        targetW,
        targetH,
        { width: rect.width, height: rect.height },
        36,
      );
      setLeftTransform(fit);
      setRightTransform(fit);
    },
    [],
  );

  const runPoseDetectionForAssets = useCallback(
    async (imgA: LoadedImageAsset | null, imgB: LoadedImageAsset | null, paddingNorm: number) => {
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
          imgA ? poseService.detectPose(imgA, paddingNorm) : Promise.resolve(null),
          imgB ? poseService.detectPose(imgB, paddingNorm) : Promise.resolve(null),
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
    splitRatio,
    isPixelLocked,
    rightInsetPx: isSidebarOpen ? 384 : 0,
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
        const paddingNorm = sizePresetToNormalizedPadding(sampleRange.size);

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

        // Open sidebar automatically once images are uploaded
        setIsSidebarOpen(true);
        setIsAutoAligned(false);
        fitToViewportImmediate(nextLeft, nextRight, false);

        // Prompt for automatic alignment if Before & After resolutions differ
        if (
          nextLeft &&
          nextRight &&
          (nextLeft.width !== nextRight.width || nextLeft.height !== nextRight.height)
        ) {
          setIsAlignModalOpen(true);
        }

        void runPoseDetectionForAssets(nextLeft, nextRight, paddingNorm);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to load image.';
        logger.warn('Image upload failed', { slot, message });
        setPoseError(message);
        setIsSidebarOpen(true);
      }
    },
    [fitToViewportImmediate, leftImage, rightImage, runPoseDetectionForAssets, sampleRange.size],
  );

  const handleConfirmAlign = useCallback(() => {
    if (!leftImage || !rightImage) {
      setIsAlignModalOpen(false);
      return;
    }

    setIsAutoAligned(true);
    fitToViewportImmediate(leftImage, rightImage, true);
    setIsAlignModalOpen(false);
  }, [fitToViewportImmediate, leftImage, rightImage]);

  const handleSwapImages = useCallback(() => {
    setLeftImage(rightImage);
    setRightImage(leftImage);
    setPoseLeft(poseRight);
    setPoseRight(poseLeft);
  }, [leftImage, poseLeft, poseRight, rightImage]);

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
    setLeftTransform({ zoom: 1, panX: 0, panY: 0 });
    setRightTransform({ zoom: 1, panX: 0, panY: 0 });
    setCursorCoord(null);
    setIsPixelLocked(false);
    setIsSidebarOpen(false);
    setIsAlignModalOpen(false);
    setIsAutoAligned(false);
  }, [cancelAnimation]);

  const handleSizePresetChange = useCallback(
    (size: SampleSizePreset) => {
      setSampleRange((prev) => ({
        ...prev,
        size,
        pixel: sizePresetToRadiusPx(size),
      }));
      const paddingNorm = sizePresetToNormalizedPadding(size);
      setPoseLeft((prev) =>
        prev ? classifyPoseLandmarks('left', prev.landmarks, prev.inferenceMs, paddingNorm) : null,
      );
      setPoseRight((prev) =>
        prev ? classifyPoseLandmarks('right', prev.landmarks, prev.inferenceMs, paddingNorm) : null,
      );
    },
    [],
  );

  const alignedPixelBuffers = useMemo(() => {
    if (!leftImage && !rightImage) return { left: null, right: null };
    if (isAutoAligned && leftImage && rightImage && referenceDimensions) {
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
  }, [isAutoAligned, leftImage, referenceDimensions, rightImage]);

  const computedDiff = useMemo(() => {
    if (!alignedPixelBuffers.left || !alignedPixelBuffers.right) return null;
    const buffer = computePixelDiff(alignedPixelBuffers.left, alignedPixelBuffers.right, {
      thresholdPercent: sampleRange.percent,
      amplificationPercent,
      opacityPercent: 100,
      mode: diffMode,
      sampleRadiusPx: sampleRange.pixel,
    });
    return {
      stats: buffer.stats,
      canvas: diffBufferToCanvas(buffer),
    };
  }, [
    alignedPixelBuffers.left,
    alignedPixelBuffers.right,
    amplificationPercent,
    diffMode,
    sampleRange.percent,
    sampleRange.pixel,
  ]);

  const bodyPartComparisons = useMemo(
    () =>
      compareBodyParts(
        poseLeft,
        poseRight,
        alignedPixelBuffers.left,
        alignedPixelBuffers.right,
        sampleRange.percent,
      ),
    [alignedPixelBuffers.left, alignedPixelBuffers.right, poseLeft, poseRight, sampleRange.percent],
  );

  // Cropped body-part preview thumbnails generated strictly from Image B (After)
  const bodyPartPreviewUrls = useMemo(() => {
    if (!rightImage) return {};
    const urls: Partial<Record<BodyPartId, string>> = {};
    for (const item of bodyPartComparisons) {
      const region = item.rightRegion ?? (leftImage ? item.leftRegion : null);
      if (!region) continue;
      urls[item.id] = extractRegionPreviewDataUrl(rightImage, region.boundingBox);
    }
    return urls;
  }, [bodyPartComparisons, leftImage, rightImage]);

  const handleSelectBodyPart = useCallback(
    (partId: BodyPartId | null) => {
      setActiveBodyPart(partId);
      const container = viewportContainerRef.current;
      if (!container || !referenceDimensions) return;
      const rect = container.getBoundingClientRect();

      if (!partId) {
        animateTransformsTo(
          computeFitTransform(
            referenceDimensions.width,
            referenceDimensions.height,
            { width: rect.width, height: rect.height },
            36,
          ),
        );
        return;
      }

      const comparison = bodyPartComparisons.find((c) => c.id === partId);
      const targetRegion = comparison?.rightRegion ?? comparison?.leftRegion;
      if (!targetRegion) return;

      animateTransformsTo(
        frameNormalizedBounds(
          targetRegion.boundingBox,
          referenceDimensions.width,
          referenceDimensions.height,
          { width: rect.width, height: rect.height },
        ),
      );
    },
    [animateTransformsTo, bodyPartComparisons, referenceDimensions],
  );

  const handleSelectZoomLevel = useCallback(
    (level: number | 'fit') => {
      const container = viewportContainerRef.current;
      if (!container || !referenceDimensions) return;
      const rect = container.getBoundingClientRect();
      if (level === 'fit') {
        animateTransformsTo(
          computeFitTransform(
            referenceDimensions.width,
            referenceDimensions.height,
            { width: rect.width, height: rect.height },
            36,
          ),
        );
        return;
      }
      const next = zoomAtPoint(leftTransform, level, rect.width / 2, rect.height / 2);
      animateTransformsTo(next);
    },
    [animateTransformsTo, leftTransform, referenceDimensions],
  );

  const handleDoubleClickViewport = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const container = viewportContainerRef.current;
      if (!container || !referenceDimensions) return;
      const rect = container.getBoundingClientRect();
      const fit = computeFitTransform(
        referenceDimensions.width,
        referenceDimensions.height,
        { width: rect.width, height: rect.height },
        36,
      );
      const isNearFit = Math.abs(leftTransform.zoom - fit.zoom) < 0.08;
      if (isNearFit) {
        const anchorX = e.clientX - rect.left;
        const anchorY = e.clientY - rect.top;
        animateTransformsTo(zoomAtPoint(leftTransform, Math.max(2, fit.zoom * 2.5), anchorX, anchorY));
      } else {
        animateTransformsTo(fit);
      }
    },
    [animateTransformsTo, leftTransform, referenceDimensions],
  );

  const pixelSample = useMemo(() => {
    if (!cursorCoord || (!alignedPixelBuffers.left && !alignedPixelBuffers.right)) return null;
    return samplePixelPair(
      alignedPixelBuffers.left,
      alignedPixelBuffers.right,
      cursorCoord.x,
      cursorCoord.y,
      sampleRange.pixel,
    );
  }, [alignedPixelBuffers.left, alignedPixelBuffers.right, cursorCoord, sampleRange.pixel]);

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
    }, 'image/png');
  }, [computedDiff]);

  const detectedPartIds = useMemo(
    () =>
      bodyPartComparisons
        .filter((item) => Boolean(bodyPartPreviewUrls[item.id]))
        .map((item) => item.id),
    [bodyPartComparisons, bodyPartPreviewUrls],
  );

  const shortcutHandlers = useMemo(
    () => ({
      onToggleDividerTheme: () => setDividerTheme((t) => (t === 'white' ? 'black' : 'white')),
      onSetMode: (nextMode: ComparisonMode) => setMode(nextMode),
      onCycleMode: () =>
        setMode((curr) => MODE_CYCLE[(MODE_CYCLE.indexOf(curr) + 1) % MODE_CYCLE.length]),
      onToggleSidebar: () => setIsSidebarOpen((v) => !v),
      onToggleSyncZoom: () =>
        setSyncZoom((prev) => {
          const next = !prev;
          if (next) setRightTransform(leftTransform);
          return next;
        }),
      onTogglePixelLock: () => setIsPixelLocked((v) => !v),
      onCenterSplit: () => setSplitRatio(DEFAULT_SPLIT_RATIO),
      onNudgeSplit: (delta: number) => setSplitRatio((r) => clampSplitRatio(r + delta)),
      onZoomIn: () => viewportInteraction.zoomByFactor(1.25),
      onZoomOut: () => viewportInteraction.zoomByFactor(0.8),
      onZoomActual: () => {
        if (referenceDimensions) {
          viewportInteraction.zoomToActual(referenceDimensions.width, referenceDimensions.height);
        }
      },
      onZoomFit: () => {
        if (referenceDimensions) {
          handleSelectZoomLevel('fit');
        }
      },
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
      handleSelectZoomLevel,
      leftTransform,
      referenceDimensions,
      viewportInteraction,
    ],
  );

  useKeyboardShortcuts(shortcutHandlers);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = viewportContainerRef.current;
    if (!canvas || !container) return;

    const render = () => {
      const rect = container.getBoundingClientRect();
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
        transform: leftTransform,
        rightTransform: syncZoom ? leftTransform : rightTransform,
        mode,
        splitRatio,
        overlayOpacity: overlayOpacityPercent / 100,
        diffCanvas: computedDiff?.canvas ?? null,
        diffOpacity: diffOpacityPercent / 100,
        showPoseOverlay: false,
        poseLeft: null,
        poseRight: null,
        activeBodyPart: null,
        palette: resolveCanvasPalette(container),
      });
    };

    render();
    const observer = new ResizeObserver(render);
    observer.observe(container);
    return () => observer.disconnect();
  }, [
    computedDiff,
    diffOpacityPercent,
    isAutoAligned,
    leftImage,
    leftTransform,
    mode,
    overlayOpacityPercent,
    rightImage,
    rightTransform,
    splitRatio,
    syncZoom,
  ]);

  return (
    <main className="relative h-dvh w-full overflow-hidden bg-canvas text-text-primary">
      <SplitViewport
        canvasRef={canvasRef}
        containerRef={viewportContainerRef}
        leftImage={leftImage}
        rightImage={rightImage}
        splitRatio={splitRatio}
        dividerTheme={dividerTheme}
        isSplitMode={mode === 'split'}
        isSideBySideMode={mode === 'side-by-side'}
        isPanning={viewportInteraction.isPanning}
        rightInsetPx={isSidebarOpen ? 384 : 0}
        onSplitRatioChange={setSplitRatio}
        onUploadFile={handleUploadFile}
        onPointerDownViewport={viewportInteraction.handlePointerDown}
        onPointerMoveViewport={viewportInteraction.handlePointerMove}
        onPointerUpViewport={viewportInteraction.handlePointerUp}
        onPointerLeaveViewport={viewportInteraction.handlePointerLeave}
        onWheelViewport={viewportInteraction.handleWheel}
        onDoubleClickViewport={handleDoubleClickViewport}
      />

      <RightSidebar
        activeTab={activeTab}
        isOpen={isSidebarOpen}
        onTabChange={setActiveTab}
      >
        {activeTab === 'body-parts' && (
          <BodyPartsPanel
            comparisons={bodyPartComparisons}
            previewUrls={bodyPartPreviewUrls}
            activeBodyPart={activeBodyPart}
            poseStatus={poseStatus}
            poseError={poseError}
            hasRightImage={Boolean(rightImage)}
            degreeThreshold={sampleRange.degree}
            onSelectBodyPart={handleSelectBodyPart}
          />
        )}
        {activeTab === 'sample-range' && (
          <SampleRangePanel
            settings={sampleRange}
            diffStats={computedDiff?.stats ?? null}
            currentZoom={leftTransform.zoom}
            hasAnyImage={Boolean(leftImage || rightImage)}
            onChange={(next) => {
              setSampleRange(next);
              if (next.size !== sampleRange.size) {
                handleSizePresetChange(next.size);
              }
            }}
            onSelectZoomLevel={handleSelectZoomLevel}
          />
        )}
        {activeTab === 'pro-mode' && (
          <ProModePanel
            mode={mode}
            syncZoom={syncZoom}
            diffMode={diffMode}
            amplificationPercent={amplificationPercent}
            diffOpacityPercent={diffOpacityPercent}
            overlayOpacityPercent={overlayOpacityPercent}
            dividerTheme={dividerTheme}
            zoom={leftTransform.zoom}
            pixelSample={pixelSample}
            isPixelLocked={isPixelLocked}
            hasAnyImage={Boolean(leftImage || rightImage)}
            hasBothImages={Boolean(leftImage && rightImage)}
            hasResolutionMismatch={hasResolutionMismatch}
            canExportDiff={Boolean(computedDiff)}
            onModeChange={setMode}
            onToggleSyncZoom={() =>
              setSyncZoom((prev) => {
                const next = !prev;
                if (next) setRightTransform(leftTransform);
                return next;
              })
            }
            onDiffModeChange={setDiffMode}
            onAmplificationChange={setAmplificationPercent}
            onDiffOpacityChange={setDiffOpacityPercent}
            onOverlayOpacityChange={setOverlayOpacityPercent}
            onDividerThemeChange={setDividerTheme}
            onZoomFit={() => handleSelectZoomLevel('fit')}
            onZoomActual={() => {
              if (referenceDimensions) {
                viewportInteraction.zoomToActual(
                  referenceDimensions.width,
                  referenceDimensions.height,
                );
              }
            }}
            onOpenAlignModal={() => setIsAlignModalOpen(true)}
            onSwapImages={handleSwapImages}
            onClearImages={handleClearImages}
            onTogglePixelLock={() => setIsPixelLocked((v) => !v)}
            onExportDiffPng={handleExportDiffPng}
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
