import { describe, expect, it } from 'vitest';
import {
  buildDrawingPrompt,
  detectFormat,
  parseDxf,
  parseGlb,
  parseGltf,
  parseObj,
  parseStl,
  parseSvg,
  routeLayoutInput,
  LayoutRoutingError,
  validateAiLayout,
} from '../../functions/src/layoutParsers';

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 0, 0, 0]);
const pdf = Buffer.from('%PDF-1.7\n...');

const SAMPLE_DXF = `0
SECTION
2
ENTITIES
0
LWPOLYLINE
8
PARKING
10
0
20
0
10
2.5
20
0
10
2.5
20
5
10
0
20
5
0
TEXT
8
LABELS
10
1
20
2
1
A-101
0
CIRCLE
8
PILLARS
10
8
20
8
40
0.3
0
ENDSEC
0
EOF
`;

describe('format detection', () => {
  it('detects real PDF/PNG content and rejects mismatches', () => {
    expect(detectFormat('plan.pdf', 'application/pdf', pdf).format).toBe('pdf');
    expect(detectFormat('plan.png', 'image/png', png).format).toBe('png');
    expect(detectFormat('plan.pdf', 'application/pdf', png).format).toBe('unsupported');
    expect(detectFormat('plan.png', 'image/png', Buffer.from('not an image')).format).toBe('unsupported');
  });

  it('returns conversion guidance for unsupported CAD/BIM formats', () => {
    const result = detectFormat('plan.dwg', 'application/octet-stream', Buffer.from('dwg'));
    expect(result.format).toBe('unsupported');
    expect(result.hint).toMatch(/DXF/i);
    expect(detectFormat('model.ifc', 'application/octet-stream', Buffer.from('ifc')).hint).toMatch(/GLB/i);
  });
});

describe('DXF parsing', () => {
  it('extracts labelled bays from closed polylines, pillars and layers', () => {
    const parsed = parseDxf(SAMPLE_DXF);
    expect(parsed.format).toBe('dxf');
    expect(parsed.parser).toBe('cad');
    const level = parsed.levels[0];
    expect(level.bays).toHaveLength(1);
    expect(level.bays[0]).toMatchObject({ label: 'A-101', width: 2.5, depth: 5 });
    expect(level.structures.some((s) => s.type === 'pillar')).toBe(true);
    expect(parsed.summary.layers).toEqual(expect.arrayContaining(['PARKING', 'LABELS', 'PILLARS']));
  });
});

describe('SVG parsing', () => {
  it('reads parking labels and their containing rectangles', () => {
    const svg = `<svg viewBox="0 0 100 100"><rect x="0" y="0" width="20" height="40"/><text x="10" y="20">A-101</text><text x="50" y="50">B1</text></svg>`;
    const parsed = parseSvg(svg);
    expect(parsed.format).toBe('svg');
    expect(parsed.levels[0].bays).toHaveLength(1);
    expect(parsed.levels[0].bays[0]).toMatchObject({ label: 'A-101', width: 20, depth: 40 });
    expect(parsed.summary.viewBox).toBe('0 0 100 100');
  });
});

