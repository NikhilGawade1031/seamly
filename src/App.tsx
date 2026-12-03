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
import { BatchFilmstripBar } from '@/components/viewport/BatchFilmstripBar';
import { MagnifierLoupe } from '@/components/viewport/MagnifierLoupe';
import { SplitViewport } from '@/components/viewport/SplitViewport';
import { ViewportToolbar } from '@/components/viewport/ViewportToolbar';
import {
  computeAnchorSnapOffset,
  computeCrossCorrelationAlignment,
  computePoseGuidedAlignment,
  IDENTITY_ALIGNMENT,
  isIdentityAlignment,
  normalizeAlignment,
} from '@/core/alignment/imageAlignment';
import {
  evaluateBatchPassFail,
  pairBatchImageFiles,
  stepBatchIndex,
} from '@/core/batch/batchQueue';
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
import { DiffWorkerClient } from '@/core/diff/diffWorkerClient';
import { isDiffCancelledError } from '@/core/diff/diffWorkerProtocol';
import {
  computeChannelHistogram,
  computeWaveformScope,
  type HistogramComparison,
} from '@/core/diff/histogramEngine';
import {
  computePixelDiff,
  diffBufferToCanvas,
  samplePixelPair,
  sizePresetToRadiusPx,
} from '@/core/diff/pixelDiffEngine';
import {
  createSubjectMaskFromAlpha,
  createSubjectMaskFromPoses,
} from '@/core/diff/subjectMask';
import {
  exportAnimatedComparison,
  type AnimatedExportFormat,
  type AnimatedExportMode,
} from '@/core/export/animatedExporter';
import {
  buildQaReportBundle,
  computeProtractorMeasurement,
  computeRulerMeasurement,
  createReviewPin,
  removeReviewPin,
  updateReviewPinNote,
} from '@/core/inspection/measurementAndReport';
import { compareBodyParts } from '@/core/pose/bodyPartClassifier';
import { poseService, type PoseEngineStatus } from '@/core/pose/poseService';
import {
  buildSilhouetteContourOverlay,
  computeSilhouetteIoU,
  matchPoseSubjects,
  selectPoseSubject,
} from '@/core/pose/visionAnalytics';
import {
  BUILT_IN_PRESETS,
  DEFAULT_INSPECTION_SETTINGS,
  deleteCustomPreset,
  loadCustomPresets,
  parseSettingsFromQuery,
  saveCustomPreset,
  serializeSettingsToQuery,
} from '@/core/presets/presetStore';
import type {
  BatchPairItem,
  BodyPartId,
  CanvasToolMode,
  ComparisonMode,
  DiffChannelFilter,
  DiffDisplayMode,
  DiffMetric,
  DiffSampleRegion,
  DiffSummaryStats,
  DividerTheme,
  FaceDetectionResult,
  HandDetectionResult,
  ImageCoordinate,
  ImageSlotId,
  InspectionSettings,
  LoadedImageAsset,
  NamedPreset,
  PoseDetectionResult,
  ProtractorMeasurement,
  ReviewPin,
  RightAlignmentTransform,
  RulerMeasurement,
  SampleSizePreset,
  SidebarTabId,
  SplitOrientation,
  SubjectMaskBuffer,
  ViewportTransform,
  VisionMode,
} from '@/core/types';
import {
  clampSplitRatio,
  clampTransformToModeBounds,
  computeFitTransform,
  DEFAULT_SPLIT_RATIO,
  frameNormalizedBounds,
  syncTransformAcrossBounds,
  zoomAtPoint,
} from '@/core/viewport/viewportMath';
import { useKeyboardShortcuts } from '@/hooks/useKeyboardShortcuts';
import { useViewportInteraction } from '@/hooks/useViewportInteraction';
import { cn } from '@/lib/cn';
import { createLogger } from '@/lib/logger';

const logger = createLogger('App');

type ToastTone = 'info' | 'success' | 'error';

