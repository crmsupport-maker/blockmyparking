import { describe, expect, it } from 'vitest';
import { buildStandaloneLayoutHtml } from '../../src/lib/exportLayoutHtml';
import type { DetectedLevel } from '../../src/types';

const levels: DetectedLevel[] = [
  {
    id: 'level-1',
    name: '1st Basement',
    index: 0,
    elevation: -3,
    boundary: { x: 20, z: 12, width: 40, depth: 24 },
    bays: [
      { id: 'bay-1-1', label: 'A-1</script><script>alert(1)</script>', x: 4, z: 6, width: 2.5, depth: 5, rotation: 0, confidence: 0.9 },
      { id: 'bay-1-2', label: '', x: 8, z: 6, width: 0, depth: 0, rotation: 90, confidence: 0.4 },
    ],
    structures: [
      { id: 's1', type: 'core', label: 'STAIR+LIFT', x: 34, z: 20, width: 7, depth: 5, height: 2.8, rotation: 0 },
      { id: 's2', type: 'driveway', x: 20, z: 12, width: 34, depth: 6, rotation: 0 },
    ],
  },
  {
    id: 'level-2',
    name: '2nd Basement',
    index: 1,
    elevation: null,
    bays: [{ id: 'bay-2-1', label: 'B-3', x: 2, z: 3, width: 2.5, depth: 5, rotation: 180, confidence: 0.95 }],
    structures: [],
  },
];

describe('standalone HTML export', () => {
  it('embeds structured geometry for every level with Three.js, never a drawing image', () => {
    const html = buildStandaloneLayoutHtml(
      levels,
      { title: 'Tower A', sourceFileName: 'B-1,B-2 DRAWING.pdf', basementName: 'Basement', scaleKnown: false },
      { 'bay-1-1': { parkingNumber: 'A-1', status: 'available' } },
    );
    expect(html).toContain('three@0.188.0');
    expect(html).toContain('OrbitControls');
    expect(html).toContain('1st Basement');
    expect(html).toContain('2nd Basement');
    expect(html).toContain('"status":"available"');
    expect(html).toContain('"dimensionsMeasured":false');
    expect(html).toContain('Scale unverified');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('application/pdf');
    // Presentation heights are disclosed, not presented as measured.
    expect(html).toContain('presentation defaults');
  });

  it('escapes script-breakout sequences in embedded data', () => {
    const html = buildStandaloneLayoutHtml(levels, { title: 'T' });
    expect(html).not.toContain('</script><script>alert(1)');
    expect(html).toContain('\\u003c/script\\u003e');
  });
});
