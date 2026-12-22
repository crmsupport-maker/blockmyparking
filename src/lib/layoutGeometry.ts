/**
 * Pure geometry helpers for reconstructed parking layouts.
 *
 * Source dimensions are preserved exactly as detected (0 = unknown). When a
 * bay has no reliable size, the viewer derives a *display* size from the
 * median size of sized bays on the same level (relative geometry), falling
 * back to a standard bay — always flagged `estimated: true` so the UI never
 * presents it as a measured dimension. Extrusion heights below are likewise
 * documented presentation defaults, not source measurements.
 */
import type { DetectedBay, DetectedLevel } from '@/types';

/** Presentation defaults (NOT measured from any drawing). */
export const PRESENTATION = {
  /** Floor-to-floor stacking gap used only when source elevations are unknown. */
  floorHeightM: 3.4,
  /** Wall extrusion height in the viewer. */
  wallHeightM: 2.8,
  /** Column extrusion height in the viewer. */
  columnHeightM: 3.0,
  /** Last-resort display size when a level has no sized bays at all. */
  fallbackBayWidthM: 2.5,
  fallbackBayDepthM: 5.0,
  /** Padding around the detected extent when no boundary is known. */
  extentPaddingM: 1.5,
} as const;

export interface BayDisplaySize {
  width: number;
  depth: number;
  /** False when width/depth came from the drawing. */
  measured: boolean;
}

