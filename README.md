# Seamly

A client-side image diff and pose-aware visual inspection web application featuring a split-screen before/after viewport, synchronized zoom and pan, pixel-level diff analysis, and MediaPipe Pose Landmarker body-part classification.

## Core Features

- **Split-Screen Before/After Viewport:** Launches directly into a balanced 50/50 split view with a crisp 1px divider line (toggleable between **White** and **Black**) and a draggable slider handle.
- **Drag-and-Drop & File Picker Uploads:** Load Before (Image A) and After (Image B) images locally via drag-and-drop onto either viewport half or via file picker buttons.
- **Synchronized Zoom & Pan:** Cursor-anchored wheel zooming, pointer drag panning, 100% actual-pixel view, and fit-to-viewport framing synchronized across both images.
- **Pixel-Level Diff Engine:** Compute and visualize per-pixel changes using **Heatmap**, **Binary Mask**, or **RGB Delta** modes, plus **Overlay** (onion-skin) and **Dual** (side-by-side) modes, live RGBA/ΔRGB pixel inspection, and PNG diff export.
- **MediaPipe Pose Body-Part Classification:** Detects 33 pose landmarks on both images in-browser and classifies semantic regions (`Full Body`, `Head & Face`, `Torso`, `Left Arm`, `Right Arm`, `Left Leg`, `Right Leg`) with joint angle deltas (`°`), centroid shifts (`px`), regional diff percentages (`%`), and click-to-focus synchronized framing.
- **Keyboard Shortcuts:** Full keyboard navigation for divider theme, inspection modes, zoom/pan, slider nudging, body-part cycling, and pixel coordinate locking.

## Tech Stack

- **UI:** React 19, TypeScript, Tailwind CSS v4, Base UI (`@base-ui/react`), Lucide Icons
- **Rendering & Diff:** HTML5 Canvas 2D imperative renderer + pure typed-array RGBA diff engine
- **Pose Detection:** MediaPipe Tasks Vision (`@mediapipe/tasks-vision` `PoseLandmarker`) with local WebAssembly runtime
- **Build & Test:** Vite 6, Vitest

## Getting Started

```bash
# Install dependencies (automatically syncs MediaPipe WASM files to public/mediapipe/wasm)
npm install

# Start development server
npm run dev

# Run unit tests
npm test

# Typecheck and build for production
npm run build
```

## Keyboard Shortcuts

| Key | Action |
| --- | --- |
| `D` | Toggle divider line color (White / Black) |
| `1` – `4` | Switch mode (`Split`, `Pixel Diff`, `Overlay`, `Dual`) |
| `V` | Cycle comparison modes |
| `C` | Center split divider to 50% |
| `←` / `→` | Nudge split slider (`Shift` for 5% steps) |
| `+` / `-` | Zoom in / Zoom out |
| `F` / `0` | Fit image to viewport |
| `Z` | Reset zoom to 100% actual pixels |
| `P` | Toggle Pose Landmarker overlay |
| `[` / `]` | Cycle previous / next detected body part |
| `L` | Lock / unlock live pixel inspector coordinates |
| `S` | Collapse / expand right sidebar |
| `?` | Open Keyboard Shortcuts dialog |

## Documentation

- [Architecture Overview](docs/architecture.md)
- [Module Boundaries](docs/module-boundaries.md)
- [User Guide](docs/usage.md)
- [Privacy Policy](PRIVACY.md)
- [Disclaimer](DISCLAIMER.md)

## License

Released under the [MIT License](LICENSE).
