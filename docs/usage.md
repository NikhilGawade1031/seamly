# Usage Guide

## 1. Loading Images

On launch, Seamly opens with Before (Image A) and After (Image B) viewport slots:
- **Drag and drop** an image onto either half, drop two files at once to populate both slots, or click the drop cards to open a file picker.
- **Paste from clipboard** (`Ctrl+V` / `Cmd+V`) to load an image directly into the active/next available slot, or click **Load Sample Pair** to explore with built-in demo imagery.
- Use the corner slot chips to replace, clear, or swap Before and After images at any time.
- If Before and After have different pixel dimensions, Seamly prompts with **Align & Fit** to proportionally scale both into a shared reference frame without altering original pixels.

## 2. Comparison Modes & Viewport Controls

Use the floating bottom toolbar or keyboard shortcuts to switch between **6 comparison modes**:
- **Side (`1`):** Side-by-side comparison (automatically stacks vertically on narrow portrait viewports).
- **Slide (`2`):** Interactive wipe divider. Drag the handle, press `H` to switch between **Vertical** and **Horizontal** split, press `D` to toggle the 1px divider between **White** and **Black**, or press `C` to re-center to 50%.
- **Fade (`3`):** Smoothly cross-fades between Before and After (`Space` plays/pauses oscillation, or drag the A/B blend slider).
- **Flicker (`4`):** Alternates rapidly between Before and After frames (`Space` plays/pauses, or click the frame pill to step manually).
- **Diff (`5`):** Visualizes pixel deltas in **Heatmap**, **Mask**, or **RGB** mode with `All`, `Luma`, `R`, `G`, or `B` channel filters and optional **Solo Black** background isolation.
- **Invert (`6`):** Neutral `#808080` gray directional relief diff (`128 + (B - A) * gain * 0.5`) that highlights subtle 1px shifts and brightness polarity.

## 3. Zoom, Pan & 6× Magnifier Loupe

- **Scroll wheel / trackpad:** Zooms smoothly toward your cursor. Toggle **Sync Zoom & Pan (`K`)** to link or unlink Before and After viewports.
- **Click and drag:** Pans across the image (`F` or `0` fits to viewport, `Z` resets to 100% native pixels).
- **6× Magnifier Loupe (`M`):** Follows your pointer with a split Before/After nearest-neighbor lens showing exact pixel coordinates and ΔRGB percentage.
- **Peek Before (`Space` / Eye button):** Hold to temporarily preview Before (A) without leaving your current mode.

## 4. Body-Part Classification (MediaPipe Pose)

1. Open the right inspection sidebar (`Ctrl+B`) to the **Body Parts** tab.
2. Seamly automatically runs in-browser MediaPipe Pose Landmarker inference (33 landmarks) on loaded images.
3. Click any detected region across **Head & Face**, **Torso & Hips**, **Arms & Hands**, or **Legs & Feet** to frame both viewports synchronously on that region and inspect:
   - **Angle Δ (`°`):** Joint angle difference between Before and After (highlighted against your selected degree tolerance).
   - **Shift (`px`):** Bounding-box centroid displacement in pixels.
   - **Region Diff (`%`):** Percentage of changed pixels within that body-part bounding box.
4. Use `[` and `]` to step through detected body parts, and `P` to toggle the skeleton/bounding-box overlay.

## 5. Sample Range & Pro Mode

- **Sample Range:** Automatically clusters changed regions into clickable patch cards with Before/After crop thumbnails, sensitivity presets (`XS`–`XL`), target zoom level, and Prev/Next region stepping.
- **Pro Mode:**
  - Switch diff modes (**Heatmap**, **Mask**, **RGB**), channel filters (**All**, **Luma**, **R**, **G**, **B**), **Solo Black** toggle, and tune **Threshold**, **Gain**, and **Opacity** (computed asynchronously in a dedicated Web Worker).
  - Adjust **Fade Speed**, **Flicker Interval**, and fine **X/Y Alignment Offset** pixel nudging.
  - Inspect live or locked (`L` / `Alt+Click`) RGBA & `#RRGGBB` pixel values with one-click clipboard copy.
  - Export either the computed **Diff PNG** or the **Current View PNG** (composite of the active viewport mode and overlays).