function median(values: number[]): number | null {
  const sorted = values.filter((v) => Number.isFinite(v) && v > 0).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

/** Display size for one bay: source size when known, else level-median estimate. */
export function bayDisplaySize(bay: DetectedBay, level: DetectedLevel): BayDisplaySize {
  if (bay.width > 0 && bay.depth > 0) return { width: bay.width, depth: bay.depth, measured: true };
  const medianWidth = median(level.bays.map((b) => b.width));
  const medianDepth = median(level.bays.map((b) => b.depth));
  return {
    width: bay.width > 0 ? bay.width : medianWidth ?? PRESENTATION.fallbackBayWidthM,
    depth: bay.depth > 0 ? bay.depth : medianDepth ?? PRESENTATION.fallbackBayDepthM,
    measured: false,
  };
}

export interface LevelExtent {
  /** Centre x/z of the slab. */
  cx: number;
  cz: number;
  width: number;
  depth: number;
  /** True when the extent came from the drawing's stated boundary. */
  fromBoundary: boolean;
}

/** Slab extent: stated boundary when present, else padded bbox of detected geometry. */
export function levelExtent(level: DetectedLevel): LevelExtent {
  if (level.boundary && level.boundary.width > 0 && level.boundary.depth > 0) {
    return {
      cx: level.boundary.x,
      cz: level.boundary.z,
      width: level.boundary.width,
      depth: level.boundary.depth,
      fromBoundary: true,
    };
  }
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  const include = (x: number, z: number, w: number, d: number) => {
    const hw = Math.max(w, 0) / 2;
    const hd = Math.max(d, 0) / 2;
    minX = Math.min(minX, x - hw);
    maxX = Math.max(maxX, x + hw);
    minZ = Math.min(minZ, z - hd);
    maxZ = Math.max(maxZ, z + hd);
  };
  for (const bay of level.bays) {
    const size = bayDisplaySize(bay, level);
    include(bay.x, bay.z, size.width, size.depth);
  }
  for (const s of level.structures) include(s.x, s.z, s.width, s.depth);
  if (!Number.isFinite(minX)) {
    return { cx: 0, cz: 0, width: 20, depth: 14, fromBoundary: false };
  }
  const pad = PRESENTATION.extentPaddingM;
  return {
    cx: (minX + maxX) / 2,
    cz: (minZ + maxZ) / 2,
    width: maxX - minX + pad * 2,
    depth: maxZ - minZ + pad * 2,
    fromBoundary: false,
  };
}

/**
 * Y position of a level's floor in the viewer. Uses the source elevation
 * when the drawing states it; otherwise stacks by level order using the
 * presentation floor height (flagged via `estimatedElevation` by callers
 * that need to disclose it).
 */
export function levelFloorY(level: DetectedLevel, levelIndex: number): number {
  if (typeof level.elevation === 'number' && Number.isFinite(level.elevation)) return level.elevation;
  return -levelIndex * PRESENTATION.floorHeightM;
}

/** True when no level in the set carries a source elevation. */
export function elevationsEstimated(levels: DetectedLevel[]): boolean {
  return levels.length > 0 && levels.every((l) => typeof l.elevation !== 'number');
}

// ── Validation (review aid; never auto-fixes geometry) ─────────────────────

export interface GeometryIssue {
  kind: 'duplicate-label' | 'unlabelled' | 'unknown-dimensions' | 'outside-boundary' | 'overlap' | 'low-confidence';
  levelName: string;
  bayId?: string;
  label?: string;
  message: string;
}

interface RectCorners {
  pts: [number, number][];
}

function bayCorners(bay: DetectedBay, width: number, depth: number): RectCorners {
  const rad = (bay.rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const hw = width / 2;
  const hd = depth / 2;
  const local: [number, number][] = [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd],
  ];
  return { pts: local.map(([x, z]) => [bay.x + x * cos - z * sin, bay.z + x * sin + z * cos]) };
}

function project(pts: [number, number][], ax: number, az: number): [number, number] {
  let min = Infinity;
  let max = -Infinity;
  for (const [x, z] of pts) {
    const v = x * ax + z * az;
    min = Math.min(min, v);
    max = Math.max(max, v);
  }
  return [min, max];
}

/** Separating-axis overlap test for two rotated rectangles. */
export function baysOverlap(a: DetectedBay & RectCorners, b: DetectedBay & RectCorners): boolean {
  const axes: [number, number][] = [];
  for (const rect of [a, b]) {
    for (let i = 0; i < 2; i += 1) {
      const [x1, z1] = rect.pts[i];
      const [x2, z2] = rect.pts[(i + 1) % 4];
      const ex = x2 - x1;
      const ez = z2 - z1;
      const len = Math.hypot(ex, ez) || 1;
      axes.push([-ez / len, ex / len]);
    }
  }
  for (const [ax, az] of axes) {
    const [aMin, aMax] = project(a.pts, ax, az);
    const [bMin, bMax] = project(b.pts, ax, az);
    if (aMax <= bMin + 1e-9 || bMax <= aMin + 1e-9) return false;
  }
  return true;
}

/** Review issues found in reconstructed geometry. Empty array = clean. */
export function geometryIssues(levels: DetectedLevel[]): GeometryIssue[] {
  const issues: GeometryIssue[] = [];
  for (const level of levels) {
    const seen = new Map<string, string>();
    const rects: (DetectedBay & RectCorners)[] = [];
    for (const bay of level.bays) {
      const label = bay.label.trim();
      if (!label) {
        issues.push({
          kind: 'unlabelled',
          levelName: level.name,
          bayId: bay.id,
          message: `Unlabelled bay on ${level.name} needs its printed number.`,
        });
      } else if (seen.has(label.toUpperCase())) {
        issues.push({
          kind: 'duplicate-label',
          levelName: level.name,
          bayId: bay.id,
          label,
          message: `Label ${label} appears more than once on ${level.name}.`,
        });
      } else {
        seen.set(label.toUpperCase(), bay.id);
      }
      if (bay.width <= 0 || bay.depth <= 0) {
        issues.push({
          kind: 'unknown-dimensions',
          levelName: level.name,
          bayId: bay.id,
          label: label || undefined,
          message: `Bay ${label || bay.id} has no measured dimensions (display size only).`,
        });
      }
      if (bay.confidence < 0.7) {
        issues.push({
          kind: 'low-confidence',
          levelName: level.name,
          bayId: bay.id,
          label: label || undefined,
          message: `Bay ${label || bay.id} confidence is ${Math.round(bay.confidence * 100)}%.`,
        });
      }
      const size = bayDisplaySize(bay, level);
      const rect = { ...bay, ...bayCorners(bay, size.width, size.depth) };
      rects.push(rect);
      if (level.boundary && level.boundary.width > 0) {
        const b = level.boundary;
        const outside = rect.pts.some(
          ([x, z]) =>
            x < b.x - b.width / 2 - 1e-6 || x > b.x + b.width / 2 + 1e-6 || z < b.z - b.depth / 2 - 1e-6 || z > b.z + b.depth / 2 + 1e-6,
        );
        if (outside) {
          issues.push({
            kind: 'outside-boundary',
            levelName: level.name,
            bayId: bay.id,
            label: label || undefined,
            message: `Bay ${label || bay.id} extends outside the ${level.name} boundary.`,
          });
        }
      }
    }
    for (let i = 0; i < rects.length; i += 1) {
      for (let j = i + 1; j < rects.length; j += 1) {
        if (baysOverlap(rects[i], rects[j])) {
          issues.push({
            kind: 'overlap',
            levelName: level.name,
            bayId: rects[j].id,
            label: rects[j].label || undefined,
            message: `Bay ${rects[j].label || rects[j].id} overlaps bay ${rects[i].label || rects[i].id} on ${level.name}.`,
          });
        }
      }
    }
  }
  return issues;
}

/** Human-readable dimension text that never presents estimates as measured. */
export function describeBayDimensions(bay: DetectedBay, level: DetectedLevel): string {
  const size = bayDisplaySize(bay, level);
  const dims = `${trimNum(size.width)} × ${trimNum(size.depth)} m`;
  return size.measured ? `${dims} (from drawing)` : `${dims} (display estimate — not measured)`;
}

function trimNum(value: number): string {
  return String(Math.round(value * 100) / 100);
}
