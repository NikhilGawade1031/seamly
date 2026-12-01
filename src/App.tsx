import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ShortcutsDialog } from '@/components/dialogs/ShortcutsDialog';
import { TopBar } from '@/components/layout/TopBar';
import { RightSidebar } from '@/components/sidebar/RightSidebar';
import { SplitViewport } from '@/components/viewport/SplitViewport';
import { renderComparisonScene, resolveCanvasPalette } from '@/core/canvas/diffCanvasRenderer';
import { disposeImageAsset, loadImageAssetFromFile } from '@/core/canvas/imageLoader';
import type {
  ComparisonMode,
  DividerTheme,
  ImageCoordinate,
  ImageSlotId,
  LoadedImageAsset,
  SidebarTabId,
  ViewportTransform,
} from '@/core/types';
import {
  clampSplitRatio,
  computeFitTransform,
  DEFAULT_SPLIT_RATIO,
} from '@/core/viewport/viewportMath';
import { useKeyboardShortcuts } from '@/hooks/useKeyboardShortcuts';
import { useViewportInteraction } from '@/hooks/useViewportInteraction';
import { createLogger } from '@/lib/logger';

const logger = createLogger('App');
const MODE_CYCLE: readonly ComparisonMode[] = ['split', 'diff', 'overlay', 'side-by-side'];

export function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewportContainerRef = useRef<HTMLDivElement | null>(null);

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
        if (slot === 'left') {
          setLeftImage((prev) => {
            disposeImageAsset(prev);
            return asset;
          });
          if (!rightImage) {
            fitToViewport(asset, null);
          }
        } else {
          setRightImage((prev) => {
            disposeImageAsset(prev);
            return asset;
          });
          if (!leftImage) {
            fitToViewport(null, asset);
          }
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to load image.';
        logger.warn('Image upload failed', { slot, message });
        setUploadError(message);
      }
    },
    [fitToViewport, leftImage, rightImage],
  );

  const handleSwapImages = useCallback(() => {
    setLeftImage(rightImage);
    setRightImage(leftImage);
  }, [leftImage, rightImage]);

  const handleClearImages = useCallback(() => {
    setLeftImage((prev) => {
      disposeImageAsset(prev);
      return null;
    });
    setRightImage((prev) => {
      disposeImageAsset(prev);
      return null;
    });
    setTransform({ zoom: 1, panX: 0, panY: 0 });
    setCursorCoord(null);
    setIsPixelLocked(false);
  }, []);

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
      onCycleBodyPart: () => {},
      onToggleShortcutsDialog: () => setIsShortcutsOpen((v) => !v),
    }),
    [primaryImage, viewportInteraction],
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
        overlayOpacity: 0.5,
        diffCanvas: null,
        diffOpacity: 0.85,
        showPoseOverlay,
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
  }, [leftImage, rightImage, mode, showPoseOverlay, splitRatio, transform]);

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
        />

        <RightSidebar
          activeTab={activeTab}
          isCollapsed={isSidebarCollapsed}
          searchQuery={searchQuery}
          onTabChange={setActiveTab}
          onToggleCollapse={() => setIsSidebarCollapsed((v) => !v)}
          onSearchQueryChange={setSearchQuery}
        >
          <div className="space-y-3 rounded-xl border border-border-subtle bg-surface p-4 text-xs text-text-secondary">
            <p>
              Inspector controls for <span className="font-medium text-text-primary">{activeTab}</span>.
            </p>
            {cursorCoord && (
              <p className="tabular-nums text-text-muted">
                Cursor: ({cursorCoord.x}, {cursorCoord.y}) {isPixelLocked ? '• Locked' : ''}
              </p>
            )}
          </div>
        </RightSidebar>
      </div>

      <ShortcutsDialog open={isShortcutsOpen} onOpenChange={setIsShortcutsOpen} />
    </div>
  );
}