interface ToastState {
  message: string;
  tone: ToastTone;
}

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
  const isUnmountedRef = useRef(false);
  const slotGenerationRef = useRef<{ left: number; right: number }>({ left: 0, right: 0 });
  const isLoadingSampleRef = useRef(false);
  const exportRevokeTimersRef = useRef<Set<number>>(new Set());
  const paletteRef = useRef<ReturnType<typeof resolveCanvasPalette> | null>(null);
  const diffWorkerRef = useRef<DiffWorkerClient | null>(null);
  const batchInputRef = useRef<HTMLInputElement | null>(null);
  const batchRunIdRef = useRef(0);

  const initialSettings = useMemo<InspectionSettings>(() => {
    const queryOverrides =
      typeof window !== 'undefined' ? parseSettingsFromQuery(window.location.search) : {};
    return { ...DEFAULT_INSPECTION_SETTINGS, ...queryOverrides };
  }, []);

  const getDiffWorker = useCallback((): DiffWorkerClient => {
    if (!diffWorkerRef.current) {
      diffWorkerRef.current = new DiffWorkerClient();
    }
    return diffWorkerRef.current;
  }, []);

  const [leftImage, setLeftImage] = useState<LoadedImageAsset | null>(null);
  const [rightImage, setRightImage] = useState<LoadedImageAsset | null>(null);
  const leftImageRef = useRef<LoadedImageAsset | null>(null);
  const rightImageRef = useRef<LoadedImageAsset | null>(null);

  const [mode, setMode] = useState<ComparisonMode>(initialSettings.mode);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [syncZoom, setSyncZoom] = useState(true);
  const [dividerTheme, setDividerTheme] = useState<DividerTheme>(initialSettings.dividerTheme);
  const [splitOrientation, setSplitOrientation] = useState<SplitOrientation>(
    initialSettings.splitOrientation,
  );
  const [splitRatio, setSplitRatio] = useState<number>(DEFAULT_SPLIT_RATIO);

  const [leftTransform, setLeftTransform] = useState<ViewportTransform>({ zoom: 1, panX: 0, panY: 0 });
  const [rightTransform, setRightTransform] = useState<ViewportTransform>({ zoom: 1, panX: 0, panY: 0 });
  const leftTransformRef = useRef<ViewportTransform>(leftTransform);
  const rightTransformRef = useRef<ViewportTransform>(rightTransform);
  leftTransformRef.current = leftTransform;
  rightTransformRef.current = rightTransform;
  const syncZoomRef = useRef(syncZoom);
  syncZoomRef.current = syncZoom;
  const modeRef = useRef(mode);
  modeRef.current = mode;

  const [viewportSize, setViewportSize] = useState<{ width: number; height: number }>({
    width: 1200,
    height: 800,
  });

  const [activeTab, setActiveTab] = useState<SidebarTabId>('body-parts');
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
  const [isAlignModalOpen, setIsAlignModalOpen] = useState(false);
  const [isAutoAligned, setIsAutoAligned] = useState(false);
  const [rightAlignment, setRightAlignment] = useState<RightAlignmentTransform>({
    ...IDENTITY_ALIGNMENT,
  });
  const [isAnchorSnapActive, setIsAnchorSnapActive] = useState(false);
  const [anchorSnapLeft, setAnchorSnapLeft] = useState<ImageCoordinate | null>(null);
  const [isLoadingSample, setIsLoadingSample] = useState(false);

  const [isLoupeEnabled, setIsLoupeEnabled] = useState(false);
  const [showPoseOverlay, setShowPoseOverlay] = useState(false);
  const [degreeThreshold, setDegreeThreshold] = useState(initialSettings.degreeThreshold);
  const [isPeekingBefore, setIsPeekingBefore] = useState(false);

  const [cursorCoord, setCursorCoord] = useState<ImageCoordinate | null>(null);
  const [isPixelLocked, setIsPixelLocked] = useState(false);
  const [pixelSampleSize, setPixelSampleSize] = useState<SampleSizePreset>('XS');
  const [sampleRangeSize, setSampleRangeSize] = useState<SampleSizePreset>('M');

  const [thresholdPercent, setThresholdPercent] = useState(initialSettings.thresholdPercent);
  const [amplificationPercent, setAmplificationPercent] = useState(
    initialSettings.amplificationPercent,
  );
  const [diffOpacityPercent, setDiffOpacityPercent] = useState(initialSettings.diffOpacityPercent);
  const [diffMode, setDiffMode] = useState<DiffDisplayMode>(initialSettings.diffMode);
  const [diffChannel, setDiffChannel] = useState<DiffChannelFilter>(initialSettings.diffChannel);
  const [diffMetric, setDiffMetric] = useState<DiffMetric>(initialSettings.diffMetric);
  const [ignoreAntiAliasing, setIgnoreAntiAliasing] = useState(initialSettings.ignoreAntiAliasing);
  const [useSubjectMask, setUseSubjectMask] = useState(false);
  const [soloDiff, setSoloDiff] = useState(false);

  const [passThresholdPercent, setPassThresholdPercent] = useState(
    initialSettings.passThresholdPercent,
  );
  const [customPresets, setCustomPresets] = useState<NamedPreset[]>(() => loadCustomPresets());
  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const [batchQueue, setBatchQueue] = useState<BatchPairItem[]>([]);
  const [activeBatchIndex, setActiveBatchIndex] = useState(0);
  const [isExportingAnimation, setIsExportingAnimation] = useState(false);

  const [fadeSpeedMs, setFadeSpeedMs] = useState(2400);
  const [fadeAlpha, setFadeAlpha] = useState(0.5);
  const [isFadePlaying, setIsFadePlaying] = useState(true);
  const [flickerIntervalMs, setFlickerIntervalMs] = useState(380);
  const [flickerShowRight, setFlickerShowRight] = useState(false);
  const [isFlickerPlaying, setIsFlickerPlaying] = useState(true);

  const [poseLeft, setPoseLeft] = useState<PoseDetectionResult | null>(null);
  const [poseRight, setPoseRight] = useState<PoseDetectionResult | null>(null);
  const poseLeftRef = useRef<PoseDetectionResult | null>(null);
  const poseRightRef = useRef<PoseDetectionResult | null>(null);
  poseLeftRef.current = poseLeft;
  poseRightRef.current = poseRight;
  const [poseStatus, setPoseStatus] = useState<PoseEngineStatus>('idle');
  const [poseError, setPoseError] = useState<string | null>(null);
  const [visionMode, setVisionMode] = useState<VisionMode>('pose');
  const [visionBusy, setVisionBusy] = useState(false);
  const [faceLeft, setFaceLeft] = useState<FaceDetectionResult | null>(null);
  const [faceRight, setFaceRight] = useState<FaceDetectionResult | null>(null);
  const [handLeft, setHandLeft] = useState<HandDetectionResult | null>(null);
  const [handRight, setHandRight] = useState<HandDetectionResult | null>(null);
  const [showSilhouetteOverlay, setShowSilhouetteOverlay] = useState(false);
  const [toolMode, setToolMode] = useState<CanvasToolMode>('inspect');
  const [rulers, setRulers] = useState<RulerMeasurement[]>([]);
  const [protractors, setProtractors] = useState<ProtractorMeasurement[]>([]);
  const [activeMeasurePoints, setActiveMeasurePoints] = useState<ImageCoordinate[]>([]);
  const [reviewPins, setReviewPins] = useState<ReviewPin[]>([]);
  const [activePinId, setActivePinId] = useState<string | null>(null);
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

  const showToast = useCallback(
    (message: string, tone: ToastTone = 'info', durationMs?: number) => {
      setToast({ message, tone });
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      const duration = durationMs ?? (tone === 'error' ? 3600 : 1200);
      toastTimerRef.current = window.setTimeout(() => {
        setToast(null);
        toastTimerRef.current = null;
      }, duration);
    },
    [],
  );

  // Release image GPU bitmaps, object URLs, timers, and RAF loops on unmount
  useEffect(() => {
    isUnmountedRef.current = false;
    return () => {
      isUnmountedRef.current = true;
      detectionRunIdRef.current += 1;
      slotGenerationRef.current.left += 1;
      slotGenerationRef.current.right += 1;
      if (animFrameRef.current !== null) {
        cancelAnimationFrame(animFrameRef.current);
        animFrameRef.current = null;
      }
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
      for (const timerId of exportRevokeTimersRef.current) {
        window.clearTimeout(timerId);
      }
      exportRevokeTimersRef.current.clear();
      disposeImageAsset(leftImageRef.current);
      disposeImageAsset(rightImageRef.current);
      leftImageRef.current = null;
      rightImageRef.current = null;
      diffWorkerRef.current?.dispose();
      diffWorkerRef.current = null;
    };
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

  const leftModeFitTransform = useMemo(() => {
    const bounds = leftBounds ?? referenceDimensions;
    if (!bounds) return null;
    return computeModeFitTransform(
      bounds.width,
      bounds.height,
      viewportSize.width,
      viewportSize.height,
      mode,
    );
  }, [computeModeFitTransform, leftBounds, mode, referenceDimensions, viewportSize.height, viewportSize.width]);

  const rightModeFitTransform = useMemo(() => {
    const bounds = rightBounds ?? referenceDimensions;
    if (!bounds) return null;
    return computeModeFitTransform(
      bounds.width,
      bounds.height,
      viewportSize.width,
      viewportSize.height,
      mode,
    );
  }, [computeModeFitTransform, mode, referenceDimensions, rightBounds, viewportSize.height, viewportSize.width]);

  const currentModeFitTransform = leftModeFitTransform;
  const minZoom = leftModeFitTransform?.zoom ?? 0.05;
  const rightMinZoom = rightModeFitTransform?.zoom ?? minZoom;
  const prevFitZoomRef = useRef<number | null>(null);
  const prevRightFitZoomRef = useRef<number | null>(null);

  const syncRightFromLeft = useCallback(
    (
      sourceLeft: ViewportTransform,
      srcBounds = leftBounds ?? referenceDimensions,
      dstBounds = rightBounds ?? referenceDimensions,
      targetMode: ComparisonMode = mode,
      targetViewport = viewportSize,
    ): ViewportTransform => {
      if (!srcBounds || !dstBounds || targetViewport.width <= 0 || targetViewport.height <= 0) {
        return sourceLeft;
      }
      const targetStacked =
        targetMode === 'side-by-side' &&
        targetViewport.width < 640 &&
        targetViewport.height > targetViewport.width;
      const targetMin = computeModeFitTransform(
        dstBounds.width,
        dstBounds.height,
        targetViewport.width,
        targetViewport.height,
        targetMode,
      ).zoom;
      return syncTransformAcrossBounds(
        sourceLeft,
        srcBounds,
        dstBounds,
        targetViewport,
        targetMode,
        targetStacked,
        targetMin,
      );
    },
    [computeModeFitTransform, leftBounds, mode, referenceDimensions, rightBounds, viewportSize],
  );

  // Keep transforms strictly contained & refitted when viewport resizes (e.g. sidebar toggle)
  useEffect(() => {
    if (!leftModeFitTransform || !rightModeFitTransform || !referenceDimensions) {
      prevFitZoomRef.current = null;
      prevRightFitZoomRef.current = null;
      return;
    }

    const prevLeftFitZoom = prevFitZoomRef.current;
    prevFitZoomRef.current = leftModeFitTransform.zoom;
    const prevRightFitZoom = prevRightFitZoomRef.current;
    prevRightFitZoomRef.current = rightModeFitTransform.zoom;

    const lBounds = leftBounds ?? referenceDimensions;
    const rBounds = rightBounds ?? referenceDimensions;

    const currLeft = leftTransformRef.current;
    const wasLeftAtFit =
      prevLeftFitZoom !== null && Math.abs(currLeft.zoom - prevLeftFitZoom) < 0.025;
    const nextLeft =
      wasLeftAtFit || currLeft.zoom < leftModeFitTransform.zoom
        ? leftModeFitTransform
        : clampTransformToModeBounds(
            currLeft,
            lBounds.width,
            lBounds.height,
            viewportSize,
            mode,
            isStackedSide,
            leftModeFitTransform.zoom,
          );
    setLeftTransform(nextLeft);

    if (syncZoomRef.current) {
      setRightTransform(
        syncTransformAcrossBounds(
          nextLeft,
          lBounds,
          rBounds,
          viewportSize,
          mode,
          isStackedSide,
          rightModeFitTransform.zoom,
        ),
      );
      return;
    }

    const currRight = rightTransformRef.current;
    const wasRightAtFit =
      prevRightFitZoom !== null && Math.abs(currRight.zoom - prevRightFitZoom) < 0.025;
    const nextRight =
      wasRightAtFit || currRight.zoom < rightModeFitTransform.zoom
        ? rightModeFitTransform
        : clampTransformToModeBounds(
            currRight,
            rBounds.width,
            rBounds.height,
            viewportSize,
            mode,
            isStackedSide,
            rightModeFitTransform.zoom,
          );
    setRightTransform(nextRight);
  }, [
    isStackedSide,
    leftBounds,
    leftModeFitTransform,
    mode,
    referenceDimensions,
    rightBounds,
    rightModeFitTransform,
    viewportSize,
  ]);

  const switchMode = useCallback(
    (nextMode: ComparisonMode) => {
      setMode(nextMode);
      setIsPeekingBefore(false);
      showToast(MODE_LABELS[nextMode]);

      if (referenceDimensions) {
        const lBounds = leftBounds ?? referenceDimensions;
        const rBounds = rightBounds ?? referenceDimensions;
        const nextLeftFit = computeModeFitTransform(
          lBounds.width,
          lBounds.height,
          viewportSize.width,
          viewportSize.height,
          nextMode,
        );
        const nextRightFit =
          lBounds.width === rBounds.width && lBounds.height === rBounds.height
            ? nextLeftFit
            : computeModeFitTransform(
                rBounds.width,
                rBounds.height,
                viewportSize.width,
                viewportSize.height,
                nextMode,
              );
        const nextStacked =
          nextMode === 'side-by-side' &&
          viewportSize.width < 640 &&
          viewportSize.height > viewportSize.width;

        const currentLeftZoom = leftTransformRef.current.zoom;
        const wasLeftAtFit =
          leftModeFitTransform !== null &&
          Math.abs(currentLeftZoom - leftModeFitTransform.zoom) < 0.02;
        const nextLeft =
          wasLeftAtFit || currentLeftZoom < nextLeftFit.zoom
            ? nextLeftFit
            : clampTransformToModeBounds(
                leftTransformRef.current,
                lBounds.width,
                lBounds.height,
                viewportSize,
                nextMode,
                nextStacked,
                nextLeftFit.zoom,
              );
        setLeftTransform(nextLeft);

        if (syncZoomRef.current) {
          setRightTransform(
            syncTransformAcrossBounds(
              nextLeft,
              lBounds,
              rBounds,
              viewportSize,
              nextMode,
              nextStacked,
              nextRightFit.zoom,
            ),
          );
        } else {
          const currentRightZoom = rightTransformRef.current.zoom;
          const wasRightAtFit =
            rightModeFitTransform !== null &&
            Math.abs(currentRightZoom - rightModeFitTransform.zoom) < 0.02;
          setRightTransform(
            wasRightAtFit || currentRightZoom < nextRightFit.zoom
              ? nextRightFit
              : clampTransformToModeBounds(
                  rightTransformRef.current,
                  rBounds.width,
                  rBounds.height,
                  viewportSize,
                  nextMode,
                  nextStacked,
                  nextRightFit.zoom,
                ),
          );
        }
      }
    },
    [
      computeModeFitTransform,
      leftBounds,
      leftModeFitTransform,
      referenceDimensions,
      rightBounds,
      rightModeFitTransform,
      showToast,
      viewportSize,
    ],
  );

  // Fade mode smooth oscillation loop (respects manual pause/scrub & single-image idle)
  useEffect(() => {
    if (mode !== 'fade' || !isFadePlaying || !hasBothImages) return;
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
  }, [fadeSpeedMs, hasBothImages, isFadePlaying, mode]);

  // Flicker mode alternating A/B timer (respects manual pause & single-image idle)
  useEffect(() => {
    if (mode !== 'flicker' || !isFlickerPlaying || !hasBothImages) return;
    const id = window.setInterval(() => {
      setFlickerShowRight((v) => !v);
    }, flickerIntervalMs);
    return () => window.clearInterval(id);
  }, [flickerIntervalMs, hasBothImages, isFlickerPlaying, mode]);

  const cancelAnimation = useCallback(() => {
    if (animFrameRef.current !== null) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
  }, []);

  const animateTransformsTo = useCallback(
    (targetRaw: ViewportTransform, durationMs = 180) => {
      cancelAnimation();
      const hasBounds = Boolean(referenceDimensions && viewportSize.width > 0 && viewportSize.height > 0);
      const lBounds = leftBounds ?? referenceDimensions;
      const rBounds = rightBounds ?? referenceDimensions;

      const targetLeft =
        hasBounds && lBounds
          ? clampTransformToModeBounds(
              targetRaw,
              lBounds.width,
              lBounds.height,
              viewportSize,
              mode,
              isStackedSide,
              minZoom,
            )
          : targetRaw;

      const targetRight =
        hasBounds && lBounds && rBounds
          ? syncZoomRef.current
            ? syncTransformAcrossBounds(
                targetLeft,
                lBounds,
                rBounds,
                viewportSize,
                mode,
                isStackedSide,
                rightMinZoom,
              )
            : clampTransformToModeBounds(
                targetRaw,
                rBounds.width,
                rBounds.height,
                viewportSize,
                mode,
                isStackedSide,
                rightMinZoom,
              )
          : targetLeft;

      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

      if (prefersReducedMotion || durationMs <= 0) {
        setLeftTransform(targetLeft);
        setRightTransform(targetRight);
        return;
      }

      const startLeft = leftTransformRef.current;
      const startRight = rightTransformRef.current;
      const startTime = performance.now();

      const step = (now: number) => {
        const rawT = Math.min(1, (now - startTime) / durationMs);
        const eased = 1 - (1 - rawT) ** 3;

        const nextLeft: ViewportTransform = {
          zoom: startLeft.zoom + (targetLeft.zoom - startLeft.zoom) * eased,
          panX: startLeft.panX + (targetLeft.panX - startLeft.panX) * eased,
          panY: startLeft.panY + (targetLeft.panY - startLeft.panY) * eased,
        };

        setLeftTransform(nextLeft);
        if (syncZoomRef.current && lBounds && rBounds && viewportSize.width > 0 && viewportSize.height > 0) {
          setRightTransform(
            syncTransformAcrossBounds(
              nextLeft,
              lBounds,
              rBounds,
              viewportSize,
              mode,
              isStackedSide,
              rightMinZoom,
            ),
          );
        } else {
          setRightTransform({
            zoom: startRight.zoom + (targetRight.zoom - startRight.zoom) * eased,
            panX: startRight.panX + (targetRight.panX - startRight.panX) * eased,
            panY: startRight.panY + (targetRight.panY - startRight.panY) * eased,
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
      leftBounds,
      minZoom,
      mode,
      referenceDimensions,
      rightBounds,
      rightMinZoom,
      viewportSize,
    ],
  );

  const fitToViewportImmediate = useCallback(
    (
      imgA: LoadedImageAsset | null,
      imgB: LoadedImageAsset | null,
      aligned = false,
      targetMode: ComparisonMode = modeRef.current,
    ) => {
      const target = imgA ?? imgB;
      const container = viewportContainerRef.current;
      if (!target || !container) return;
      const rect = container.getBoundingClientRect();
      const leftW = aligned && imgA && imgB ? Math.max(imgA.width, imgB.width) : target.width;
      const leftH = aligned && imgA && imgB ? Math.max(imgA.height, imgB.height) : target.height;
      const rightSource = imgB ?? target;
      const rightW =
        aligned && imgA && imgB ? Math.max(imgA.width, imgB.width) : rightSource.width;
      const rightH =
        aligned && imgA && imgB ? Math.max(imgA.height, imgB.height) : rightSource.height;
      const fitLeft = computeModeFitTransform(leftW, leftH, rect.width, rect.height, targetMode);
      const fitRight =
        leftW === rightW && leftH === rightH
          ? fitLeft
          : computeModeFitTransform(rightW, rightH, rect.width, rect.height, targetMode);
      setLeftTransform(fitLeft);
      setRightTransform(fitRight);
    },
    [computeModeFitTransform],
  );

  const runPoseDetectionForAssets = useCallback(
    async (imgA: LoadedImageAsset | null, imgB: LoadedImageAsset | null) => {
      if (!imgA && !imgB) {
        setPoseLeft(null);
        setPoseRight(null);
        setPoseStatus('idle');
        setPoseError(null);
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

        if (isUnmountedRef.current || runId !== detectionRunIdRef.current) return;
        setPoseLeft(resLeft);
        setPoseRight(resRight);
        setPoseStatus('ready');
      } catch (error) {
        if (isUnmountedRef.current || runId !== detectionRunIdRef.current) return;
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

  const handleRetryPose = useCallback(() => {
    void runPoseDetectionForAssets(leftImageRef.current, rightImageRef.current);
  }, [runPoseDetectionForAssets]);

  useEffect(() => {
    if (visionMode === 'pose' || (!leftImage && !rightImage)) {
      setVisionBusy(false);
      return;
    }

    let cancelled = false;
    setVisionBusy(true);
    setPoseError(null);

    const run = async () => {
      try {
        if (visionMode === 'face') {
          const [fL, fR] = await Promise.all([
            leftImage ? poseService.detectFace(leftImage) : Promise.resolve(null),
            rightImage ? poseService.detectFace(rightImage) : Promise.resolve(null),
          ]);
          if (cancelled || isUnmountedRef.current) return;
          setFaceLeft(fL);
          setFaceRight(fR);
        } else if (visionMode === 'hand') {
          const [hL, hR] = await Promise.all([
            leftImage ? poseService.detectHand(leftImage) : Promise.resolve(null),
            rightImage ? poseService.detectHand(rightImage) : Promise.resolve(null),
          ]);
          if (cancelled || isUnmountedRef.current) return;
          setHandLeft(hL);
          setHandRight(hR);
        }
      } catch (error) {
        if (cancelled || isUnmountedRef.current) return;
        const message = error instanceof Error ? error.message : 'Vision detection failed.';
        logger.warn('Vision detection error', { visionMode, message });
        setPoseError(message);
      } finally {
        if (!cancelled && !isUnmountedRef.current) {
          setVisionBusy(false);
        }
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [leftImage, rightImage, visionMode]);

  const handleSelectPoseSubject = useCallback((slot: ImageSlotId, index: number) => {
    if (slot === 'left') {
      const current = poseLeftRef.current;
      if (!current) return;
      const updated = selectPoseSubject(current, index, 0.05);
      poseLeftRef.current = updated;
      setPoseLeft(updated);
    } else {
      const current = poseRightRef.current;
      if (!current) return;
      const updated = selectPoseSubject(current, index, 0.05);
      poseRightRef.current = updated;
      setPoseRight(updated);
    }
  }, []);

  const handleAutoPairSubjects = useCallback(() => {
    const pL = poseLeftRef.current;
    const pR = poseRightRef.current;
    if (!pL || !pR) return;
    const leftList = pL.allPoses ?? [pL.landmarks];
    const rightList = pR.allPoses ?? [pR.landmarks];
    const pairs = matchPoseSubjects(leftList, rightList);
    if (pairs.length === 0) return;
    const activeLeftIdx = pL.selectedPoseIndex ?? 0;
    const match = pairs.find((pair) => pair.leftIndex === activeLeftIdx) ?? pairs[0];
    const nextL = selectPoseSubject(pL, match.leftIndex, 0.05);
    const nextR = selectPoseSubject(pR, match.rightIndex, 0.05);
    poseLeftRef.current = nextL;
    poseRightRef.current = nextR;
    setPoseLeft(nextL);
    setPoseRight(nextR);
    showToast(`Paired Before P${match.leftIndex + 1} with After P${match.rightIndex + 1}`, 'success');
  }, [showToast]);

  const handleLeftTransformChange = useCallback(
    (t: ViewportTransform) => {
      cancelAnimation();
      setLeftTransform(t);
    },
    [cancelAnimation],
  );

  const handleRightTransformChange = useCallback(
    (t: ViewportTransform) => {
      cancelAnimation();
      setRightTransform(t);
    },
    [cancelAnimation],
  );

  const handleTogglePixelLockAtCoord = useCallback((coord: ImageCoordinate | null) => {
    if (coord) {
      setCursorCoord(coord);
      setIsPixelLocked((v) => !v);
    }
  }, []);

  const handleToolModeChange = useCallback((nextTool: CanvasToolMode) => {
    setToolMode(nextTool);
    setActiveMeasurePoints([]);
  }, []);

  const handleViewportClick = useCallback(
    (coord: ImageCoordinate) => {
      if (isAnchorSnapActive) {
        if (!anchorSnapLeft) {
          setAnchorSnapLeft(coord);
          return;
        }
        const next = computeAnchorSnapOffset(anchorSnapLeft, coord, rightAlignment);
        setRightAlignment(next);
        setIsAnchorSnapActive(false);
        setAnchorSnapLeft(null);
        showToast(`Anchor snapped (ΔX: ${next.x}px, ΔY: ${next.y}px)`, 'success');
        return;
      }

      if (toolMode === 'ruler') {
        if (activeMeasurePoints.length === 0) {
          setActiveMeasurePoints([coord]);
          return;
        }
        const measured = computeRulerMeasurement(activeMeasurePoints[0], coord);
        setActiveMeasurePoints([]);
        if (measured) {
          setRulers((prev) => [...prev, measured]);
          showToast(
            `Ruler: ${measured.distancePx.toFixed(1)} px (ΔX:${Math.round(measured.dx)}, ΔY:${Math.round(measured.dy)})`,
            'success',
          );
        }
        return;
      }

      if (toolMode === 'protractor') {
        if (activeMeasurePoints.length < 2) {
          setActiveMeasurePoints((prev) => [...prev, coord]);
          return;
        }
        const angle = computeProtractorMeasurement(
          activeMeasurePoints[0],
          activeMeasurePoints[1],
          coord,
        );
        setActiveMeasurePoints([]);
        if (angle) {
          setProtractors((prev) => [...prev, angle]);
          showToast(`Angle: ${angle.angleDeg.toFixed(1)}°`, 'success');
        }
        return;
      }

      if (toolMode === 'pin') {
        const pin = createReviewPin(reviewPins, coord, '');
        if (pin) {
          setReviewPins((prev) => [...prev, pin]);
          setActivePinId(pin.id);
          setActiveTab('pro-mode');
          setIsSidebarOpen(true);
          showToast(`Dropped Pin #${pin.index} at (${pin.x}, ${pin.y})`, 'success');
        }
      }
    },
    [
      activeMeasurePoints,
      anchorSnapLeft,
      isAnchorSnapActive,
      reviewPins,
      rightAlignment,
      showToast,
      toolMode,
    ],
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
    rightMinZoom,
    leftBounds,
    rightBounds,
    fitTransform: currentModeFitTransform,
    rightFitTransform: rightModeFitTransform,
    isPixelLocked,
    rightInsetPx: 0,
    onLeftTransformChange: handleLeftTransformChange,
    onRightTransformChange: handleRightTransformChange,
    onCursorImageCoordChange: setCursorCoord,
    onTogglePixelLock: handleTogglePixelLockAtCoord,
    onViewportClick: handleViewportClick,
  });

  const { zoomByFactor, zoomToActual } = viewportInteraction;

  const handleUploadFile = useCallback(
    async (file: File, slot: ImageSlotId) => {
      const gen = ++slotGenerationRef.current[slot];
      try {
        const asset = await loadImageAssetFromFile(file, slot);
        if (isUnmountedRef.current || slotGenerationRef.current[slot] !== gen) {
          disposeImageAsset(asset);
          return;
        }

        if (slot === 'left') {
          disposeImageAsset(leftImageRef.current);
          leftImageRef.current = asset;
          setLeftImage(asset);
        } else {
          disposeImageAsset(rightImageRef.current);
          rightImageRef.current = asset;
          setRightImage(asset);
        }

        const nextLeft = leftImageRef.current;
        const nextRight = rightImageRef.current;

        const hasMismatch = Boolean(
          nextLeft &&
            nextRight &&
            (nextLeft.width !== nextRight.width || nextLeft.height !== nextRight.height),
        );

        setPoseError(null);
        setFaceLeft(null);
        setFaceRight(null);
        setHandLeft(null);
        setHandRight(null);
        setIsSidebarOpen(true);
        setIsAutoAligned(hasMismatch);
        setRightAlignment({ ...IDENTITY_ALIGNMENT });
        setIsAnchorSnapActive(false);
        setAnchorSnapLeft(null);
        setActiveBodyPart(null);
        setActiveSampleRegionId(null);
        fitToViewportImmediate(nextLeft, nextRight, hasMismatch, modeRef.current);
        setIsAlignModalOpen(hasMismatch);

        showToast(`${slot === 'left' ? 'Before' : 'After'}: ${file.name}`, 'success');
        void runPoseDetectionForAssets(nextLeft, nextRight);
      } catch (error) {
        if (isUnmountedRef.current || slotGenerationRef.current[slot] !== gen) return;
        const message = error instanceof Error ? error.message : 'Failed to load image.';
        logger.warn('Image upload failed', { slot, message });
        showToast(message, 'error');
      }
    },
    [fitToViewportImmediate, runPoseDetectionForAssets, showToast],
  );

  const loadBatchPairIntoViewport = useCallback(
    async (leftFile: File, rightFile: File) => {
      const genL = ++slotGenerationRef.current.left;
      const genR = ++slotGenerationRef.current.right;
      try {
        const [assetL, assetR] = await Promise.all([
          loadImageAssetFromFile(leftFile, 'left'),
          loadImageAssetFromFile(rightFile, 'right'),
        ]);
        if (
          isUnmountedRef.current ||
          slotGenerationRef.current.left !== genL ||
          slotGenerationRef.current.right !== genR
        ) {
          disposeImageAsset(assetL);
          disposeImageAsset(assetR);
          return;
        }
        disposeImageAsset(leftImageRef.current);
        disposeImageAsset(rightImageRef.current);
        leftImageRef.current = assetL;
        rightImageRef.current = assetR;
        setLeftImage(assetL);
        setRightImage(assetR);
        const hasMismatch = assetL.width !== assetR.width || assetL.height !== assetR.height;
        setPoseError(null);
        setFaceLeft(null);
        setFaceRight(null);
        setHandLeft(null);
        setHandRight(null);
        setIsSidebarOpen(true);
        setIsAutoAligned(hasMismatch);
        setRightAlignment({ ...IDENTITY_ALIGNMENT });
        setIsAnchorSnapActive(false);
        setAnchorSnapLeft(null);
        setActiveBodyPart(null);
        setActiveSampleRegionId(null);
        fitToViewportImmediate(assetL, assetR, hasMismatch, modeRef.current);
        void runPoseDetectionForAssets(assetL, assetR);
      } catch (error) {
        if (isUnmountedRef.current) return;
        const message = error instanceof Error ? error.message : 'Failed to load batch pair.';
        logger.warn('Batch pair load failed', { message });
        showToast(message, 'error');
      }
    },
    [fitToViewportImmediate, runPoseDetectionForAssets, showToast],
  );

  const handleUploadBatchFiles = useCallback(
    (files: File[]) => {
      const rawPairs = pairBatchImageFiles(files);
      if (rawPairs.length === 0) {
        showToast('Need at least 2 supported image files to form a batch pair.', 'error');
        return;
      }

      const runId = ++batchRunIdRef.current;
      const initialItems: BatchPairItem[] = rawPairs.map((pair) => ({
        ...pair,
        status: 'pending',
        changedPercent: null,
        ssim: null,
        passed: null,
      }));
      setBatchQueue(initialItems);
      setActiveBatchIndex(0);
      showToast(`Queued ${initialItems.length} batch pair${initialItems.length === 1 ? '' : 's'}`, 'success');
      void loadBatchPairIntoViewport(initialItems[0].leftFile, initialItems[0].rightFile);

      // Background pass/fail evaluation across queued pairs
      void (async () => {
        for (const item of initialItems) {
          if (isUnmountedRef.current || batchRunIdRef.current !== runId) return;
          try {
            const [a, b] = await Promise.all([
              loadImageAssetFromFile(item.leftFile, 'left'),
              loadImageAssetFromFile(item.rightFile, 'right'),
            ]);
            try {
              const refW = Math.max(a.width, b.width);
              const refH = Math.max(a.height, b.height);
              const bufA = extractAlignedPixelBuffer(a, refW, refH);
              const bufB = extractAlignedPixelBuffer(b, refW, refH);
              const diff = computePixelDiff(bufA, bufB, {
                thresholdPercent,
                amplificationPercent,
                opacityPercent: 100,
                mode: 'mask',
                metric: diffMetric,
                ignoreAntiAliasing,
                sampleRadiusPx: 1,
              });
              if (isUnmountedRef.current || batchRunIdRef.current !== runId) return;
              const passed = evaluateBatchPassFail(diff.stats.changedPercent, passThresholdPercent);
              setBatchQueue((prev) =>
                prev.map((row) =>
                  row.id === item.id
                    ? {
                        ...row,
                        status: 'ready',
                        changedPercent: diff.stats.changedPercent,
                        ssim: diff.stats.ssim,
                        passed,
                      }
                    : row,
                ),
              );
            } finally {
              disposeImageAsset(a);
              disposeImageAsset(b);
            }
          } catch {
            if (isUnmountedRef.current || batchRunIdRef.current !== runId) return;
            setBatchQueue((prev) =>
              prev.map((row) => (row.id === item.id ? { ...row, status: 'error' } : row)),
            );
          }
        }
      })();
    },
    [
      amplificationPercent,
      diffMetric,
      ignoreAntiAliasing,
      loadBatchPairIntoViewport,
      passThresholdPercent,
      showToast,
      thresholdPercent,
    ],
  );

  const handleSelectBatchPair = useCallback(
    (index: number) => {
      const target = batchQueue[index];
      if (!target) return;
      setActiveBatchIndex(index);
      void loadBatchPairIntoViewport(target.leftFile, target.rightFile);
    },
    [batchQueue, loadBatchPairIntoViewport],
  );

  const handleStepBatchPair = useCallback(
    (direction: -1 | 1) => {
      if (batchQueue.length === 0) return;
      const nextIdx = stepBatchIndex(activeBatchIndex, batchQueue.length, direction);
      handleSelectBatchPair(nextIdx);
    },
    [activeBatchIndex, batchQueue.length, handleSelectBatchPair],
  );

  const handleClearBatchQueue = useCallback(() => {
    batchRunIdRef.current += 1;
    setBatchQueue([]);
    setActiveBatchIndex(0);
  }, []);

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
          const slot: ImageSlotId = !leftImageRef.current ? 'left' : 'right';
          showToast(slot === 'left' ? 'Pasting to Before...' : 'Pasting to After...');
          void handleUploadFile(file, slot);
          break;
        }
      }
    };

    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [handleUploadFile, showToast]);

  const handleLoadSamplePair = useCallback(async () => {
    if (isLoadingSampleRef.current) return;
    isLoadingSampleRef.current = true;
    setIsLoadingSample(true);
    const genL = ++slotGenerationRef.current.left;
    const genR = ++slotGenerationRef.current.right;
    try {
      const { left, right } = await createLocalSamplePair();
      if (
        isUnmountedRef.current ||
        slotGenerationRef.current.left !== genL ||
        slotGenerationRef.current.right !== genR
      ) {
        disposeImageAsset(left);
        disposeImageAsset(right);
        return;
      }
      disposeImageAsset(leftImageRef.current);
      disposeImageAsset(rightImageRef.current);
      leftImageRef.current = left;
      rightImageRef.current = right;
      setLeftImage(left);
      setRightImage(right);
      setPoseError(null);
      setFaceLeft(null);
      setFaceRight(null);
      setHandLeft(null);
      setHandRight(null);
      setIsAlignModalOpen(false);
      setIsAutoAligned(false);
      setRightAlignment({ ...IDENTITY_ALIGNMENT });
      setIsAnchorSnapActive(false);
      setAnchorSnapLeft(null);
      setActiveBodyPart(null);
      setActiveSampleRegionId(null);
      setActiveTab('sample-range');
      setIsSidebarOpen(true);
      fitToViewportImmediate(left, right, false, modeRef.current);
      showToast('Sample pair loaded', 'success');
      void runPoseDetectionForAssets(left, right);
    } catch (error) {
      if (isUnmountedRef.current) return;
      const message = error instanceof Error ? error.message : 'Failed to generate sample pair.';
      logger.warn('Sample pair error', { message });
      showToast(message, 'error');
    } finally {
      isLoadingSampleRef.current = false;
      if (!isUnmountedRef.current) {
        setIsLoadingSample(false);
      }
    }
  }, [fitToViewportImmediate, runPoseDetectionForAssets, showToast]);

  const handleConfirmAlign = useCallback(() => {
    const currLeft = leftImageRef.current;
    const currRight = rightImageRef.current;
    if (!currLeft || !currRight) {
      setIsAlignModalOpen(false);
      return;
    }
    setIsAutoAligned(true);
    fitToViewportImmediate(currLeft, currRight, true, modeRef.current);
    setIsAlignModalOpen(false);
    showToast('Images auto-aligned', 'success');
  }, [fitToViewportImmediate, showToast]);

  const handleKeepOriginalAlign = useCallback(() => {
    setIsAutoAligned(false);
    fitToViewportImmediate(leftImageRef.current, rightImageRef.current, false, modeRef.current);
    setIsAlignModalOpen(false);
  }, [fitToViewportImmediate]);

  const handleAutoAlignCrossCorrelation = useCallback(() => {
    const currLeft = leftImageRef.current;
    const currRight = rightImageRef.current;
    if (!currLeft || !currRight) return;

    const needsFit =
      currLeft.width !== currRight.width || currLeft.height !== currRight.height;
    const refW = needsFit ? Math.max(currLeft.width, currRight.width) : currLeft.width;
    const refH = needsFit ? Math.max(currLeft.height, currRight.height) : currLeft.height;
    if (needsFit && !isAutoAligned) {
      setIsAutoAligned(true);
      fitToViewportImmediate(currLeft, currRight, true, modeRef.current);
    }

    const leftBuf = needsFit
      ? extractAlignedPixelBuffer(currLeft, refW, refH)
      : { width: currLeft.width, height: currLeft.height, data: currLeft.imageData.data };
    const rightBuf = needsFit
      ? extractAlignedPixelBuffer(currRight, refW, refH)
      : { width: currRight.width, height: currRight.height, data: currRight.imageData.data };

    const result = computeCrossCorrelationAlignment(leftBuf, rightBuf);
    setRightAlignment(result.alignment);
    setIsAlignModalOpen(false);
    setIsAnchorSnapActive(false);
    setAnchorSnapLeft(null);
    showToast(
      `Auto-aligned (ΔX: ${result.alignment.x}px, ΔY: ${result.alignment.y}px, ${Math.round(result.confidence * 100)}% conf)`,
      'success',
    );
  }, [fitToViewportImmediate, isAutoAligned, showToast]);

  const handleAutoAlignPoseGuided = useCallback(() => {
    const currLeft = leftImageRef.current;
    const currRight = rightImageRef.current;
    const currPoseL = poseLeftRef.current;
    const currPoseR = poseRightRef.current;
    if (!currLeft || !currRight || !currPoseL || !currPoseR) {
      showToast('Pose landmarks on both images are required for pose-guided alignment.', 'error');
      return;
    }

    const needsFit =
      currLeft.width !== currRight.width || currLeft.height !== currRight.height;
    const refW = needsFit ? Math.max(currLeft.width, currRight.width) : currLeft.width;
    const refH = needsFit ? Math.max(currLeft.height, currRight.height) : currLeft.height;
    if (needsFit && !isAutoAligned) {
      setIsAutoAligned(true);
      fitToViewportImmediate(currLeft, currRight, true, modeRef.current);
    }

    const result = computePoseGuidedAlignment(refW, refH, currPoseL, currPoseR);
    if (!result) {
      showToast('Not enough visible matching pose landmarks to align.', 'error');
      return;
    }

    setRightAlignment(result.alignment);
    setIsAlignModalOpen(false);
    setIsAnchorSnapActive(false);
    setAnchorSnapLeft(null);
    showToast(
      `Pose-aligned (ΔX:${result.alignment.x} ΔY:${result.alignment.y} ${result.alignment.rotationDeg}° ${Math.round(result.alignment.scale * 100)}%)`,
      'success',
    );
  }, [fitToViewportImmediate, isAutoAligned, showToast]);

  const handleStartAnchorSnap = useCallback(() => {
    setIsAlignModalOpen(false);
    setAnchorSnapLeft(null);
    setIsAnchorSnapActive(true);
  }, []);

  const handleToggleAnchorSnap = useCallback(() => {
    setIsAnchorSnapActive((prev) => {
      if (prev) {
        setAnchorSnapLeft(null);
        return false;
      }
      setAnchorSnapLeft(null);
      return true;
    });
  }, []);

  const handleSwapImages = useCallback(() => {
    const prevLeft = leftImageRef.current;
    const prevRight = rightImageRef.current;
    if (!prevLeft && !prevRight) return;

    slotGenerationRef.current.left += 1;
    slotGenerationRef.current.right += 1;
    detectionRunIdRef.current += 1;

    const nextLeft = prevRight ? { ...prevRight, id: 'left' as const } : null;
    const nextRight = prevLeft ? { ...prevLeft, id: 'right' as const } : null;
    leftImageRef.current = nextLeft;
    rightImageRef.current = nextRight;
    setLeftImage(nextLeft);
    setRightImage(nextRight);

    const prevPoseL = poseLeftRef.current;
    const prevPoseR = poseRightRef.current;
    const nextPoseL = prevPoseR ? { ...prevPoseR, slot: 'left' as const } : null;
    const nextPoseR = prevPoseL ? { ...prevPoseL, slot: 'right' as const } : null;
    poseLeftRef.current = nextPoseL;
    poseRightRef.current = nextPoseR;
    setPoseLeft(nextPoseL);
    setPoseRight(nextPoseR);
    const prevFaceL = faceLeft;
    const prevFaceR = faceRight;
    setFaceLeft(prevFaceR ? { ...prevFaceR, slot: 'left' as const } : null);
    setFaceRight(prevFaceL ? { ...prevFaceL, slot: 'right' as const } : null);
    const prevHandL = handLeft;
    const prevHandR = handRight;
    setHandLeft(prevHandR ? { ...prevHandR, slot: 'left' as const } : null);
    setHandRight(prevHandL ? { ...prevHandL, slot: 'right' as const } : null);

    if (!syncZoomRef.current) {
      const prevLT = leftTransformRef.current;
      const prevRT = rightTransformRef.current;
      setLeftTransform(prevRT);
      setRightTransform(prevLT);
    }

    setRightAlignment((prev) =>
      normalizeAlignment({
        x: -prev.x,
        y: -prev.y,
        rotationDeg: -prev.rotationDeg,
        scale: prev.scale > 0 ? Math.round((1 / prev.scale) * 1000) / 1000 : 1,
      }),
    );
    showToast('Swapped Before & After', 'info');
  }, [faceLeft, faceRight, handLeft, handRight, showToast]);

  const handleClearSlot = useCallback(
    (slot: ImageSlotId) => {
      slotGenerationRef.current[slot] += 1;
      const wasDetecting = poseStatus === 'initializing' || poseStatus === 'detecting';
      detectionRunIdRef.current += 1;
      cancelAnimation();
      setIsAlignModalOpen(false);
      setIsAutoAligned(false);
      setRightAlignment({ ...IDENTITY_ALIGNMENT });
      setIsAnchorSnapActive(false);
      setAnchorSnapLeft(null);
      setActiveBodyPart(null);
      setActiveSampleRegionId(null);
      setPoseError(null);

      if (slot === 'left') {
        disposeImageAsset(leftImageRef.current);
        leftImageRef.current = null;
        setLeftImage(null);
        setPoseLeft(null);
        poseLeftRef.current = null;
        setFaceLeft(null);
        setHandLeft(null);
      } else {
        disposeImageAsset(rightImageRef.current);
        rightImageRef.current = null;
        setRightImage(null);
        setPoseRight(null);
        poseRightRef.current = null;
        setFaceRight(null);
        setHandRight(null);
      }

      const remainingLeft = leftImageRef.current;
      const remainingRight = rightImageRef.current;

      if (!remainingLeft && !remainingRight) {
        setIsSidebarOpen(false);
        setIsLoupeEnabled(false);
        setPoseStatus('idle');
        setLeftTransform({ zoom: 1, panX: 0, panY: 0 });
        setRightTransform({ zoom: 1, panX: 0, panY: 0 });
        setCursorCoord(null);
        setIsPixelLocked(false);
      } else {
        fitToViewportImmediate(remainingLeft, remainingRight, false, modeRef.current);
        if (wasDetecting) {
          void runPoseDetectionForAssets(remainingLeft, remainingRight);
        }
      }

      showToast(slot === 'left' ? 'Cleared Before' : 'Cleared After', 'info');
    },
    [cancelAnimation, fitToViewportImmediate, poseStatus, runPoseDetectionForAssets, showToast],
  );

  const handleClearImages = useCallback(() => {
    slotGenerationRef.current.left += 1;
    slotGenerationRef.current.right += 1;
    detectionRunIdRef.current += 1;
    cancelAnimation();
    disposeImageAsset(leftImageRef.current);
    disposeImageAsset(rightImageRef.current);
    leftImageRef.current = null;
    rightImageRef.current = null;
    poseLeftRef.current = null;
    poseRightRef.current = null;
    setLeftImage(null);
    setRightImage(null);
    setPoseLeft(null);
    setPoseRight(null);
    setFaceLeft(null);
    setFaceRight(null);
    setHandLeft(null);
    setHandRight(null);
    setShowSilhouetteOverlay(false);
    batchRunIdRef.current += 1;
    setBatchQueue([]);
    setActiveBatchIndex(0);
    setToolMode('inspect');
    setRulers([]);
    setProtractors([]);
    setActiveMeasurePoints([]);
    setReviewPins([]);
    setActivePinId(null);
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
    setRightAlignment({ ...IDENTITY_ALIGNMENT });
    setIsAnchorSnapActive(false);
    setAnchorSnapLeft(null);
    showToast('Cleared images', 'info');
  }, [cancelAnimation, showToast]);

  const alignedPixelBuffers = useMemo(() => {
    if (!leftImage && !rightImage) return { left: null, right: null };
    const hasAlignment = !isIdentityAlignment(rightAlignment);
    if ((isAutoAligned || hasAlignment) && leftImage && rightImage && referenceDimensions) {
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
          rightAlignment,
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
  }, [isAutoAligned, leftImage, referenceDimensions, rightAlignment, rightImage]);

  const [computedDiff, setComputedDiff] = useState<{
    stats: DiffSummaryStats;
    canvas: HTMLCanvasElement;
    pairKey: string;
  } | null>(null);
  const [computedInvert, setComputedInvert] = useState<{
    stats: DiffSummaryStats;
    canvas: HTMLCanvasElement;
    pairKey: string;
  } | null>(null);
  const [baseSampleRegions, setBaseSampleRegions] = useState<
    Array<{
      region: DiffSampleRegion;
      refW: number;
      refH: number;
      leftPreviewUrl: string;
      rightPreviewUrl: string;
    }>
  >([]);

  const [histograms, setHistograms] = useState<HistogramComparison | null>(null);

  const imagePairKey = useMemo(
    () => `${leftImage?.objectUrl ?? ''}|${rightImage?.objectUrl ?? ''}`,
    [leftImage?.objectUrl, rightImage?.objectUrl],
  );

  const silhouetteStats = useMemo(
    () => computeSilhouetteIoU(poseLeft?.segmentationMask, poseRight?.segmentationMask),
    [poseLeft?.segmentationMask, poseRight?.segmentationMask],
  );

  const silhouetteCanvas = useMemo(() => {
    if (!showSilhouetteOverlay || !poseLeft?.segmentationMask || !poseRight?.segmentationMask) {
      return null;
    }
    const overlay = buildSilhouetteContourOverlay(
      poseLeft.segmentationMask,
      poseRight.segmentationMask,
      {
        growthRgba: [52, 211, 153, 185],
        shrinkageRgba: [248, 113, 113, 185],
      },
    );
    if (!overlay) return null;
    return diffBufferToCanvas({
      width: overlay.width,
      height: overlay.height,
      data: overlay.data,
      stats: {
        totalPixels: 0,
        changedPixels: 0,
        changedPercent: 0,
        meanDeltaPercent: 0,
        maxDeltaPercent: 0,
        ssim: 1,
      },
    });
  }, [poseLeft?.segmentationMask, poseRight?.segmentationMask, showSilhouetteOverlay]);

  const availableSubjectMask = useMemo<SubjectMaskBuffer | null>(() => {
    const leftBuf = alignedPixelBuffers.left;
    const rightBuf = alignedPixelBuffers.right;
    if (!leftBuf && !rightBuf) return null;
    const width = Math.max(leftBuf?.width ?? 0, rightBuf?.width ?? 0);
    const height = Math.max(leftBuf?.height ?? 0, rightBuf?.height ?? 0);
    if (width === 0 || height === 0) return null;

    // Prefer MediaPipe foreground segmentation mask when dimensions match or can be resampled
    const segL = poseLeft?.segmentationMask;
    const segR = poseRight?.segmentationMask;
    if (segL || segR) {
      const unionData = new Uint8Array(width * height);
      const mergeMask = (seg: typeof segL) => {
        if (!seg || seg.width <= 0 || seg.height <= 0) return;
        for (let y = 0; y < height; y += 1) {
          const sy = seg.height === height ? y : Math.min(seg.height - 1, Math.floor((y / height) * seg.height));
          for (let x = 0; x < width; x += 1) {
            const sx = seg.width === width ? x : Math.min(seg.width - 1, Math.floor((x / width) * seg.width));
            if (seg.data[sy * seg.width + sx] > 0) {
              unionData[y * width + x] = 1;
            }
          }
        }
      };
      mergeMask(segL);
      mergeMask(segR);
      return { width, height, data: unionData };
    }

    const poseMask = createSubjectMaskFromPoses(width, height, poseLeft, poseRight, 0.03);
    if (poseMask) return poseMask;

    // Fallback: detect transparent cutout PNGs by sampling alpha channel
    const probeBuf = leftBuf ?? rightBuf;
    if (probeBuf) {
      const data = probeBuf.data;
      const total = Math.floor(data.length / 4);
      const step = Math.max(1, Math.floor(total / 256));
      let hasTransparent = false;
      let hasOpaque = false;
      for (let p = 0; p < total; p += step) {
        const a = data[p * 4 + 3];
        if (a < 250) hasTransparent = true;
        if (a >= 16) hasOpaque = true;
        if (hasTransparent && hasOpaque) {
          return createSubjectMaskFromAlpha(probeBuf, 16);
        }
      }
    }
    return null;
  }, [alignedPixelBuffers.left, alignedPixelBuffers.right, poseLeft, poseRight]);

  const activeSubjectMask = useSubjectMask ? availableSubjectMask : null;

  useEffect(() => {
    const leftBuf = alignedPixelBuffers.left;
    const rightBuf = alignedPixelBuffers.right;
    if (!leftBuf && !rightBuf) {
      setHistograms(null);
      return;
    }

    if (leftBuf && rightBuf) {
      const controller = new AbortController();
      void getDiffWorker()
        .computeHistograms(leftBuf, rightBuf, activeSubjectMask, 64, 32, {
          signal: controller.signal,
        })
        .then((res) => {
          if (controller.signal.aborted || isUnmountedRef.current) return;
          setHistograms(res);
        })
        .catch((error: unknown) => {
          if (isDiffCancelledError(error)) return;
          logger.warn('Diff worker computeHistograms failed', {
            error: error instanceof Error ? error.message : String(error),
          });
        });
      return () => {
        controller.abort();
      };
    }

    setHistograms({
      left: computeChannelHistogram(leftBuf, activeSubjectMask),
      right: computeChannelHistogram(rightBuf, activeSubjectMask),
      waveform: computeWaveformScope(leftBuf, rightBuf, 64, 32, activeSubjectMask),
    });
  }, [activeSubjectMask, alignedPixelBuffers.left, alignedPixelBuffers.right, getDiffWorker]);

  useEffect(() => {
    const leftBuf = alignedPixelBuffers.left;
    const rightBuf = alignedPixelBuffers.right;
    if (!leftBuf || !rightBuf) {
      setComputedDiff(null);
      return;
    }

    setComputedDiff((prev) => (prev && prev.pairKey !== imagePairKey ? null : prev));

    const controller = new AbortController();
    void getDiffWorker()
      .computePixelDiff(
        leftBuf,
        rightBuf,
        {
          thresholdPercent,
          amplificationPercent,
          opacityPercent: 100,
          mode: diffMode,
          channel: diffChannel,
          metric: diffMetric,
          ignoreAntiAliasing,
          subjectMask: activeSubjectMask,
          sampleRadiusPx: 1,
        },
        { signal: controller.signal },
      )
      .then((buffer) => {
        if (controller.signal.aborted || isUnmountedRef.current) return;
        setComputedDiff({
          stats: buffer.stats,
          canvas: diffBufferToCanvas(buffer),
          pairKey: imagePairKey,
        });
      })
      .catch((error: unknown) => {
        if (isDiffCancelledError(error)) return;
        logger.warn('Diff worker computePixelDiff failed', {
          error: error instanceof Error ? error.message : String(error),
        });
      });

    return () => {
      controller.abort();
    };
  }, [
    activeSubjectMask,
    alignedPixelBuffers.left,
    alignedPixelBuffers.right,
    amplificationPercent,
    diffChannel,
    diffMetric,
    diffMode,
    getDiffWorker,
    ignoreAntiAliasing,
    imagePairKey,
    thresholdPercent,
  ]);

  useEffect(() => {
    const leftBuf = alignedPixelBuffers.left;
    const rightBuf = alignedPixelBuffers.right;
    if (mode !== 'invert' || !leftBuf || !rightBuf) {
      setComputedInvert(null);
      return;
    }

    setComputedInvert((prev) => (prev && prev.pairKey !== imagePairKey ? null : prev));

    const controller = new AbortController();
    void getDiffWorker()
      .computeDirectionalInvertDiff(
        leftBuf,
        rightBuf,
        thresholdPercent,
        amplificationPercent,
        diffChannel,
        { signal: controller.signal },
        activeSubjectMask,
      )
      .then((buffer) => {
        if (controller.signal.aborted || isUnmountedRef.current) return;
        setComputedInvert({
          stats: buffer.stats,
          canvas: diffBufferToCanvas(buffer),
          pairKey: imagePairKey,
        });
      })
      .catch((error: unknown) => {
        if (isDiffCancelledError(error)) return;
        logger.warn('Diff worker computeDirectionalInvertDiff failed', {
          error: error instanceof Error ? error.message : String(error),
        });
      });

    return () => {
      controller.abort();
    };
  }, [
    activeSubjectMask,
    alignedPixelBuffers.left,
    alignedPixelBuffers.right,
    amplificationPercent,
    diffChannel,
    getDiffWorker,
    imagePairKey,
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
    if (!leftImage || !poseLeft) return {};
    const urls: Partial<Record<BodyPartId, string>> = {};
    for (const [partId, region] of Object.entries(poseLeft.regions)) {
      if (!region) continue;
      urls[partId as BodyPartId] = extractRegionPreviewDataUrl(leftImage, region.boundingBox);
    }
    return urls;
  }, [leftImage, poseLeft]);

  const bodyPartRightPreviewUrls = useMemo(() => {
    if (!rightImage || !poseRight) return {};
    const urls: Partial<Record<BodyPartId, string>> = {};
    for (const [partId, region] of Object.entries(poseRight.regions)) {
      if (!region) continue;
      urls[partId as BodyPartId] = extractRegionPreviewDataUrl(rightImage, region.boundingBox);
    }
    return urls;
  }, [poseRight, rightImage]);

  // Extract clustered diff patches & thumbnails in the diff worker (independent of mode/viewport resize)
  useEffect(() => {
    const leftBuf = alignedPixelBuffers.left;
    const rightBuf = alignedPixelBuffers.right;
    if (!leftImage || !rightImage || !leftBuf || !rightBuf) {
      setBaseSampleRegions([]);
      return;
    }

    const effectiveThreshold = Math.max(thresholdPercent, sampleSizeToThresholdBoost(sampleRangeSize));
    const refW = leftBuf.width;
    const refH = leftBuf.height;
    const controller = new AbortController();

    void getDiffWorker()
      .extractDiffSampleRegions(leftBuf, rightBuf, effectiveThreshold, 12, {
        signal: controller.signal,
      })
      .then((regions) => {
        if (controller.signal.aborted || isUnmountedRef.current) return;
        setBaseSampleRegions(
          regions.map((region) => ({
            region,
            refW,
            refH,
            leftPreviewUrl: extractRegionPreviewDataUrl(leftImage, region.boundingBox, 160),
            rightPreviewUrl: extractRegionPreviewDataUrl(rightImage, region.boundingBox, 160),
          })),
        );
      })
      .catch((error: unknown) => {
        if (isDiffCancelledError(error)) return;
        logger.warn('Diff worker extractDiffSampleRegions failed', {
          error: error instanceof Error ? error.message : String(error),
        });
      });

    return () => {
      controller.abort();
    };
  }, [
    alignedPixelBuffers.left,
    alignedPixelBuffers.right,
    getDiffWorker,
    leftImage,
    rightImage,
    sampleRangeSize,
    thresholdPercent,
  ]);

  const sampleRegionItems: SampleRegionPreviewItem[] = useMemo(() => {
    if (baseSampleRegions.length === 0) return [];
    const paneW = mode === 'side-by-side' && !isStackedSide ? viewportSize.width * 0.5 : viewportSize.width;
    const paneH = mode === 'side-by-side' && isStackedSide ? viewportSize.height * 0.5 : viewportSize.height;

    return baseSampleRegions.map(({ region, refW, refH, leftPreviewUrl, rightPreviewUrl }) => {
      const target = frameNormalizedBounds(region.boundingBox, refW, refH, {
        width: Math.max(1, paneW),
        height: Math.max(1, paneH),
      });
      return {
        region,
        zoomPercent: Math.round(target.zoom * 100),
        leftPreviewUrl,
        rightPreviewUrl,
      };
    });
  }, [baseSampleRegions, isStackedSide, mode, viewportSize.height, viewportSize.width]);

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
      const currentLeft = leftTransformRef.current;
      const isNearFit = Math.abs(currentLeft.zoom - fit.zoom) < 0.08;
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
        animateTransformsTo(zoomAtPoint(currentLeft, Math.max(2, fit.zoom * 2.5), anchorX, anchorY));
      } else {
        animateTransformsTo(fit);
      }
    },
    [animateTransformsTo, computeModeFitTransform, isStackedSide, mode, referenceDimensions],
  );

  const isProModeVisible = isSidebarOpen && activeTab === 'pro-mode';

  const pixelSample = useMemo(() => {
    if (!isProModeVisible || !cursorCoord || (!alignedPixelBuffers.left && !alignedPixelBuffers.right)) {
      return null;
    }
    return samplePixelPair(
      alignedPixelBuffers.left,
      alignedPixelBuffers.right,
      cursorCoord.x,
      cursorCoord.y,
      sizePresetToRadiusPx(pixelSampleSize),
    );
  }, [alignedPixelBuffers.left, alignedPixelBuffers.right, cursorCoord, isProModeVisible, pixelSampleSize]);

  const downloadBlob = useCallback((blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    const timerId = window.setTimeout(() => {
      URL.revokeObjectURL(url);
      exportRevokeTimersRef.current.delete(timerId);
    }, 1000);
    exportRevokeTimersRef.current.add(timerId);
  }, []);

  const downloadCanvasPng = useCallback(
    (canvas: HTMLCanvasElement, filename: string, successLabel: string) => {
      try {
        canvas.toBlob((blob) => {
          if (isUnmountedRef.current) return;
          if (!blob) {
            showToast('Unable to encode PNG image.', 'error');
            return;
          }
          downloadBlob(blob, filename);
          showToast(successLabel, 'success');
        }, 'image/png');
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to export PNG.';
        logger.warn('PNG export failed', { message });
        showToast(message, 'error');
      }
    },
    [downloadBlob, showToast],
  );

  const handleExportDiffPng = useCallback(() => {
    if (!computedDiff) return;
    downloadCanvasPng(computedDiff.canvas, `seamly-diff-${Date.now()}.png`, 'Exported Diff PNG');
  }, [computedDiff, downloadCanvasPng]);

  const buildCompositeCanvas = useCallback((): HTMLCanvasElement | null => {
    const container = viewportContainerRef.current;
    if (!container || !hasAnyImage) return null;
    const palette = paletteRef.current ?? resolveCanvasPalette(container);
    paletteRef.current = palette;
    return renderCompositeExportCanvas({
      viewportWidth: viewportSize.width,
      viewportHeight: viewportSize.height,
      leftImage,
      rightImage,
      isAutoAligned,
      crispPixelGrid: false,
      isStackedSide,
      splitOrientation,
      rightOffset: rightAlignment,
      transform: leftTransformRef.current,
      rightTransform: rightTransformRef.current,
      mode,
      splitRatio,
      fadeAlpha: isPeekingBefore ? 0 : fadeAlpha,
      flickerShowRight: isPeekingBefore ? false : flickerShowRight,
      diffCanvas: computedDiff?.canvas ?? null,
      invertCanvas: computedInvert?.canvas ?? null,
      soloDiff,
      diffOpacity: diffOpacityPercent / 100,
      showPoseOverlay,
      visionMode,
      poseLeft,
      poseRight,
      faceLeft,
      faceRight,
      handLeft,
      handRight,
      silhouetteCanvas,
      showSilhouetteOverlay,
      rulers,
      protractors,
      reviewPins,
      activePinId,
      activeBodyPart,
      palette,
      dividerColor: dividerTheme === 'white' ? palette.dividerWhite : palette.dividerBlack,
    });
  }, [
    activeBodyPart,
    activePinId,
    computedDiff?.canvas,
    computedInvert?.canvas,
    diffOpacityPercent,
    dividerTheme,
    faceLeft,
    faceRight,
    fadeAlpha,
    flickerShowRight,
    handLeft,
    handRight,
    hasAnyImage,
    isAutoAligned,
    isPeekingBefore,
    isStackedSide,
    leftImage,
    mode,
    poseLeft,
    poseRight,
    protractors,
    reviewPins,
    rightAlignment,
    rightImage,
    rulers,
    showPoseOverlay,
    showSilhouetteOverlay,
    silhouetteCanvas,
    soloDiff,
    splitOrientation,
    splitRatio,
    viewportSize.height,
    viewportSize.width,
    visionMode,
  ]);

  const handleExportCompositePng = useCallback(() => {
    try {
      const outCanvas = buildCompositeCanvas();
      if (!outCanvas) return;
      downloadCanvasPng(outCanvas, `seamly-${mode}-${Date.now()}.png`, 'Exported View PNG');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to render export view.';
      logger.warn('Composite PNG export failed', { message });
      showToast(message, 'error');
    }
  }, [buildCompositeCanvas, downloadCanvasPng, mode, showToast]);

  const handleExportQaReport = useCallback(() => {
    if (!hasAnyImage) return;
    try {
      const stamp = Date.now();
      const bundle = buildQaReportBundle({
        leftName: leftImage?.name ?? null,
        rightName: rightImage?.name ?? null,
        leftDimensions: leftImage
          ? { width: leftImage.originalWidth, height: leftImage.originalHeight }
          : null,
        rightDimensions: rightImage
          ? { width: rightImage.originalWidth, height: rightImage.originalHeight }
          : null,
        mode,
        diffMetric,
        diffStats: computedDiff?.stats ?? null,
        silhouetteStats,
        rightAlignment,
        bodyPartComparisons,
        rulers,
        protractors,
        pins: reviewPins,
      });

      downloadBlob(
        new Blob([bundle.markdown], { type: 'text/markdown;charset=utf-8' }),
        `seamly-qa-report-${stamp}.md`,
      );
      downloadBlob(
        new Blob([bundle.jsonText], { type: 'application/json;charset=utf-8' }),
        `seamly-qa-report-${stamp}.json`,
      );

      const annotatedCanvas = buildCompositeCanvas();
      if (annotatedCanvas) {
        downloadCanvasPng(
          annotatedCanvas,
          `seamly-qa-annotated-${stamp}.png`,
          'Exported QA Bundle (MD + JSON + PNG)',
        );
      } else {
        showToast('Exported QA Report (MD + JSON)', 'success');
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to export QA report.';
      logger.warn('QA report export failed', { message });
      showToast(message, 'error');
    }
  }, [
    bodyPartComparisons,
    buildCompositeCanvas,
    computedDiff?.stats,
    diffMetric,
    downloadBlob,
    downloadCanvasPng,
    hasAnyImage,
    leftImage,
    mode,
    protractors,
    reviewPins,
    rightAlignment,
    rightImage,
    rulers,
    showToast,
    silhouetteStats,
  ]);

  const handleSelectPin = useCallback(
    (pin: ReviewPin) => {
      setActivePinId(pin.id);
      const container = viewportContainerRef.current;
      if (!container || !referenceDimensions) return;
      const rect = container.getBoundingClientRect();
      const targetZoom = Math.max(leftTransformRef.current.zoom, 2);
      animateTransformsTo({
        zoom: targetZoom,
        panX: rect.width / 2 - pin.x * targetZoom,
        panY: rect.height / 2 - pin.y * targetZoom,
      });
    },
    [animateTransformsTo, referenceDimensions],
  );

  const allPresets = useMemo(
    () => [...BUILT_IN_PRESETS, ...customPresets],
    [customPresets],
  );

  const currentInspectionSettings = useMemo<InspectionSettings>(
    () => ({
      mode,
      dividerTheme,
      splitOrientation,
      diffMode,
      diffChannel,
      diffMetric,
      ignoreAntiAliasing,
      thresholdPercent,
      amplificationPercent,
      diffOpacityPercent,
      degreeThreshold,
      passThresholdPercent,
    }),
    [
      amplificationPercent,
      degreeThreshold,
      diffChannel,
      diffMetric,
      diffMode,
      diffOpacityPercent,
      dividerTheme,
      ignoreAntiAliasing,
      mode,
      passThresholdPercent,
      splitOrientation,
      thresholdPercent,
    ],
  );

  const handleApplyPreset = useCallback(
    (preset: NamedPreset) => {
      const s = preset.settings;
      setActivePresetId(preset.id);
      setDividerTheme(s.dividerTheme);
      setSplitOrientation(s.splitOrientation);
      setDiffMode(s.diffMode);
      setDiffChannel(s.diffChannel);
      setDiffMetric(s.diffMetric);
      setIgnoreAntiAliasing(s.ignoreAntiAliasing);
      setThresholdPercent(s.thresholdPercent);
      setAmplificationPercent(s.amplificationPercent);
      setDiffOpacityPercent(s.diffOpacityPercent);
      setDegreeThreshold(s.degreeThreshold);
      setPassThresholdPercent(s.passThresholdPercent);
      setBatchQueue((prev) =>
        prev.map((row) => ({
          ...row,
          passed:
            row.changedPercent !== null
              ? evaluateBatchPassFail(row.changedPercent, s.passThresholdPercent)
              : null,
        })),
      );
      switchMode(s.mode);
      showToast(`Preset: ${preset.name}`, 'success');
    },
    [showToast, switchMode],
  );

  const handleSavePreset = useCallback(
    (name: string) => {
      const next = saveCustomPreset(name, currentInspectionSettings);
      setCustomPresets(next);
      const newest = next[next.length - 1];
      if (newest) setActivePresetId(newest.id);
      showToast(`Saved preset "${name}"`, 'success');
    },
    [currentInspectionSettings, showToast],
  );

  const handleDeletePreset = useCallback(
    (id: string) => {
      setCustomPresets(deleteCustomPreset(id));
      if (activePresetId === id) setActivePresetId(null);
    },
    [activePresetId],
  );

  const handlePassThresholdChange = useCallback((value: number) => {
    setPassThresholdPercent(value);
    setBatchQueue((prev) =>
      prev.map((row) => ({
        ...row,
        passed:
          row.changedPercent !== null ? evaluateBatchPassFail(row.changedPercent, value) : null,
      })),
    );
  }, []);

  const handleCopyShareUrl = useCallback(async () => {
    try {
      const query = serializeSettingsToQuery(currentInspectionSettings);
      const shareUrl =
        typeof window !== 'undefined'
          ? `${window.location.origin}${window.location.pathname}?${query}`
          : `?${query}`;
      if (typeof window !== 'undefined' && window.history?.replaceState) {
        window.history.replaceState(null, '', `?${query}`);
      }
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        showToast('Copied shareable preset URL', 'success');
      } else {
        showToast('Updated URL params', 'info');
      }
    } catch {
      showToast('Unable to copy URL to clipboard', 'error');
    }
  }, [currentInspectionSettings, showToast]);

  const handleExportAnimation = useCallback(
    async (format: AnimatedExportFormat) => {
      const container = viewportContainerRef.current;
      if (!container || !hasBothImages || isExportingAnimation) return;

      const animMode: AnimatedExportMode =
        mode === 'split' || mode === 'fade' || mode === 'flicker' ? mode : 'split';
      const palette = paletteRef.current ?? resolveCanvasPalette(container);
      paletteRef.current = palette;
      const dividerColor =
        dividerTheme === 'white' ? palette.dividerWhite : palette.dividerBlack;

      setIsExportingAnimation(true);
      showToast(`Rendering ${animMode} ${format.toUpperCase()}...`);
      try {
        const res = await exportAnimatedComparison({
          width: viewportSize.width,
          height: viewportSize.height,
          mode: animMode,
          format,
          fps: format === 'gif' ? 10 : 20,
          durationSec: 2.0,
          renderFrame: (ctx, state, outW, outH) => {
            const scaleX = outW / Math.max(1, viewportSize.width);
            const scaleY = outH / Math.max(1, viewportSize.height);
            const frameCanvas = renderCompositeExportCanvas({
              viewportWidth: viewportSize.width,
              viewportHeight: viewportSize.height,
              leftImage,
              rightImage,
              isAutoAligned,
              crispPixelGrid: false,
              isStackedSide,
              splitOrientation,
              rightOffset: rightAlignment,
              transform: leftTransformRef.current,
              rightTransform: rightTransformRef.current,
              mode: animMode,
              splitRatio: state.splitRatio,
              fadeAlpha: state.fadeAlpha,
              flickerShowRight: state.flickerShowRight,
              diffCanvas: null,
              invertCanvas: null,
              soloDiff: false,
              diffOpacity: 1,
              showPoseOverlay,
              visionMode,
              poseLeft,
              poseRight,
              faceLeft,
              faceRight,
              handLeft,
              handRight,
              silhouetteCanvas,
              showSilhouetteOverlay,
              rulers,
              protractors,
              reviewPins,
              activePinId,
              activeBodyPart,
              palette,
              dividerColor,
            });
            ctx.save();
            ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
            ctx.drawImage(frameCanvas, 0, 0);
            ctx.restore();
          },
        });
        if (isUnmountedRef.current) return;
        downloadBlob(res.blob, `seamly-${animMode}-${Date.now()}.${res.extension}`);
        showToast(`Exported ${animMode} ${res.extension.toUpperCase()}`, 'success');
      } catch (error) {
        if (isUnmountedRef.current) return;
        const message = error instanceof Error ? error.message : 'Animated export failed.';
        logger.warn('Animated export failed', { format, message });
        showToast(message, 'error');
      } finally {
        if (!isUnmountedRef.current) {
          setIsExportingAnimation(false);
        }
      }
    },
    [
      activeBodyPart,
      activePinId,
      dividerTheme,
      downloadBlob,
      faceLeft,
      faceRight,
      handLeft,
      handRight,
      hasBothImages,
      isAutoAligned,
      isExportingAnimation,
      isStackedSide,
      leftImage,
      mode,
      poseLeft,
      poseRight,
      protractors,
      reviewPins,
      rightAlignment,
      rightImage,
      rulers,
      showPoseOverlay,
      showSilhouetteOverlay,
      showToast,
      silhouetteCanvas,
      splitOrientation,
      viewportSize.height,
      viewportSize.width,
      visionMode,
    ],
  );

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

  const handleToggleSidebar = useCallback(() => setIsSidebarOpen((v) => !v), []);
  const handleToggleSoloDiff = useCallback(() => setSoloDiff((v) => !v), []);
  const handleToggleAutoAlign = useCallback(() => setIsAutoAligned((v) => !v), []);
  const handleOpenAlignModal = useCallback(() => setIsAlignModalOpen(true), []);
  const handleTogglePixelLock = useCallback(() => setIsPixelLocked((v) => !v), []);
  const handleOpenShortcuts = useCallback(() => setIsShortcutsOpen(true), []);
  const handleToggleFadePlay = useCallback(() => setIsFadePlaying((v) => !v), []);
  const handleFadeAlphaChange = useCallback((alpha: number) => {
    setIsFadePlaying(false);
    setFadeAlpha(alpha);
  }, []);
  const handleToggleFlickerPlay = useCallback(() => setIsFlickerPlaying((v) => !v), []);
  const handleStepFlicker = useCallback(() => {
    setIsFlickerPlaying(false);
    setFlickerShowRight((v) => !v);
  }, []);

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
      onToggleSidebar: handleToggleSidebar,
      onToggleSyncZoom: () =>
        setSyncZoom((prev) => {
          const next = !prev;
          if (next) setRightTransform(syncRightFromLeft(leftTransformRef.current));
          showToast(next ? 'Zoom Synced' : 'Zoom Independent');
          return next;
        }),
      onTogglePixelLock: handleTogglePixelLock,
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
        if (isAnchorSnapActive) {
          setIsAnchorSnapActive(false);
          setAnchorSnapLeft(null);
        } else if (activeMeasurePoints.length > 0) {
          setActiveMeasurePoints([]);
        } else if (toolMode !== 'inspect') {
          batchRunIdRef.current += 1;
    setBatchQueue([]);
    setActiveBatchIndex(0);
    setToolMode('inspect');
        } else if (isPeekingBefore) setIsPeekingBefore(false);
        else if (isLoupeEnabled) setIsLoupeEnabled(false);
        else if (isPixelLocked) setIsPixelLocked(false);
      },
      onCenterSplit: () => setSplitRatio(DEFAULT_SPLIT_RATIO),
      onNudgeSplit: (delta: number) => setSplitRatio((r) => clampSplitRatio(r + delta)),
      onZoomIn: () => zoomByFactor(1.25),
      onZoomOut: () => zoomByFactor(0.8),
      onZoomActual: () => {
        if (referenceDimensions) {
          zoomToActual(referenceDimensions.width, referenceDimensions.height);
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
      onStepBatchPair: handleStepBatchPair,
      onToggleShortcutsDialog: () => setIsShortcutsOpen((v) => !v),
    }),
    [
      activeBodyPart,
      activeMeasurePoints.length,
      detectedPartIds,
      handleSelectBodyPart,
      handleStepBatchPair,
      handleTogglePixelLock,
      handleToggleSidebar,
      handleZoomFit,
      isAnchorSnapActive,
      isLoupeEnabled,
      isPeekingBefore,
      isPixelLocked,
      mode,
      referenceDimensions,
      showToast,
      switchMode,
      syncRightFromLeft,
      toolMode,
      zoomByFactor,
      zoomToActual,
    ],
  );

  useKeyboardShortcuts(shortcutHandlers);

  // Effective scene values honoring temporary "Peek Before"
  const effectiveMode: ComparisonMode = isPeekingBefore && mode !== 'side-by-side' ? 'fade' : mode;
  const effectiveFadeAlpha = isPeekingBefore ? 0 : fadeAlpha;
  const lockedPixelCoord = isPixelLocked ? cursorCoord : null;

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = viewportContainerRef.current;
    if (!canvas || !container) return;

    if (!paletteRef.current) {
      paletteRef.current = resolveCanvasPalette(container);
    }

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
        rightOffset: rightAlignment,
        anchorSnapLeft: isAnchorSnapActive ? anchorSnapLeft : null,
        lockedPixelCoord,
        transform: leftTransform,
        rightTransform,
        mode: effectiveMode,
        splitRatio,
        fadeAlpha: effectiveFadeAlpha,
        flickerShowRight,
        diffCanvas: computedDiff?.canvas ?? null,
        invertCanvas: computedInvert?.canvas ?? null,
        soloDiff,
        diffOpacity: diffOpacityPercent / 100,
        showPoseOverlay,
        visionMode,
        poseLeft,
        poseRight,
        faceLeft,
        faceRight,
        handLeft,
        handRight,
        silhouetteCanvas,
        showSilhouetteOverlay,
        rulers,
        protractors,
        activeMeasurePoints,
        cursorMeasurePoint: activeMeasurePoints.length > 0 ? cursorCoord : null,
        reviewPins,
        activePinId,
        activeBodyPart,
        palette: paletteRef.current ?? resolveCanvasPalette(container),
      });
    };

    render();
    const observer = new ResizeObserver(render);
    observer.observe(container);
    return () => observer.disconnect();
  }, [
    activeBodyPart,
    activeMeasurePoints,
    activePinId,
    anchorSnapLeft,
    computedDiff,
    computedInvert,
    cursorCoord,
    diffOpacityPercent,
    effectiveFadeAlpha,
    effectiveMode,
    faceLeft,
    faceRight,
    flickerShowRight,
    handLeft,
    handRight,
    isAnchorSnapActive,
    isAutoAligned,
    isStackedSide,
    leftImage,
    leftTransform,
    lockedPixelCoord,
    poseLeft,
    poseRight,
    protractors,
    reviewPins,
    rightAlignment,
    rightImage,
    rightTransform,
    rulers,
    showPoseOverlay,
    showSilhouetteOverlay,
    silhouetteCanvas,
    soloDiff,
    splitOrientation,
    splitRatio,
    syncZoom,
    visionMode,
  ]);

  const hasPoseData = Boolean(
    poseLeft ||
      poseRight ||
      faceLeft?.faces.length ||
      faceRight?.faces.length ||
      handLeft?.hands.length ||
      handRight?.hands.length,
  );
  const hasBothPoses = Boolean(
    poseLeft && poseRight && poseLeft.landmarks.length > 0 && poseRight.landmarks.length > 0,
  );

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
          onUploadBatchFiles={handleUploadBatchFiles}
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
            rightTransform={rightTransform}
            rightOffset={rightAlignment}
          />

          <BatchFilmstripBar
            items={batchQueue}
            activeIndex={activeBatchIndex}
            passThresholdPercent={passThresholdPercent}
            onSelectPair={handleSelectBatchPair}
            onStepPair={handleStepBatchPair}
            onAddFiles={() => batchInputRef.current?.click()}
            onClearQueue={handleClearBatchQueue}
          />

          <input
            ref={batchInputRef}
            type="file"
            multiple
            accept="image/*"
            className="hidden"
            aria-label="Select multiple Before and After images for batch queue"
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = '';
              if (files.length > 0) handleUploadBatchFiles(files);
            }}
          />

          {/* Interactive 2-Point Anchor Snap prompt banner */}
          {isAnchorSnapActive && (
            <div
              role="status"
              aria-live="polite"
              className={cn(
                'pointer-events-auto absolute left-1/2 z-40 flex -translate-x-1/2 items-center gap-2.5 rounded-full bg-panel/95 px-3.5 py-1.5 text-xs font-medium text-text-primary shadow-lg ring-1 ring-accent/40',
                batchQueue.length > 0 ? 'top-14 sm:top-16' : 'top-3 sm:top-4',
              )}
            >
              <span
                className={cn(
                  'size-2 shrink-0 rounded-full',
                  anchorSnapLeft ? 'bg-pose-b' : 'bg-pose-a',
                )}
                aria-hidden="true"
              />
              <span>
                {anchorSnapLeft
                  ? 'Step 2/2: Click matching anchor on After (B)'
                  : 'Step 1/2: Click anchor point on Before (A)'}
              </span>
              <button
                type="button"
                onClick={() => {
                  setIsAnchorSnapActive(false);
                  setAnchorSnapLeft(null);
                }}
                className="rounded-full bg-control-badge px-2 py-0.5 text-[11px] text-text-secondary transition-colors duration-150 hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
              >
                Cancel
              </button>
            </div>
          )}

          {/* Interactive measurement / pin mode banner */}
          {!isAnchorSnapActive && toolMode !== 'inspect' && hasAnyImage && (
            <div
              role="status"
              aria-live="polite"
              className={cn(
                'pointer-events-auto absolute left-1/2 z-40 flex -translate-x-1/2 items-center gap-2.5 rounded-full bg-panel/95 px-3.5 py-1.5 text-xs font-medium text-text-primary shadow-lg ring-1 ring-accent/40',
                batchQueue.length > 0 ? 'top-14 sm:top-16' : 'top-3 sm:top-4',
              )}
            >
              <span className="size-2 shrink-0 rounded-full bg-pose-a" aria-hidden="true" />
              <span>
                {toolMode === 'ruler'
                  ? activeMeasurePoints.length === 0
                    ? 'Ruler: Click start point'
                    : 'Ruler: Click end point'
                  : toolMode === 'protractor'
                    ? activeMeasurePoints.length === 0
                      ? 'Angle: Click ray 1 point (1/3)'
                      : activeMeasurePoints.length === 1
                        ? 'Angle: Click vertex (2/3)'
                        : 'Angle: Click ray 2 point (3/3)'
                    : `Pin: Click canvas to drop #${reviewPins.length + 1}`}
              </span>
              <button
                type="button"
                onClick={() => handleToolModeChange('inspect')}
                className="rounded-full bg-control-badge px-2 py-0.5 text-[11px] text-text-secondary transition-colors duration-150 hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
              >
                Done
              </button>
            </div>
          )}

          {/* Non-intrusive mode / load / error indicator chip */}
          {(toast || isPeekingBefore) && (
            <div
              role={toast?.tone === 'error' && !isPeekingBefore ? 'alert' : 'status'}
              aria-live={toast?.tone === 'error' && !isPeekingBefore ? 'assertive' : 'polite'}
              className={cn(
                'pointer-events-none absolute top-12 left-1/2 z-40 flex max-w-[min(90vw,28rem)] -translate-x-1/2 items-center gap-2 rounded-full bg-panel/95 px-3.5 py-1.5 text-xs font-medium shadow-md sm:top-14',
                !isPeekingBefore && toast?.tone === 'error'
                  ? 'text-status-danger ring-1 ring-inset ring-status-danger/40'
                  : 'text-text-primary',
              )}
            >
              {!isPeekingBefore && toast?.tone === 'success' && (
                <span className="size-1.5 shrink-0 rounded-full bg-status-success" aria-hidden="true" />
              )}
              {!isPeekingBefore && toast?.tone === 'error' && (
                <span className="size-1.5 shrink-0 rounded-full bg-status-danger" aria-hidden="true" />
              )}
              <span className="truncate">
                {isPeekingBefore ? 'Peeking Before (A)' : toast?.message}
              </span>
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
              toolMode={toolMode}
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
              onToolModeChange={handleToolModeChange}
              onTogglePoseOverlay={shortcutHandlers.onTogglePoseOverlay}
              onToggleSidebar={handleToggleSidebar}
              onToggleFadePlay={handleToggleFadePlay}
              onFadeAlphaChange={handleFadeAlphaChange}
              onToggleFlickerPlay={handleToggleFlickerPlay}
              onStepFlicker={handleStepFlicker}
              onPeekBeforeChange={setIsPeekingBefore}
              onOpenShortcuts={handleOpenShortcuts}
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
            visionMode={visionMode}
            visionBusy={visionBusy}
            comparisons={bodyPartComparisons}
            leftPreviewUrls={bodyPartLeftPreviewUrls}
            rightPreviewUrls={bodyPartRightPreviewUrls}
            activeBodyPart={activeBodyPart}
            poseStatus={poseStatus}
            poseError={poseError}
            hasAnyImage={hasAnyImage}
            showPoseOverlay={showPoseOverlay}
            showSilhouetteOverlay={showSilhouetteOverlay}
            silhouetteStats={silhouetteStats}
            leftSubjectCount={poseLeft?.allPoses?.length ?? (poseLeft ? 1 : 0)}
            rightSubjectCount={poseRight?.allPoses?.length ?? (poseRight ? 1 : 0)}
            leftSubjectIndex={poseLeft?.selectedPoseIndex ?? 0}
            rightSubjectIndex={poseRight?.selectedPoseIndex ?? 0}
            faceLeft={faceLeft}
            faceRight={faceRight}
            handLeft={handLeft}
            handRight={handRight}
            degreeThreshold={degreeThreshold}
            onVisionModeChange={setVisionMode}
            onTogglePoseOverlay={shortcutHandlers.onTogglePoseOverlay}
            onToggleSilhouetteOverlay={() => setShowSilhouetteOverlay((v) => !v)}
            onSelectSubject={handleSelectPoseSubject}
            onAutoPairSubjects={handleAutoPairSubjects}
            onDegreeThresholdChange={setDegreeThreshold}
            onSelectBodyPart={handleSelectBodyPart}
            onRetryPose={handleRetryPose}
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
            diffMetric={diffMetric}
            ignoreAntiAliasing={ignoreAntiAliasing}
            useSubjectMask={useSubjectMask}
            subjectMaskAvailable={Boolean(availableSubjectMask)}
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
            hasBothPoses={hasBothPoses}
            isAutoAligned={isAutoAligned}
            isAnchorSnapActive={isAnchorSnapActive}
            rightAlignment={rightAlignment}
            diffStats={computedDiff?.stats ?? null}
            histograms={histograms}
            canExportDiff={Boolean(computedDiff)}
            toolMode={toolMode}
            rulers={rulers}
            protractors={protractors}
            reviewPins={reviewPins}
            activePinId={activePinId}
            onModeChange={switchMode}
            onToolModeChange={handleToolModeChange}
            onRemoveRuler={(id) => setRulers((prev) => prev.filter((r) => r.id !== id))}
            onRemoveProtractor={(id) => setProtractors((prev) => prev.filter((p) => p.id !== id))}
            onSelectPin={handleSelectPin}
            onUpdatePinNote={(id, note) =>
              setReviewPins((prev) => updateReviewPinNote(prev, id, note))
            }
            onRemovePin={(id) => {
              setReviewPins((prev) => removeReviewPin(prev, id));
              if (activePinId === id) setActivePinId(null);
            }}
            onClearAnnotations={() => {
              setRulers([]);
              setProtractors([]);
              setActiveMeasurePoints([]);
              setReviewPins([]);
              setActivePinId(null);
            }}
            onToggleSyncZoom={shortcutHandlers.onToggleSyncZoom}
            onDiffModeChange={setDiffMode}
            onDiffChannelChange={setDiffChannel}
            onDiffMetricChange={setDiffMetric}
            onToggleIgnoreAntiAliasing={() => setIgnoreAntiAliasing((prev) => !prev)}
            onToggleSubjectMask={() => setUseSubjectMask((prev) => !prev)}
            onToggleSoloDiff={handleToggleSoloDiff}
            onThresholdChange={setThresholdPercent}
            onAmplificationChange={setAmplificationPercent}
            onDiffOpacityChange={setDiffOpacityPercent}
            onFadeSpeedChange={setFadeSpeedMs}
            onFlickerIntervalChange={setFlickerIntervalMs}
            onDividerThemeChange={setDividerTheme}
            onSplitOrientationChange={setSplitOrientation}
            onPixelSampleSizeChange={setPixelSampleSize}
            onRightAlignmentChange={setRightAlignment}
            onAutoAlignCrossCorrelation={handleAutoAlignCrossCorrelation}
            onAutoAlignPoseGuided={handleAutoAlignPoseGuided}
            onToggleAnchorSnap={handleToggleAnchorSnap}
            onToggleAutoAlign={handleToggleAutoAlign}
            onZoomFit={handleZoomFit}
            onZoomActual={shortcutHandlers.onZoomActual}
            onOpenAlignModal={handleOpenAlignModal}
            onSwapImages={handleSwapImages}
            onClearImages={handleClearImages}
            onTogglePixelLock={handleTogglePixelLock}
            onExportDiffPng={handleExportDiffPng}
            onExportCompositePng={handleExportCompositePng}
            onExportQaReport={handleExportQaReport}
            onExportAnimation={handleExportAnimation}
            isExportingAnimation={isExportingAnimation}
            presets={allPresets}
            activePresetId={activePresetId}
            passThresholdPercent={passThresholdPercent}
            onApplyPreset={handleApplyPreset}
            onSavePreset={handleSavePreset}
            onDeletePreset={handleDeletePreset}
            onPassThresholdChange={handlePassThresholdChange}
            onCopyShareUrl={handleCopyShareUrl}
            onOpenBatchPicker={() => batchInputRef.current?.click()}
            onOpenShortcuts={handleOpenShortcuts}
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
        hasResolutionMismatch={hasResolutionMismatch}
        hasBothPoses={hasBothPoses}
        isAligning={false}
        onOpenChange={setIsAlignModalOpen}
        onConfirmAlign={handleConfirmAlign}
        onKeepOriginal={handleKeepOriginalAlign}
        onAutoAlignCrossCorrelation={handleAutoAlignCrossCorrelation}
        onAutoAlignPoseGuided={handleAutoAlignPoseGuided}
        onStartAnchorSnap={handleStartAnchorSnap}
      />

      <ShortcutsDialog open={isShortcutsOpen} onOpenChange={setIsShortcutsOpen} />
    </main>
  );
}
