# Module Boundaries

Seamly enforces unidirectional dependencies so the interface can be redesigned or extended without rewriting core image-processing or pose logic.

## Dependency Rules

| Directory | Allowed Imports | Forbidden Imports |
| --- | --- | --- |
| `src/core/viewport/` | `src/core/types.ts` | React, DOM APIs, `src/components/`, `src/hooks/` |
| `src/core/diff/` | `src/core/types.ts`, `src/core/viewport/` | React, `src/components/`, `src/hooks/` |
| `src/core/pose/` | `src/core/types.ts`, `src/core/diff/`, `src/core/viewport/`, `@mediapipe/tasks-vision`, `src/lib/logger.ts` | React, `src/components/`, `src/hooks/` |
| `src/core/canvas/` | `src/core/types.ts`, `src/lib/logger.ts`, Browser Canvas/ImageBitmap APIs | React, `src/components/` |
| `src/hooks/` | React, `src/core/` | `src/components/` |
| `src/components/` | React, `@base-ui/react`, `lucide-react`, `src/core/types.ts`, `src/lib/` | Direct MediaPipe imports or raw pixel diff math |

## Extending Seamly

- **Redesigning the UI:** Replace or restyle components in `src/components/` and tokens in `src/styles/tokens.css`. All viewport math, pixel diffing, and pose classification in `src/core/` remain untouched.
- **Adding New Diff Modes:** Add a variant to `DiffDisplayMode` in `src/core/types.ts` and implement the pixel mapping branch in `computePixelDiff` (`src/core/diff/pixelDiffEngine.ts`).
- **Adding Custom Body-Part Regions:** Add a region definition to `BODY_PART_DEFINITIONS` in `src/core/pose/bodyPartClassifier.ts` with its MediaPipe landmark indices and optional joint angle triplet.
