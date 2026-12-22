import { describe, expect, it } from 'vitest';
import {
  bayDisplaySize,
  describeBayDimensions,
  elevationsEstimated,
  geometryIssues,
  levelExtent,
  levelFloorY,
  PRESENTATION,
} from '../../src/lib/layoutGeometry';
import type { DetectedBay, DetectedLevel } from '../../src/types';

function bay(partial: Partial<DetectedBay> & { id: string }): DetectedBay {
  return { label: '', x: 0, z: 0, width: 0, depth: 0, rotation: 0, confidence: 0.9, ...partial };
}

function level(partial: Partial<DetectedLevel> = {}): DetectedLevel {
  return { id: 'level-1', name: 'B1', index: 0, bays: [], structures: [], ...partial };
}

describe('bay display sizes (estimates are never presented as measured)', () => {
  it('uses source dimensions when known', () => {
    const lvl = level({ bays: [bay({ id: 'a', label: 'A-1', width: 2.4, depth: 5.2 })] });
    expect(bayDisplaySize(lvl.bays[0], lvl)).toEqual({ width: 2.4, depth: 5.2, measured: true });
    expect(describeBayDimensions(lvl.bays[0], lvl)).toContain('from drawing');
  });

  it('falls back to the level median, then a standard bay, flagged as estimated', () => {
    const lvl = level({
      bays: [
        bay({ id: 'a', label: 'A-1', width: 2.5, depth: 5 }),
        bay({ id: 'b', label: 'A-2', width: 2.7, depth: 5.4 }),
        bay({ id: 'c', label: 'A-3' }),
      ],
    });
    const size = bayDisplaySize(lvl.bays[2], lvl);
    expect(size).toEqual({ width: 2.6, depth: 5.2, measured: false });
    expect(describeBayDimensions(lvl.bays[2], lvl)).toContain('display estimate');

    const bare = level({ bays: [bay({ id: 'x', label: 'X-1' })] });
    expect(bayDisplaySize(bare.bays[0], bare)).toEqual({
      width: PRESENTATION.fallbackBayWidthM,
      depth: PRESENTATION.fallbackBayDepthM,
      measured: false,
    });
  });
});

describe('level extent and elevation', () => {
  it('prefers the stated boundary over the detected bbox', () => {
    const lvl = level({
      boundary: { x: 20, z: 10, width: 40, depth: 20 },
      bays: [bay({ id: 'a', label: 'A-1', x: 5, z: 5, width: 2.5, depth: 5 })],
    });
    expect(levelExtent(lvl)).toEqual({ cx: 20, cz: 10, width: 40, depth: 20, fromBoundary: true });
  });

  it('derives a padded extent when no boundary is known', () => {
    const lvl = level({ bays: [bay({ id: 'a', label: 'A-1', x: 0, z: 0, width: 2.5, depth: 5 })] });
    const ext = levelExtent(lvl);
    expect(ext.fromBoundary).toBe(false);
    expect(ext.cx).toBe(0);
    expect(ext.width).toBeCloseTo(2.5 + PRESENTATION.extentPaddingM * 2);
    expect(ext.depth).toBeCloseTo(5 + PRESENTATION.extentPaddingM * 2);
  });

  it('uses source elevation when stated, else presentation stacking', () => {
    expect(levelFloorY(level({ elevation: -3.2 }), 1)).toBe(-3.2);
    expect(levelFloorY(level(), 2)).toBe(-2 * PRESENTATION.floorHeightM);
    expect(elevationsEstimated([level(), level({ name: 'B2' })])).toBe(true);
    expect(elevationsEstimated([level({ elevation: -3 })])).toBe(false);
  });
});

describe('geometry validation', () => {
  it('reports duplicates, unlabelled, unknown dims and low confidence', () => {
    const lvl = level({
      bays: [
        bay({ id: 'a', label: 'A-1', x: 0, z: 0, width: 2.5, depth: 5 }),
        bay({ id: 'b', label: 'A-1', x: 10, z: 0, width: 2.5, depth: 5 }),
        bay({ id: 'c', x: 20, z: 0, confidence: 0.4 }),
      ],
    });
    const kinds = geometryIssues([lvl]).map((i) => i.kind);
    expect(kinds).toContain('duplicate-label');
    expect(kinds).toContain('unlabelled');
    expect(kinds).toContain('unknown-dimensions');
    expect(kinds).toContain('low-confidence');
  });

  it('detects overlapping and out-of-boundary bays, including rotated bays', () => {
    const lvl = level({
      boundary: { x: 0, z: 0, width: 20, depth: 20 },
      bays: [
        bay({ id: 'a', label: 'A-1', x: 0, z: 0, width: 2.5, depth: 5 }),
        bay({ id: 'b', label: 'A-2', x: 1, z: 0, width: 2.5, depth: 5 }),
        bay({ id: 'c', label: 'A-3', x: 50, z: 0, width: 2.5, depth: 5 }),
        bay({ id: 'd', label: 'A-4', x: -5, z: 12, width: 5, depth: 2.5, rotation: 90 }),
        bay({ id: 'e', label: 'A-5', x: -5, z: 8, width: 2.5, depth: 5, rotation: 90 }),
      ],
    });
    const issues = geometryIssues([lvl]);
    expect(issues.some((i) => i.kind === 'overlap' && i.bayId === 'b')).toBe(true);
    expect(issues.some((i) => i.kind === 'outside-boundary' && i.bayId === 'c')).toBe(true);
  });

  it('returns no issues for a clean level', () => {
    const lvl = level({
      boundary: { x: 0, z: 0, width: 30, depth: 20 },
      bays: [
        bay({ id: 'a', label: 'A-1', x: -5, z: 0, width: 2.5, depth: 5 }),
        bay({ id: 'b', label: 'A-2', x: 5, z: 0, width: 2.5, depth: 5 }),
      ],
    });
    expect(geometryIssues([lvl])).toEqual([]);
  });
});
