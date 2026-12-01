# Privacy Notice

Seamly is designed as a **local-first, client-side** inspection tool.

## Local Image & Pose Processing

- **No Image Uploads to Servers:** All uploaded or dropped images are decoded locally in your browser using `URL.createObjectURL`, `createImageBitmap`, and an in-memory HTML5 Canvas. Your images are never transmitted to any backend server or third-party API.
- **Client-Side Pixel Diffing:** All RGBA pixel comparisons, heatmaps, masks, and exported diff PNGs are computed locally in browser memory.
- **Client-Side Pose Detection:** MediaPipe Pose Landmarker executes locally in your browser via WebAssembly (`/mediapipe/wasm`) and WebGL/CPU delegates.
- **Model Weights Fetch:** On first pose detection, your browser fetches the public MediaPipe Pose Landmarker model asset (`pose_landmarker_lite.task`) from Google's MediaPipe model storage CDN (`storage.googleapis.com`) and caches it via standard browser HTTP caching. No user image data is included in that request.
- **Zero Telemetry:** Seamly includes no analytics scripts, tracking cookies, or telemetry beacons.
