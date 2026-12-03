# Seamly

A client-side image diff and pose-aware visual inspection web application featuring 6 comparison modes, synchronized or independent zoom and pan, a 6× precision magnifier loupe, Web Worker pixel-level diff analysis, and MediaPipe Pose Landmarker body-part classification.

## Core Features

- **6 Comparison Modes:** Switch seamlessly between **Side** (side-by-side), **Slide** (vertical or horizontal split wipe with White/Black divider line), **Fade** (auto-oscillating or manual alpha blend), **Flicker** (auto-alternating or frame-stepped A/B toggle), **Diff** (**Heatmap**, **Mask**, or **RGB** delta with `All`/`Luma`/`R`/`G`/`B` channel filters and **Solo Black** mode), and **Invert** (neutral-gray directional relief diff).
- **Drag-and-Drop, File Picker, & Clipboard Paste:** Load Before (Image A) and After (Image B) images locally via drag-and-drop onto either viewport half, file picker buttons, or `Ctrl+V` / `Cmd+V` clipboard paste—or try the built-in sample pair immediately.
- **Synchronized Zoom, Pan & 6× Magnifier Loupe:** Cursor-anchored wheel zooming, pointer drag panning, 100% actual-pixel view, fit-to-viewport framing (toggleable synced or independent zoom/pan), Peek Before (`Space` / hold), and a dual-lens **6× Magnifier Loupe** (`M`) with live ΔRGB readout.
- **Resolution Alignment & Sub-Pixel Nudging:** Automatic proportional **Align & Fit** dialog when Before and After resolutions differ, plus fine X/Y pixel offset nudging in Pro Mode.
- **Web Worker Pixel-Level Diff & Sample Range:** Offloads diff computation, directional invert diff, and clustered diff-patch detection to a dedicated Web Worker with transferable buffers and request cancellation so slider adjustments stay responsive on large images. Inspect clustered changed regions in **Sample Range**, live/locked RGBA + Hex pixel deltas in **Pro Mode**, and export either the **Diff PNG** or **Current View PNG**.
- **MediaPipe Pose Body-Part Classification:** Detects 33 pose landmarks on both images in-browser and classifies semantic body regions across Head & Face, Torso & Hips, Arms & Hands, and Legs & Feet with joint angle deltas (`°`), centroid shifts (`px`), regional diff percentages (`%`), skeleton overlays (`P`), and click-to-focus framing.
- **Keyboard Shortcuts:** Complete keyboard control across viewport framing, modes, divider theme/orientation, loupe, pose overlays, and pixel coordinate locking.

## Tech Stack

- **UI:** React 19, TypeScript, Tailwind CSS v4, Base UI (`@base-ui/react`), Lucide Icons
- **Rendering & Diff:** HTML5 Canvas 2D imperative renderer + Web Worker typed-array RGBA diff engine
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
| `1` – `6` | Switch mode (`Side`, `Slide`, `Fade`, `Flicker`, `Diff`, `Invert`) |
| `Ctrl+A` / `V` | Cycle comparison modes |
| `Ctrl+B` | Toggle inspection sidebar |
| `Ctrl+V` | Paste image from clipboard |
| `Space` | Play / Pause Fade & Flicker, or Peek Before (A) |
| `K` | Toggle Sync Zoom & Pan |
| `D` | Toggle divider line color (White / Black) |
| `H` | Toggle vertical / horizontal split orientation |
| `C` | Center split divider to 50% |
| `←` / `→` | Nudge split slider (`Shift` for 5% steps) |
| `+` / `-` | Zoom in / Zoom out |
| `F` / `0` | Fit image to viewport |
| `Z` | Reset zoom to 100% actual pixels |
| `M` | Toggle 6× precision Magnifier Loupe |
| `P` | Toggle Pose Landmarker skeleton overlay |
| `[` / `]` | Cycle previous / next detected body part |
| `L` | Lock / unlock live pixel inspector coordinates |
| `Esc` | Clear active lock / reset active state |
| `?` | Open Keyboard Shortcuts dialog |

## Documentation

- [Architecture Overview](docs/architecture.md)
- [Module Boundaries](docs/module-boundaries.md)
- [User Guide](docs/usage.md)
- [Privacy Policy](PRIVACY.md)
- [Disclaimer](DISCLAIMER.md)

## License

Released under the [MIT License](LICENSE).
