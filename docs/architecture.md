# Architecture

Seamly is structured around a strict **layered architecture** that isolates pure domain computation and imperative canvas rendering from React UI components.

## Layer Diagram

```text
+-------------------------------------------------------------------+
|  UI Components (src/components/, src/App.tsx)                     |
|  - TopBar, SplitViewport, RightSidebar, Panels, CapsuleSlider     |
+---------------------------------+---------------------------------+
                                  | delegates events & state
+---------------------------------v---------------------------------+
|  Interaction & Shortcut Hooks (src/hooks/)                        |
|  - useViewportInteraction, useKeyboardShortcuts                   |
+---------------------------------+---------------------------------+
                                  | calls pure engines & services
+---------------------------------v---------------------------------+
|  Core Domain Engines (src/core/)  [Zero React / UI Dependencies]  |
|  - viewport/viewportMath.ts   (zoom, pan, split clamping, focus)  |
|  - diff/pixelDiffEngine.ts    (RGBA diff, sampling, region stats) |
|  - pose/bodyPartClassifier.ts (33-landmark grouping & angles)     |
|  - pose/poseService.ts        (MediaPipe PoseLandmarker adapter)  |
|  - canvas/diffCanvasRenderer.ts (imperative Canvas2D pipeline)    |
+-------------------------------------------------------------------+
```

## Key Design Decisions

1. **Imperative Canvas Pipeline (`diffCanvasRenderer.ts`):** Zooming, panning, split-line clipping, and skeleton overlays render directly to an HTML5 `<canvas>` scaled by `devicePixelRatio`. UI components do not re-layout images on pan/zoom.
2. **Pure Typed-Array Diff Engine (`pixelDiffEngine.ts`):** Diff calculation operates on plain `{ width, height, data: Uint8ClampedArray }` buffers instead of DOM nodes, enabling fast unit testing in Node/Vitest and easy migration to a Web Worker if desired later.
3. **Decoupled Pose Service (`PoseDetectorService`):** The UI interacts with an abstract service contract (`initialize`, `detectPose`, `dispose`), allowing the underlying pose model or delegate to be swapped without modifying sidebar or viewport components.
4. **Theme Token Styling (`src/styles/tokens.css`):** All colors are defined as CSS custom properties and mapped via Tailwind v4 `@theme`. Components reference semantic tokens rather than hardcoded hex values.
