import { useCallback, useEffect, useRef, useState } from 'react';
import { TopBar } from '@/components/layout/TopBar';
import { RightSidebar } from '@/components/sidebar/RightSidebar';
import { SplitViewport } from '@/components/viewport/SplitViewport';
import { renderComparisonScene, resolveCanvasPalette } from '@/core/canvas/diffCanvasRenderer';
import { disposeImageAsset, loadImageAssetFromFile } from '@/core/canvas/imageLoader';
import type {
  ComparisonMode,
  DividerTheme,
  ImageSlotId,
  LoadedImageAsset,
  SidebarTabId,
  ViewportTransform,
} from '@/core/types';
import { computeFitTransform, DEFAULT_SPLIT_RATIO } from '@/core/viewport/viewportMath';
import { createLogger } from '@/lib/logger';

const logger = createLogger('App');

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

  const fitToViewport = useCallback(
    (imgA: LoadedImageAsset | null, imgB: LoadedImageAsset | null) => {
      const target = imgA ?? imgB;
      const container = viewportContainerRef.current;
      if (!target || !container) return;
      const rect = container.getBoundingClientRect();
      setTransform(computeFitTransform(target.width, target.height, { width: rect.width, height: rect.height }));
    },
    [],
  );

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
  }, []);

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
        onZoomIn={() => setTransform((t) => ({ ...t, zoom: t.zoom * 1.25 }))}
        onZoomOut={() => setTransform((t) => ({ ...t, zoom: t.zoom / 1.25 }))}
        onZoomActual={() => setTransform((t) => ({ ...t, zoom: 1 }))}
        onZoomFit={() => fitToViewport(leftImage, rightImage)}
        onTogglePoseOverlay={() => setShowPoseOverlay((v) => !v)}
        onSwapImages={handleSwapImages}
        onClearImages={handleClearImages}
        onOpenShortcuts={() => {}}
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
          isPanning={false}
          onSplitRatioChange={setSplitRatio}
          onUploadFile={handleUploadFile}
          onPointerDownViewport={() => {}}
          onPointerMoveViewport={() => {}}
          onPointerUpViewport={() => {}}
          onPointerLeaveViewport={() => {}}
          onWheelViewport={() => {}}
        />

        <RightSidebar
          activeTab={activeTab}
          isCollapsed={isSidebarCollapsed}
          searchQuery={searchQuery}
          onTabChange={setActiveTab}
          onToggleCollapse={() => setIsSidebarCollapsed((v) => !v)}
          onSearchQueryChange={setSearchQuery}
        >
          <div className="rounded-xl border border-border-subtle bg-surface p-4 text-xs text-text-secondary">
            Inspector controls for <span className="font-medium text-text-primary">{activeTab}</span>.
          </div>
        </RightSidebar>
      </div>
    </div>
  );
}
