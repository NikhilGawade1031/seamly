import type {
  BodyPartComparison,
  ComparisonMode,
  DiffMetric,
  DiffSummaryStats,
  ImageCoordinate,
  ProtractorMeasurement,
  ReviewPin,
  RightAlignmentTransform,
  RulerMeasurement,
  SilhouetteComparisonStats,
} from '../types';
import { clamp } from '../viewport/viewportMath';

let nextMeasurementId = 1;

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${nextMeasurementId++}`;
}

function isFiniteCoord(pt: ImageCoordinate | null | undefined): pt is ImageCoordinate {
  return Boolean(pt && Number.isFinite(pt.x) && Number.isFinite(pt.y));
}

/**
 * Computes exact pixel deltas, Euclidean distance, and orientation angle between two points.
 */
export function computeRulerMeasurement(
  a: ImageCoordinate,
  b: ImageCoordinate,
  id?: string,
): RulerMeasurement | null {
  if (!isFiniteCoord(a) || !isFiniteCoord(b)) return null;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const distancePx = Math.hypot(dx, dy);
  const angleDeg = distancePx > 1e-6 ? (Math.atan2(dy, dx) * 180) / Math.PI : 0;
  return {
    id: id ?? makeId('ruler'),
    a: { x: a.x, y: a.y },
    b: { x: b.x, y: b.y },
    dx,
    dy,
    distancePx,
    angleDeg,
  };
}

/**
 * Computes the interior angle (0..180 deg) at `vertex` formed by rays (vertex -> a) and (vertex -> b).
 */
export function computeProtractorMeasurement(
  a: ImageCoordinate,
  vertex: ImageCoordinate,
  b: ImageCoordinate,
  id?: string,
): ProtractorMeasurement | null {
  if (!isFiniteCoord(a) || !isFiniteCoord(vertex) || !isFiniteCoord(b)) return null;
  const vax = a.x - vertex.x;
  const vay = a.y - vertex.y;
  const vbx = b.x - vertex.x;
  const vby = b.y - vertex.y;
  const mag = Math.hypot(vax, vay) * Math.hypot(vbx, vby);
  if (mag < 1e-6) {
    return {
      id: id ?? makeId('angle'),
      a: { x: a.x, y: a.y },
      vertex: { x: vertex.x, y: vertex.y },
      b: { x: b.x, y: b.y },
      angleDeg: 0,
    };
  }
  const cos = clamp((vax * vbx + vay * vby) / mag, -1, 1);
  return {
    id: id ?? makeId('angle'),
    a: { x: a.x, y: a.y },
    vertex: { x: vertex.x, y: vertex.y },
    b: { x: b.x, y: b.y },
    angleDeg: (Math.acos(cos) * 180) / Math.PI,
  };
}

/**
 * Creates a numbered review pin anchored to rounded image-space pixel coordinates.
 */
export function createReviewPin(
  existingPins: readonly ReviewPin[],
  coord: ImageCoordinate,
  note = '',
): ReviewPin | null {
  if (!isFiniteCoord(coord)) return null;
  return {
    id: makeId('pin'),
    index: existingPins.length + 1,
    x: Math.round(coord.x),
    y: Math.round(coord.y),
    note: note.trim(),
    createdAt: Date.now(),
  };
}

export function updateReviewPinNote(
  pins: readonly ReviewPin[],
  id: string,
  note: string,
): ReviewPin[] {
  return pins.map((pin) => (pin.id === id ? { ...pin, note } : pin));
}

export function removeReviewPin(pins: readonly ReviewPin[], id: string): ReviewPin[] {
  return pins
    .filter((pin) => pin.id !== id)
    .map((pin, idx) => ({ ...pin, index: idx + 1 }));
}

export interface QaReportInput {
  generatedAtIso?: string;
  leftName: string | null;
  rightName: string | null;
  leftDimensions: { width: number; height: number } | null;
  rightDimensions: { width: number; height: number } | null;
  mode: ComparisonMode;
  diffMetric: DiffMetric;
  diffStats: DiffSummaryStats | null;
  silhouetteStats: SilhouetteComparisonStats | null;
  rightAlignment: RightAlignmentTransform;
  bodyPartComparisons: BodyPartComparison[];
  rulers: RulerMeasurement[];
  protractors: ProtractorMeasurement[];
  pins: ReviewPin[];
}

export interface QaReportBundle {
  data: QaReportInput & { generatedAtIso: string };
  jsonText: string;
  markdown: string;
}

function fmtDim(dim: { width: number; height: number } | null): string {
  return dim ? `${dim.width}×${dim.height}` : '—';
}

/**
 * Generates structured JSON and human-readable Markdown QA inspection reports
 * combining pixel diff, SSIM, silhouette IoU, body-part deltas, measurements, and pins.
 */
export function buildQaReportBundle(input: QaReportInput): QaReportBundle {
  const generatedAtIso = input.generatedAtIso ?? new Date().toISOString();
  const data = { ...input, generatedAtIso };
  const jsonText = JSON.stringify(data, null, 2);

  const lines: string[] = [
    '# Seamly QA Inspection Report',
    '',
    `- **Generated:** ${generatedAtIso}`,
    `- **Mode / Metric:** \`${input.mode}\` / \`${input.diffMetric}\``,
    `- **Before (A):** ${input.leftName ?? 'None'} (${fmtDim(input.leftDimensions)})`,
    `- **After (B):** ${input.rightName ?? 'None'} (${fmtDim(input.rightDimensions)})`,
    `- **Registration:** ΔX ${input.rightAlignment.x}px, ΔY ${input.rightAlignment.y}px, Rotate ${input.rightAlignment.rotationDeg}°, Scale ${(input.rightAlignment.scale * 100).toFixed(1)}%`,
    '',
  ];

  if (input.diffStats) {
    lines.push(
      '## Pixel & Perceptual Summary',
      '',
      '| Metric | Value |',
      '| --- | --- |',
      `| Changed Pixels | ${input.diffStats.changedPixels.toLocaleString()} / ${input.diffStats.totalPixels.toLocaleString()} (${input.diffStats.changedPercent.toFixed(2)}%) |`,
      `| SSIM | ${input.diffStats.ssim.toFixed(3)} |`,
      `| Mean Δ | ${input.diffStats.meanDeltaPercent.toFixed(2)}% |`,
      `| Max Δ | ${input.diffStats.maxDeltaPercent.toFixed(1)}% |`,
      '',
    );
  }

  if (input.silhouetteStats) {
    lines.push(
      '## Silhouette IoU',
      '',
      `- **IoU:** ${input.silhouetteStats.iouPercent.toFixed(1)}%`,
      `- **Growth:** +${input.silhouetteStats.growthPercent.toFixed(1)}% (${input.silhouetteStats.growthPixels.toLocaleString()} px)`,
      `- **Shrinkage:** -${input.silhouetteStats.shrinkagePercent.toFixed(1)}% (${input.silhouetteStats.shrinkagePixels.toLocaleString()} px)`,
      '',
    );
  }

  const significantParts = input.bodyPartComparisons.filter(
    (p) => p.angleDeltaDeg !== null || p.centroidShiftPx !== null || p.regionDiffPercent !== null,
  );
  if (significantParts.length > 0) {
    lines.push(
      '## Body-Part Deltas',
      '',
      '| Body Part | Angle Δ | Shift | Region Diff |',
      '| --- | --- | --- | --- |',
    );
    for (const part of significantParts) {
      const ang = part.angleDeltaDeg !== null ? `${part.angleDeltaDeg.toFixed(1)}°` : '—';
      const shift = part.centroidShiftPx !== null ? `${part.centroidShiftPx.toFixed(1)} px` : '—';
      const diff = part.regionDiffPercent !== null ? `${part.regionDiffPercent.toFixed(1)}%` : '—';
      lines.push(`| ${part.label} | ${ang} | ${shift} | ${diff} |`);
    }
    lines.push('');
  }

  if (input.rulers.length > 0 || input.protractors.length > 0) {
    lines.push('## Canvas Measurements', '');
    input.rulers.forEach((r, idx) => {
      lines.push(
        `- **Ruler #${idx + 1}:** ${r.distancePx.toFixed(1)} px (ΔX: ${r.dx.toFixed(1)}, ΔY: ${r.dy.toFixed(1)}, ${r.angleDeg.toFixed(1)}°)`,
      );
    });
    input.protractors.forEach((p, idx) => {
      lines.push(`- **Angle #${idx + 1}:** ${p.angleDeg.toFixed(1)}° at (${Math.round(p.vertex.x)}, ${Math.round(p.vertex.y)})`);
    });
    lines.push('');
  }

  if (input.pins.length > 0) {
    lines.push('## Review Pins', '');
    for (const pin of input.pins) {
      lines.push(`- **#${pin.index}** @ (${pin.x}, ${pin.y}): ${pin.note || '_No note_'}`);
    }
    lines.push('');
  }

  return {
    data,
    jsonText,
    markdown: lines.join('\n'),
  };
}
