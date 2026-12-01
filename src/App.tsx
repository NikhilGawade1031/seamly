import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ShortcutsDialog } from '@/components/dialogs/ShortcutsDialog';
import { TopBar } from '@/components/layout/TopBar';
import { BodyPartsPanel } from '@/components/sidebar/BodyPartsPanel';
import { ProModePanel } from '@/components/sidebar/ProModePanel';
import { RightSidebar } from '@/components/sidebar/RightSidebar';
import { SampleRangePanel } from '@/components/sidebar/SampleRangePanel';
import { PixelInspectorHud } from '@/components/viewport/PixelInspectorHud';
import { SplitViewport } from '@/components/viewport/SplitViewport';
import { renderComparisonScene, resolveCanvasPalette } from '@/core/canvas/diffCanvasRenderer';
import { disposeImageAsset, loadImageAssetFromFile } from '@/core/canvas/imageLoader';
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

  const [leftImage, setLeftImage] = useState<LoadedImageAsset | null>(null);
  const [rightImage, setRightImage] = useState<LoadedImageAsset | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [mode, setMode] = useState<ComparisonMode>('split');
  const [dividerTheme, setDividerTheme] = useState<DividerTheme>('white');
  const [splitRatio, setSplitRatio] = useState<number>(DEFAULT_SPLIT_RATIO);
  const [transform, setTransform] = useState<ViewportTransform>({ zoom: 1, panX: 0, panY: 0 });

  const [activeTab, setActiveTab] = useState<SidebarTabId>('body-parts');
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showPoseOverlay, setShowPoseOverlay] = useState(true);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);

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

  const fitToViewport = useCallback(
    (imgA: LoadedImageAsset | null, imgB: LoadedImageAsset | null) => {
      const target = imgA ?? imgB;
      const container = viewportContainerRef.current;
      if (!target || !container) return;
      const rect = container.getBoundingClientRect();
      setTransform(
        computeFitTransform(target.width, target.height, { width: rect.width, height: rect.height }),
      );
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
    transform,
    mode,
    isPixelLocked,
    onTransformChange: setTransform,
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
        setUploadError(null);
        const asset = await loadImageAssetFromFile(file, slot);
        const paddingNorm = sizePresetToNormalizedPadding(sampleRange.size);

        let nextLeft = leftImage;
        let nextRight = rightImage;

        if (slot === 'left') {
          disposeImageAsset(leftImage);
          nextLeft = asset;
          setLeftImage(asset);
          if (!rightImage) {
            fitToViewport(asset, null);
          }
        } else {
          disposeImageAsset(rightImage);
          nextRight = asset;
          setRightImage(asset);
          if (!leftImage) {
            fitToViewport(null, asset);
          }
        }

        void runPoseDetectionForAssets(nextLeft, nextRight, paddingNorm);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to load image.';
        logger.warn('Image upload failed', { slot, message });
        setUploadError(message);
      }
    },
    [fitToViewport, leftImage, rightImage, runPoseDetectionForAssets, sampleRange.size],
  );

  const handleSwapImages = useCallback(() => {
    setLeftImage(rightImage);
    setRightImage(leftImage);
    setPoseLeft(poseRight);
    setPoseRight(poseLeft);
  }, [leftImage, poseLeft, poseRight, rightImage]);

  const handleClearImages = useCallback(() => {
    detectionRunIdRef.current += 1;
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
    setTransform({ zoom: 1, panX: 0, panY: 0 });
    setCursorCoord(null);
    setIsPixelLocked(false);
  }, []);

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

  const computedDiff = useMemo(() => {
    if (!leftImage || !rightImage) return null;
    const buffer = computePixelDiff(
      { width: leftImage.width, height: leftImage.height, data: leftImage.imageData.data },
      { width: rightImage.width, height: rightImage.height, data: rightImage.imageData.data },
      {
        thresholdPercent: sampleRange.percent,
        amplificationPercent,
        opacityPercent: 100,
        mode: diffMode,
        sampleRadiusPx: sampleRange.pixel,
      },
    );
    return {
      stats: buffer.stats,
      canvas: diffBufferToCanvas(buffer),
    };
  }, [amplificationPercent, diffMode, leftImage, rightImage, sampleRange.percent, sampleRange.pixel]);

  const bodyPartComparisons = useMemo(
    () =>
      compareBodyParts(
        poseLeft,
        poseRight,
        leftImage
          ? { width: leftImage.width, height: leftImage.height, data: leftImage.imageData.data }
          : null,
        rightImage
          ? { width: rightImage.width, height: rightImage.height, data: rightImage.imageData.data }
          : null,
        sampleRange.percent,
      ),
    [leftImage, poseLeft, poseRight, rightImage, sampleRange.percent],
  );

  const handleSelectBodyPart = useCallback(
    (partId: BodyPartId | null) => {
      setActiveBodyPart(partId);
      const container = viewportContainerRef.current;
      if (!container || !primaryImage) return;
      const rect = container.getBoundingClientRect();

      if (!partId) {
        setTransform(
          computeFitTransform(primaryImage.width, primaryImage.height, {
            width: rect.width,
            height: rect.height,
          }),
        );
        return;
      }

      const comparison = bodyPartComparisons.find((c) => c.id === partId);
      const targetRegion = comparison?.leftRegion ?? comparison?.rightRegion;
      if (!targetRegion) return;

      setTransform(
        frameNormalizedBounds(
          targetRegion.boundingBox,
          primaryImage.width,
          primaryImage.height,
          { width: rect.width, height: rect.height },
        ),
      );
    },
    [bodyPartComparisons, primaryImage],
  );

  const pixelSample = useMemo(() => {
    if (!cursorCoord || (!leftImage && !rightImage)) return null;
    return samplePixelPair(
      leftImage
        ? { width: leftImage.width, height: leftImage.height, data: leftImage.imageData.data }
        : null,
      rightImage
        ? { width: rightImage.width, height: rightImage.height, data: rightImage.imageData.data }
        : null,
      cursorCoord.x,
      cursorCoord.y,
      sampleRange.pixel,
    );
  }, [cursorCoord, leftImage, rightImage, sampleRange.pixel]);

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
        .filter((item) => item.leftRegion || item.rightRegion)
        .map((item) => item.id),
    [bodyPartComparisons],
  );

  const shortcutHandlers = useMemo(
    () => ({
      onToggleDividerTheme: () => setDividerTheme((t) => (t === 'white' ? 'black' : 'white')),
      onSetMode: (nextMode: ComparisonMode) => setMode(nextMode),
      onCycleMode: () =>
        setMode((curr) => MODE_CYCLE[(MODE_CYCLE.indexOf(curr) + 1) % MODE_CYCLE.length]),
      onTogglePoseOverlay: () => setShowPoseOverlay((v) => !v),
      onToggleSidebar: () => setIsSidebarCollapsed((v) => !v),
      onTogglePixelLock: () => setIsPixelLocked((v) => !v),
      onCenterSplit: () => setSplitRatio(DEFAULT_SPLIT_RATIO),
      onNudgeSplit: (delta: number) => setSplitRatio((r) => clampSplitRatio(r + delta)),
      onZoomIn: () => viewportInteraction.zoomByFactor(1.25),
      onZoomOut: () => viewportInteraction.zoomByFactor(0.8),
      onZoomActual: () => {
        if (primaryImage) {
          viewportInteraction.zoomToActual(primaryImage.width, primaryImage.height);
        }
      },
      onZoomFit: () => {
        if (primaryImage) {
          viewportInteraction.zoomToFit(primaryImage.width, primaryImage.height);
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
    [activeBodyPart, detectedPartIds, handleSelectBodyPart, primaryImage, viewportInteraction],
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
        transform,
        mode,
        splitRatio,
        overlayOpacity: overlayOpacityPercent / 100,
        diffCanvas: computedDiff?.canvas ?? null,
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
    diffOpacityPercent,
    leftImage,
    mode,
    overlayOpacityPercent,
    poseLeft,
    poseRight,
    rightImage,
    showPoseOverlay,
    splitRatio,
    transform,
  ]);

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden bg-canvas text-text-primary">
      <TopBar
        mode={mode}
        dividerTheme={dividerTheme}
        zoom={transform.zoom}
        showPoseOverlay={showPoseOverlay}
        hasAnyImage={Boolean(leftImage || rightImage)}
        hasBothImages={Boolean(leftImage && rightImage)}
        isSidebarCollapsed={isSidebarCollapsed}
        onModeChange={setMode}
        onToggleDividerTheme={() => setDividerTheme((t) => (t === 'white' ? 'black' : 'white'))}
        onZoomIn={() => viewportInteraction.zoomByFactor(1.25)}
        onZoomOut={() => viewportInteraction.zoomByFactor(0.8)}
        onZoomActual={() => {
          if (primaryImage) {
            viewportInteraction.zoomToActual(primaryImage.width, primaryImage.height);
          }
        }}
        onZoomFit={() => fitToViewport(leftImage, rightImage)}
        onTogglePoseOverlay={() => setShowPoseOverlay((v) => !v)}
        onSwapImages={handleSwapImages}
        onClearImages={handleClearImages}
        onOpenShortcuts={() => setIsShortcutsOpen(true)}
        onExpandSidebar={() => setIsSidebarCollapsed(false)}
      />

      {uploadError && (
        <div
          role="alert"
          className="flex items-center justify-between border-b border-status-danger/30 bg-panel px-4 py-2 text-xs text-status-danger"
        >
          <span>{uploadError}</span>
          <button
            type="button"
            onClick={() => setUploadError(null)}
            className="underline hover:opacity-80"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="flex min-h-0 flex-1 overflow-hidden">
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
          onSplitRatioChange={setSplitRatio}
          onUploadFile={handleUploadFile}
          onPointerDownViewport={viewportInteraction.handlePointerDown}
          onPointerMoveViewport={viewportInteraction.handlePointerMove}
          onPointerUpViewport={viewportInteraction.handlePointerUp}
          onPointerLeaveViewport={viewportInteraction.handlePointerLeave}
          onWheelViewport={viewportInteraction.handleWheel}
          overlayHud={<PixelInspectorHud sample={pixelSample} isLocked={isPixelLocked} />}
        />

        <RightSidebar
          activeTab={activeTab}
          isCollapsed={isSidebarCollapsed}
          searchQuery={searchQuery}
          onTabChange={setActiveTab}
          onToggleCollapse={() => setIsSidebarCollapsed((v) => !v)}
          onSearchQueryChange={setSearchQuery}
        >
          {activeTab === 'body-parts' && (
            <BodyPartsPanel
              comparisons={bodyPartComparisons}
              activeBodyPart={activeBodyPart}
              poseStatus={poseStatus}
              poseError={poseError}
              showPoseOverlay={showPoseOverlay}
              hasAnyImage={Boolean(leftImage || rightImage)}
              degreeThreshold={sampleRange.degree}
              sizePreset={sampleRange.size}
              searchQuery={searchQuery}
              onSelectBodyPart={handleSelectBodyPart}
              onRunDetection={() =>
                void runPoseDetectionForAssets(
                  leftImage,
                  rightImage,
                  sizePresetToNormalizedPadding(sampleRange.size),
                )
              }
              onTogglePoseOverlay={() => setShowPoseOverlay((v) => !v)}
              onSizePresetChange={handleSizePresetChange}
            />
          )}
          {activeTab === 'sample-range' && (
            <SampleRangePanel
              settings={sampleRange}
              diffStats={computedDiff?.stats ?? null}
              searchQuery={searchQuery}
              onChange={(next) => {
                setSampleRange(next);
                if (next.size !== sampleRange.size) {
                  handleSizePresetChange(next.size);
                }
              }}
            />
          )}
          {activeTab === 'pro-mode' && (
            <ProModePanel
              diffMode={diffMode}
              amplificationPercent={amplificationPercent}
              diffOpacityPercent={diffOpacityPercent}
              overlayOpacityPercent={overlayOpacityPercent}
              dividerTheme={dividerTheme}
              pixelSample={pixelSample}
              isPixelLocked={isPixelLocked}
              canExportDiff={Boolean(computedDiff)}
              searchQuery={searchQuery}
              onDiffModeChange={setDiffMode}
              onAmplificationChange={setAmplificationPercent}
              onDiffOpacityChange={setDiffOpacityPercent}
              onOverlayOpacityChange={setOverlayOpacityPercent}
              onDividerThemeChange={setDividerTheme}
              onTogglePixelLock={() => setIsPixelLocked((v) => !v)}
              onExportDiffPng={handleExportDiffPng}
            />
          )}
        </RightSidebar>
      </div>

      <ShortcutsDialog open={isShortcutsOpen} onOpenChange={setIsShortcutsOpen} />
    </div>
  );
}