describe('mesh parsing', () => {
  it('reads OBJ object names and bounds', () => {
    const obj = ['o A-101', 'v 0 0 0', 'v 2 0 0', 'v 2 0 5', 'v 0 0 5', 'f 1 2 3', 'f 1 3 4'].join('\n');
    const parsed = parseObj(obj);
    expect(parsed.format).toBe('obj');
    expect(parsed.levels[0].bays[0]).toMatchObject({ label: 'A-101', width: 2, depth: 5 });
  });

  it('reads ASCII STL bounds and triangle count', () => {
    const stl = 'solid test\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid';
    const parsed = parseStl(Buffer.from(stl));
    expect(parsed.summary.triangles).toBe(1);
    expect(parsed.summary.binary).toBe(false);
    expect(parsed.levels).toEqual([]);
  });

  it('reads GLTF nodes and GLB containers', () => {
    const gltf = {
      asset: { version: '2.0' },
      nodes: [{ name: 'B1 A-101', mesh: 0, translation: [1, 0, 2] }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
      accessors: [{ min: [-1, 0, -2], max: [1, 0, 2] }],
    };
    const parsed = parseGltf(JSON.stringify(gltf));
    expect(parsed.levels[0].name).toBe('B1');
    expect(parsed.levels[0].bays[0]).toMatchObject({ label: 'A-101', x: 1, z: 2, width: 2, depth: 4 });

    const json = Buffer.from(JSON.stringify(gltf), 'utf8');
    const pad = (4 - (json.length % 4)) % 4;
    const chunk = Buffer.concat([json, Buffer.alloc(pad, 0x20)]);
    const header = Buffer.alloc(12);
    header.write('glTF', 0, 'ascii');
    header.writeUInt32LE(2, 4);
    header.writeUInt32LE(12 + 8 + chunk.length, 8);
    const chunkHeader = Buffer.alloc(8);
    chunkHeader.writeUInt32LE(chunk.length, 0);
    chunkHeader.write('JSON', 4, 'ascii');
    const glb = parseGlb(Buffer.concat([header, chunkHeader, chunk]));
    expect(glb.format).toBe('glb');
    expect(glb.levels[0].bays[0].label).toBe('A-101');
  });

  it('rejects corrupt GLB containers', () => {
    expect(() => parseGlb(Buffer.from('not a glb at all'))).toThrow(/invalid header/i);
  });
});

describe('central input routing', () => {
  const gltf = { asset: { version: '2.0' }, nodes: [{ name: 'A-101' }] };
  const buildGlb = () => {
    const json = Buffer.from(JSON.stringify(gltf), 'utf8');
    const pad = (4 - (json.length % 4)) % 4;
    const chunk = Buffer.concat([json, Buffer.alloc(pad, 0x20)]);
    const header = Buffer.alloc(12);
    header.write('glTF', 0, 'ascii');
    header.writeUInt32LE(2, 4);
    header.writeUInt32LE(12 + 8 + chunk.length, 8);
    const chunkHeader = Buffer.alloc(8);
    chunkHeader.writeUInt32LE(chunk.length, 0);
    chunkHeader.write('JSON', 4, 'ascii');
    return Buffer.concat([header, chunkHeader, chunk]);
  };

  it('routes each supported family with an explicit extraction method', () => {
    const vectorPdf = Buffer.from('%PDF-1.7\n1 0 obj << /Font 5 0 R >> stream BT (A-101) Tj ET endstream');
    const rasterPdf = Buffer.from('%PDF-1.7\n1 0 obj << /Image 9 0 R >> endobj');
    expect(routeLayoutInput('plan.pdf', 'application/pdf', vectorPdf)).toMatchObject({ format: 'pdf', extractionMethod: 'vector', mode: 'DETECT_LAYOUT' });
    expect(routeLayoutInput('scan.pdf', 'application/pdf', rasterPdf)).toMatchObject({ format: 'pdf', extractionMethod: 'raster' });
    expect(routeLayoutInput('plan.dxf', 'application/dxf', Buffer.from(SAMPLE_DXF))).toMatchObject({ format: 'dxf', extractionMethod: 'dxf' });
    expect(routeLayoutInput('plan.svg', 'image/svg+xml', Buffer.from('<svg></svg>'))).toMatchObject({ format: 'svg', extractionMethod: 'vector' });
    expect(routeLayoutInput('plan.png', 'image/png', png)).toMatchObject({ format: 'png', extractionMethod: 'raster' });
    expect(routeLayoutInput('model.glb', 'model/gltf-binary', buildGlb())).toMatchObject({ format: 'glb', extractionMethod: 'mesh' });
    expect(routeLayoutInput('model.obj', 'text/plain', Buffer.from('o A-101\nv 0 0 0\n')).format).toBe('obj');
  });

  it('rejects unsupported and mismatched files instead of treating them as supported', () => {
    expect(() => routeLayoutInput('plan.dwg', 'application/octet-stream', Buffer.from('dwg'))).toThrow(LayoutRoutingError);
    expect(() => routeLayoutInput('scan.tiff', 'image/tiff', Buffer.from('tiff'))).toThrow(/TIFF|Convert/i);
    expect(() => routeLayoutInput('plan.pdf', 'application/pdf', png)).toThrow(LayoutRoutingError);
    expect(() => routeLayoutInput('empty.pdf', 'application/pdf', Buffer.alloc(0))).toThrow(/empty/i);
  });
});

describe('AI recognition validation', () => {
  it('keeps valid bays, drops unknown fields and never invents dimensions', () => {
    const result = validateAiLayout({
      levels: [
        {
          name: 'B1',
          bays: [
            { label: 'A-101', x: 1, z: 2, width: 2.5, depth: 5, confidence: 0.9 },
            { label: 'A-102', x: 4, z: 2, confidence: 2 },
            { label: 'A-101', x: 9, z: 9 },
            { x: 1 },
          ],
          structures: [{ type: 'pillar', x: 1, z: 1, width: 0.6, depth: 0.6, height: 3 }, { type: 'alien' }],
        },
      ],
      warnings: ['Scale assumed from title block'],
      scaleNote: '1:100 assumed',
    });
    expect(result.levels).toHaveLength(1);
    expect(result.levels[0].bays).toHaveLength(2);
    expect(result.levels[0].bays[0]).toMatchObject({ label: 'A-101', width: 2.5, depth: 5 });
    expect(result.levels[0].bays[1].width).toBe(0);
    expect(result.levels[0].bays[1].confidence).toBe(1);
    expect(result.levels[0].structures[0].type).toBe('pillar');
    expect(result.levels[0].structures[1].type).toBe('other');
    expect(result.scaleNote).toBe('1:100 assumed');
    expect(result.warnings).toContain('Scale assumed from title block');
  });

  it('handles an empty or malformed AI response without inventing levels', () => {
    const result = validateAiLayout({ levels: 'nope' });
    expect(result.levels).toEqual([]);
    expect(result.warnings.some((w) => /No parking bays/i.test(w))).toBe(true);
  });

  it('builds a strict multimodal prompt', () => {
    const prompt = buildDrawingPrompt();
    expect(prompt).toContain('DETECT_LAYOUT');
    expect(prompt).toContain('"levels"');
    expect(prompt).toContain('Never invent bays');
    expect(prompt).toContain('scale_known');
  });
});
