# Usage Guide

## 1. Loading Images

On launch, Seamly presents a balanced 50/50 split viewport:
- **Drag and drop** an image onto the left half (**Before / Image A**) or right half (**After / Image B**), or drop two files at once to populate both halves.
- Alternatively, click **Select Before** / **Select After** in the viewport empty states, or click the bottom corner filename pills after loading to replace an image.

## 2. Split Divider & View Modes

- Drag the vertical slider handle left or right to reveal Before vs. After.
- Press `D` (or click **Line: White/Black** in the top bar) to toggle the 1px divider line between crisp white and crisp black for maximum contrast against light or dark imagery.
- Switch between **Split (`1`)**, **Pixel Diff (`2`)**, **Overlay (`3`)**, and **Dual (`4`)** modes from the top toolbar or keyboard.

## 3. Synchronized Zoom & Pan

- **Scroll wheel / trackpad:** Zooms smoothly toward your cursor across both images simultaneously.
- **Click and drag** on the viewport: Pans both images in lockstep.
- **Fit (`F` or `0`)** / **100% (`Z`)**: Quickly frame the image or inspect at 1:1 native pixel resolution.

## 4. Body-Part Classification (MediaPipe Pose)

1. Open the **Body parts** tab in the right sidebar (active by default).
2. When images are loaded, Seamly automatically runs local MediaPipe Pose Landmarker inference (or click **Detect Body Parts** / **Re-detect Poses**).
3. Click any classified region (**Head & Face**, **Torso**, **Left Arm**, **Right Arm**, **Left Leg**, **Right Leg**, **Full Body**) to automatically zoom and center both viewports on that body part and inspect:
   - **Angle Δ (`°`)**: Joint angle difference between Before and After.
   - **Shift (`px`)**: Bounding-box centroid displacement in pixels.
   - **Region Diff (`%`)**: Percentage of changed pixels inside that body-part region.
4. Use `[` and `]` to cycle through detected body parts, and `P` to toggle the skeleton/bounding-box overlay.

## 5. Sample Range & Pro Mode

- **Sample range:** Tune **Degree** (angular tolerance), **Percent** (diff threshold), **Pixel** (sample kernel / bounding padding radius), and **Size** (`XS`–`XL` presets), and review overall pixel diff summary metrics.
- **Pro Mode:** Choose **Heatmap**, **Mask**, or **RGB Delta** visualization, adjust **Gain** and layer opacity, inspect live or locked (`L` / `Alt+Click`) RGBA pixel deltas, and export the computed diff layer as a PNG.
