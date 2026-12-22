/**
 * Pure parking-layout parsers (no Firebase imports, unit-testable).
 *
 * Supported inputs:
 *  • Mesh / 3D:  GLB, GLTF, OBJ, STL
 *  • CAD / vector: DXF (ASCII), SVG
 *  • AI-recognised: PDF, PNG, JPG/JPEG, WEBP (handled by the caller via Gemini)
 *
 * Formats we cannot process in-process (DWG, FBX, IFC, TIFF, ...) return an
 * explicit conversion recommendation instead of being accepted silently.
 */

import { inflateSync } from 'node:zlib';
import { buildLayoutPrompt } from './layoutEngine';

export type LayoutFormat =
  | 'glb'
  | 'gltf'
  | 'obj'
  | 'stl'
  | 'dxf'
  | 'svg'
  | 'pdf'
  | 'png'
  | 'jpg'
  | 'webp'
  | 'unsupported';

export interface DetectedBay {
  id: string;
  /** Printed bay number, or '' when the label was not reliably readable (never guessed). */
  label: string;
  x: number;
  z: number;
  width: number;
  depth: number;
  rotation: number;
  confidence: number;
  sourceName?: string | null;
  note?: string | null;
  /** True only when a vehicle symbol is explicitly drawn inside this bay. */
  vehiclePresent?: boolean;
}

export type StructureType =
  | 'pillar'
  | 'wall'
  | 'ramp'
  | 'lift'
  | 'stair'
  | 'core'
  | 'entrance'
  | 'exit'
  | 'driveway'
  | 'other';

export interface DetectedStructure {
  id: string;
  type: StructureType;
  x: number;
  z: number;
  width: number;
  depth: number;
  height?: number;
  rotation?: number;
  label?: string | null;
  confidence?: number;
  note?: string | null;
}

export interface DetectedLevelBoundary {
  x: number;
  z: number;
  width: number;
  depth: number;
}

export interface DetectedRamp {
  fromLevel: string;
  toLevel: string;
  x: number;
  z: number;
  width: number;
  depth: number;
  confidence: number;
  note?: string | null;
}

export interface DetectedLevel {
  id: string;
  name: string;
  index: number;
  bays: DetectedBay[];
  structures: DetectedStructure[];
  /** Outer boundary in metres when the drawing states it; null when unknown. */
  boundary?: DetectedLevelBoundary | null;
  /** Elevation in metres relative to ground floor (basements negative); null when unknown. */
  elevation?: number | null;
}

export interface ParsedLayout {
  format: LayoutFormat;
  parser: 'mesh' | 'cad' | 'vector' | 'ai' | 'none';
  levels: DetectedLevel[];
  warnings: string[];
  summary: Record<string, unknown>;
  needsAi: boolean;
  conversionHint?: string;
  ramps?: DetectedRamp[];
}

const LEVEL_HINT = /(?:^|[^A-Z0-9])(B\d{1,2}|BASEMENT\s*-?\s*\d|LEVEL\s*-?\d|L\d{1,2}|P\d{1,2})(?:$|[^0-9])/i;
const STRUCTURE_HINTS: [RegExp, StructureType][] = [
  [/pillar|column|col\b/i, 'pillar'],
  [/wall|partition/i, 'wall'],
  [/ramp|slope/i, 'ramp'],
  [/lift|elevator/i, 'lift'],
  [/stair|staircase/i, 'stair'],
  [/entrance|entry|gate/i, 'entrance'],
  [/exit/i, 'exit'],
  [/drive|aisle|road|circulation/i, 'driveway'],
];

export function levelNameFrom(value: string, fallback = 'Level 1'): string {
  const match = value.match(LEVEL_HINT);
  if (!match) return fallback;
  const raw = match[1].toUpperCase().replace(/\s+/g, ' ');
  if (/^B\d/.test(raw)) return raw;
  if (/^BASEMENT/.test(raw)) return raw.replace(/BASEMENT\s*-?\s*/, 'B');
  return raw;
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function emptyLevel(name = 'Level 1', index = 0): DetectedLevel {
  return { id: `level-${index + 1}`, name, index, bays: [], structures: [] };
}

function structureFor(name: string): StructureType | null {
  for (const [pattern, type] of STRUCTURE_HINTS) if (pattern.test(name)) return type;
  return null;
}

function safeLabel(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 60) return null;
  const tokens = trimmed.match(/\b[A-Z]{0,3}[-_ ]?\d{1,4}[A-Z]?\b/gi) ?? [];
  for (const token of tokens) {
    const label = token.trim().toUpperCase().replace(/\s+/g, ' ');
    // A bare level marker (B1, L2, P3) is not a parking bay label.
    if (/^(B\d{1,2}|L\d{1,2}|P\d{1,2})$/.test(label)) continue;
    return label.slice(0, 40);
  }
  return null;
}

// ── Format detection ───────────────────────────────────────────────────────

export const UNSUPPORTED_HINTS: Record<string, string> = {
  dwg: 'DWG is a proprietary AutoCAD format. Export it as DXF (AutoCAD: Save As → DXF) or PDF and upload that instead.',
  fbx: 'FBX is a proprietary Autodesk 3D format. Convert it to GLB (Blender: File → Export → glTF 2.0) and upload the GLB.',
  ifc: 'IFC (BIM) needs a dedicated converter. Export it to GLB with IfcConvert or Blender (BIM add-on) and upload the GLB.',
  tiff: 'TIFF is not accepted directly. Convert it to PNG or JPG and upload that (or export the drawing as PDF).',
  tif: 'TIFF is not accepted directly. Convert it to PNG or JPG and upload that (or export the drawing as PDF).',
  step: 'STEP is a CAD exchange format. Export a GLB or DXF from your CAD tool and upload that.',
  dwf: 'DWF is a CAD drawing package. Export it as DXF or PDF and upload that.',
};

export function detectFormat(fileName: string, mimeType: string, buffer: Buffer): { format: LayoutFormat; hint?: string } {
  const ext = (fileName.split('.').pop() ?? '').toLowerCase();
  const known: Record<string, LayoutFormat> = {
    glb: 'glb', gltf: 'gltf', obj: 'obj', stl: 'stl', dxf: 'dxf', svg: 'svg',
    pdf: 'pdf', png: 'png', jpg: 'jpg', jpeg: 'jpg', webp: 'webp',
  };
  if (UNSUPPORTED_HINTS[ext]) return { format: 'unsupported', hint: UNSUPPORTED_HINTS[ext] };
  const format = known[ext] ?? (mimeType.includes('pdf') ? 'pdf' : mimeType.startsWith('image/') ? 'png' : 'unsupported');
  if (format === 'unsupported') {
    return { format: 'unsupported', hint: 'This format is not supported. Use PDF, DXF, SVG, PNG/JPG, GLB/GLTF, OBJ or STL.' };
  }

  const head = buffer.subarray(0, 16);
  const text = buffer.subarray(0, 512).toString('utf8');
  if (format === 'pdf' && head.subarray(0, 4).toString('latin1') !== '%PDF') {
    return { format: 'unsupported', hint: 'The file does not look like a real PDF. Re-export it and try again.' };
  }
  if (format === 'png' && !head.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) {
    const isJpeg = head[0] === 0xff && head[1] === 0xd8;
    if (isJpeg) return { format: 'jpg' };
    return { format: 'unsupported', hint: 'The image is not a valid PNG/JPEG. Convert it and try again.' };
  }
  if (format === 'jpg' && !(head[0] === 0xff && head[1] === 0xd8)) {
    return { format: 'unsupported', hint: 'The file is not a valid JPEG image.' };
  }
  if (format === 'glb' && head.subarray(0, 4).toString('ascii') !== 'glTF') {
    return { format: 'unsupported', hint: 'The file is not a valid binary glTF (GLB).' };
  }
  if (format === 'dxf' && !/^\s*0\s*\r?\nSECTION/s.test(text) && !text.includes('ENTITIES')) {
    return { format: 'unsupported', hint: 'The file does not look like an ASCII DXF drawing. Export DXF as ASCII and retry.' };
  }
  if (format === 'svg' && !/<svg[\s>]/i.test(text)) {
    return { format: 'unsupported', hint: 'The file does not contain an SVG document.' };
  }
  if (format === 'webp' && !(buffer.length >= 12 && buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP')) {
    return { format: 'unsupported', hint: 'The image is not a valid WEBP file.' };
  }
  return { format };
}

// ── PDF source inspection (Stage A) ────────────────────────────────────────
// Pure structural inspection: decides vector vs scanned/raster from the PDF
// itself. A page that paints one full-page image is a scan even when an OCR
// text layer is glued on top — such OCR text (often marked /Suspect) is NOT
// treated as reliable geometry/labels.

export interface PdfTextItem {
  text: string;
  x: number;
  y: number;
}

export interface PdfInspection {
  pageCount: number;
  hasEmbeddedImage: boolean;
  hasFullPageImage: boolean;
  hasTextLayer: boolean;
  hasVectorPaths: boolean;
  hasOcrLayer: boolean;
  kind: 'vector' | 'raster' | 'mixed';
  extractionMethod: 'vector' | 'raster';
  /** Text with positions, only for genuine vector text (never OCR fragments). */
  textItems: PdfTextItem[];
  ocrTextItemCount: number;
  warnings: string[];
}

const MAX_PDF_STREAMS = 80;
const MAX_STREAM_INFLATED_BYTES = 8 * 1024 * 1024;

function inflatePdfStream(raw: Buffer): string | null {
  try {
    return inflateSync(raw, { maxOutputLength: MAX_STREAM_INFLATED_BYTES }).toString('latin1');
  } catch {
    return null; // DCT/JPEG and other image streams are opaque here.
  }
}

function unescapePdfLiteral(literal: string): string {
  return literal
    .replace(/\\([nrtbf()\\])/g, (_m, ch: string) => (ch === 'n' ? '\n' : ch === 'r' ? '\r' : ch === 't' ? '\t' : ch))
    .replace(/\\([0-7]{1,3})/g, (_m, oct: string) => String.fromCharCode(parseInt(oct, 8)))
    .replace(/\\\r?\n/g, '');
}

export function inspectPdf(buffer: Buffer): PdfInspection {
  const raw = buffer.toString('latin1');
  const mediaBoxes = [...raw.matchAll(/\/MediaBox\s*\[([\d.\s-]+)\]/g)].map((m) =>
    m[1].trim().split(/\s+/).map(Number),
  );
  const pageMarkers = (raw.match(/\/Type\s*\/Page(?![a-zA-Zs])/g) ?? []).length;
  const pageCount = Math.max(pageMarkers, mediaBoxes.length, 1);
  const hasEmbeddedImage = /\/Subtype\s*\/Image/.test(raw);

  let hasTextLayer = false;
  let hasVectorPaths = false;
  let hasOcrLayer = false;
  let hasFullPageImage = false;
  let totalTextItems = 0;
  const textItems: PdfTextItem[] = [];

  let cursor = 0;
  let streamsSeen = 0;
  while (streamsSeen < MAX_PDF_STREAMS) {
    const start = raw.indexOf('stream', cursor);
    if (start < 0) break;
    const dataStart = start + 'stream'.length + (raw.startsWith('\r\n', start + 6) ? 2 : raw[start + 6] === '\n' || raw[start + 6] === '\r' ? 1 : 0);
    const end = raw.indexOf('endstream', dataStart);
    if (end < 0) break;
    streamsSeen += 1;
    cursor = end + 'endstream'.length;
    const inflated = inflatePdfStream(buffer.subarray(dataStart, end));
    if (!inflated) continue;

    if (/\bBT\b/.test(inflated) && /\b(?:Tj|TJ)\b/.test(inflated)) hasTextLayer = true;
    if (/\/Suspect\b/.test(inflated)) hasOcrLayer = true;
    const pathOps = inflated.match(/(?:\bre\b|[-.\d]+\s+[-.\d]+\s+[ml]\b)/g) ?? [];
    if (pathOps.length > 10) hasVectorPaths = true;

    // Full-page image: "W 0 0 H 0 0 cm /Im Do" matching a MediaBox size.
    for (const m of inflated.matchAll(/([-.\d]+)\s+0\s+0\s+([-.\d]+)\s+0\s+0\s+cm\s*\/[A-Za-z0-9_]+\s+Do/g)) {
      const w = Number(m[1]);
      const h = Number(m[2]);
      const matchesPage = mediaBoxes.some(
        (box) => box.length === 4 && Math.abs(box[2] - box[0] - w) < 2 && Math.abs(box[3] - box[1] - h) < 2,
      );
      if (matchesPage || (w >= 200 && h >= 200 && mediaBoxes.length === 0)) hasFullPageImage = true;
    }

    for (const m of inflated.matchAll(
      /[-.\d]+\s+[-.\d]+\s+[-.\d]+\s+[-.\d]+\s+([-.\d]+)\s+([-.\d]+)\s+Tm\s*\(((?:[^()\\]|\\.)*)\)\s*Tj/g,
    )) {
      totalTextItems += 1;
      if (textItems.length < 500) {
        const text = unescapePdfLiteral(m[3]).trim();
        if (text) textItems.push({ text, x: Number(m[1]), y: Number(m[2]) });
      }
    }
  }

  const kind: PdfInspection['kind'] = hasFullPageImage
    ? 'raster'
    : hasVectorPaths || hasTextLayer
      ? hasEmbeddedImage
        ? 'mixed'
        : 'vector'
      : 'raster';
  const warnings: string[] = [];
  if (hasFullPageImage) {
    warnings.push('Each PDF page is a full-page scanned image; geometry and labels come from raster reading, not vector data.');
  }
  if (hasOcrLayer || (hasFullPageImage && hasTextLayer)) {
    warnings.push('An OCR text layer is present but unreliable (fragmented characters); it is not used as bay geometry or labels.');
  }
  if (kind === 'vector' && textItems.length > 0) {
    warnings.push(`Vector text layer extracted (${textItems.length} positioned item(s)) and supplied to the AI as drawing data.`);
  }

  return {
    pageCount,
    hasEmbeddedImage,
    hasFullPageImage,
    hasTextLayer,
    hasVectorPaths,
    hasOcrLayer,
    kind,
    extractionMethod: kind === 'raster' ? 'raster' : 'vector',
    textItems: kind === 'raster' ? [] : textItems,
    ocrTextItemCount: kind === 'raster' ? totalTextItems : 0,
    warnings,
  };
}

// ── DXF ────────────────────────────────────────────────────────────────────

interface DxfEntity {
  type: string;
  layer: string;
  values: { code: number; value: string }[];
}

function dxfEntities(text: string): { entities: DxfEntity[]; layers: string[] } {
  const lines = text.split(/\r?\n/);
  const pairs: { code: number; value: string }[] = [];
  for (let index = 0; index + 1 < lines.length; index += 2) {
    const code = Number(lines[index].trim());
    if (Number.isNaN(code)) {
      index -= 1;
      continue;
    }
    pairs.push({ code, value: lines[index + 1] });
  }

  const entities: DxfEntity[] = [];
  const layers = new Set<string>();
  let inEntities = false;
  let current: DxfEntity | null = null;
  for (const pair of pairs) {
    if (pair.code === 0) {
      const type = pair.value.trim().toUpperCase();
      if (type === 'SECTION') {
        if (current) entities.push(current);
        current = null;
        continue;
      }
      if (type === 'ENDSEC') {
        if (current) entities.push(current);
        current = null;
        inEntities = false;
        continue;
      }
      if (current) entities.push(current);
      current = inEntities ? { type, layer: '0', values: [] } : null;
      continue;
    }
    if (pair.code === 2 && pair.value.trim().toUpperCase() === 'ENTITIES') {
      inEntities = true;
      continue;
    }
    if (current) {
      current.values.push(pair);
      if (pair.code === 8) {
        current.layer = pair.value.trim();
        layers.add(current.layer);
      }
    }
  }
  if (current) entities.push(current);
  return { entities, layers: [...layers] };
}

function dxfValue(entity: DxfEntity, code: number, occurrence = 0): number | null {
  const values = entity.values.filter((entry) => entry.code === code);
  const value = values[occurrence]?.value;
  if (value === undefined) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function dxfText(entity: DxfEntity): string {
  return entity.values.find((entry) => entry.code === 1)?.value?.trim() ?? '';
}

export function parseDxf(text: string): ParsedLayout {
  const { entities, layers } = dxfEntities(text);
  const level = emptyLevel('Level 1');
  const warnings: string[] = [];
  const labels: { text: string; x: number; z: number }[] = [];
  const rectangles: { x: number; z: number; width: number; depth: number; layer: string }[] = [];

  for (const entity of entities) {
    if (entity.type === 'TEXT' || entity.type === 'MTEXT') {
      const label = safeLabel(dxfText(entity));
      const x = dxfValue(entity, 10);
      const z = dxfValue(entity, 20);
      if (label && x !== null && z !== null) labels.push({ text: label, x, z });
    } else if (entity.type === 'LWPOLYLINE' || entity.type === 'POLYLINE') {
      const xs = entity.values.filter((e) => e.code === 10).map((e) => Number(e.value));
      const zs = entity.values.filter((e) => e.code === 20).map((e) => Number(e.value));
      if (xs.length >= 4 && xs.length === zs.length) {
        const minX = Math.min(...xs), maxX = Math.max(...xs), minZ = Math.min(...zs), maxZ = Math.max(...zs);
        const width = maxX - minX, depth = maxZ - minZ;
        if (width > 0 && depth > 0) rectangles.push({ x: (minX + maxX) / 2, z: (minZ + maxZ) / 2, width, depth, layer: entity.layer });
      }
    } else if (entity.type === 'CIRCLE') {
      const x = dxfValue(entity, 10), z = dxfValue(entity, 20), radius = dxfValue(entity, 40) ?? 0.3;
      if (x !== null && z !== null) {
        level.structures.push({ id: `pillar-${level.structures.length + 1}`, type: 'pillar', x, z, width: radius * 2, depth: radius * 2, height: 3 });
      }
    } else if (entity.type === 'LINE') {
      const x1 = dxfValue(entity, 10), z1 = dxfValue(entity, 20), x2 = dxfValue(entity, 11), z2 = dxfValue(entity, 21);
      if (x1 !== null && z1 !== null && x2 !== null && z2 !== null) {
        const type = structureFor(entity.layer) ?? 'wall';
        level.structures.push({
          id: `${type}-${level.structures.length + 1}`,
          type,
          x: (x1 + x2) / 2,
          z: (z1 + z2) / 2,
          width: Math.max(Math.abs(x2 - x1), 0.05),
          depth: Math.max(Math.abs(z2 - z1), 0.05),
          rotation: round(Math.atan2(z2 - z1, x2 - x1)),
        });
      }
    }
  }

  const usedRect = new Set<number>();
  for (const label of labels) {
    let nearest = -1;
    let best = Infinity;
    rectangles.forEach((rect, index) => {
      if (usedRect.has(index)) return;
      const inside =
        label.x >= rect.x - rect.width / 2 && label.x <= rect.x + rect.width / 2 &&
        label.z >= rect.z - rect.depth / 2 && label.z <= rect.z + rect.depth / 2;
      const distance = Math.hypot(label.x - rect.x, label.z - rect.z) + (inside ? 0 : 1000);
      if (distance < best) { best = distance; nearest = index; }
    });
    if (nearest >= 0 && best < 1000) {
      const rect = rectangles[nearest];
      usedRect.add(nearest);
      level.bays.push({ id: `bay-${level.bays.length + 1}`, label: label.text, x: round(rect.x), z: round(rect.z), width: round(rect.width), depth: round(rect.depth), rotation: 0, confidence: 0.9 });
    } else {
      level.bays.push({ id: `bay-${level.bays.length + 1}`, label: label.text, x: round(label.x), z: round(label.z), width: 2.5, depth: 5, rotation: 0, confidence: 0.4 });
      warnings.push(`Bay ${label.text} has a label but no matching closed boundary - dimensions are placeholders.`);
    }
  }

  if (level.bays.length === 0 && rectangles.length > 0) {
    warnings.push('Closed boundaries were found without parking labels. Use AI recognition on an exported PDF/image to read the labels.');
  }
  warnings.push('DXF coordinates are in drawing units. Confirm the scale before publishing (BMP stores metres).');

  return {
    format: 'dxf',
    parser: 'cad',
    levels: level.bays.length || level.structures.length ? [level] : [],
    warnings,
    summary: { layers, entities: entities.length, rectangles: rectangles.length, labels: labels.length },
    needsAi: level.bays.length === 0,
  };
}

// ── SVG ────────────────────────────────────────────────────────────────────

export function parseSvg(text: string): ParsedLayout {
  const level = emptyLevel('Level 1');
  const warnings: string[] = [];
  const viewBox = text.match(/viewBox=["']([^"']+)["']/i)?.[1] ?? null;
  const texts = [...text.matchAll(/<text\b[^>]*?(?:x=["']([^"']+)["'][^>]*?)?(?:y=["']([^"']+)["'][^>]*?)?>([\s\S]*?)<\/text>/gi)];
  const rects = [...text.matchAll(/<rect\b[^>]*?x=["']([^"']+)["'][^>]*?y=["']([^"']+)["'][^>]*?width=["']([^"']+)["'][^>]*?height=["']([^"']+)["'][^>]*?\/?>/gi)];

  for (const match of texts) {
    const label = safeLabel(match[3].replace(/<[^>]+>/g, ' '));
    if (!label) continue;
    const x = Number(match[1] ?? 0);
    const z = Number(match[2] ?? 0);
    const rect = rects
      .map((r) => ({ x: Number(r[1]), z: Number(r[2]), width: Number(r[3]), depth: Number(r[4]) }))
      .find((r) => x >= r.x && x <= r.x + r.width && z >= r.z && z <= r.z + r.depth);
    level.bays.push({
      id: `bay-${level.bays.length + 1}`,
      label,
      x: rect ? rect.x + rect.width / 2 : x,
      z: rect ? rect.z + rect.depth / 2 : z,
      width: rect?.width ?? 2.5,
      depth: rect?.depth ?? 5,
      rotation: 0,
      confidence: rect ? 0.8 : 0.35,
    });
  }
  if (level.bays.length === 0) warnings.push('No readable parking labels were found in the SVG text elements.');
  warnings.push('SVG user units are kept as drawing units. Confirm the scale before publishing.');
  return {
    format: 'svg',
    parser: 'vector',
    levels: level.bays.length ? [level] : [],
    warnings,
    summary: { viewBox, textElements: texts.length, rectElements: rects.length },
    needsAi: level.bays.length === 0,
  };
}

// ── OBJ / STL / GLTF / GLB ─────────────────────────────────────────────────

interface MeshGroup { name: string; min: [number, number, number]; max: [number, number, number]; vertices: number }

function meshLevels(groups: MeshGroup[], warnings: string[]): DetectedLevel[] {
  const levels = new Map<string, DetectedLevel>();
  const getLevel = (name: string) => {
    const levelName = levelNameFrom(name, 'Level 1');
    if (!levels.has(levelName)) {
      const level = emptyLevel(levelName, levels.size);
      levels.set(levelName, level);
    }
    return levels.get(levelName)!;
  };

  for (const group of groups) {
    const level = getLevel(group.name);
    const width = group.max[0] - group.min[0];
    const depth = group.max[2] - group.min[2];
    const structure = structureFor(group.name);
    const label = safeLabel(group.name);
    if (structure) {
      level.structures.push({
        id: `${structure}-${level.structures.length + 1}`,
        type: structure,
        x: round((group.min[0] + group.max[0]) / 2),
        z: round((group.min[2] + group.max[2]) / 2),
        width: round(Math.max(width, 0.2)),
        depth: round(Math.max(depth, 0.2)),
        height: round(Math.max(group.max[1] - group.min[1], 1)),
      });
    } else if (label) {
      level.bays.push({
        id: `bay-${level.bays.length + 1}`,
        label,
        x: round((group.min[0] + group.max[0]) / 2),
        z: round((group.min[2] + group.max[2]) / 2),
        width: round(Math.max(width, 0)),
        depth: round(Math.max(depth, 0)),
        rotation: 0,
        confidence: 0.75,
      });
    }
  }
  if (groups.length > 0 && [...levels.values()].every((level) => level.bays.length === 0)) {
    warnings.push('The model has no parking-labelled objects. Use AI recognition on a drawing or map bays manually.');
  }
  return [...levels.values()];
}

export function parseObj(text: string): ParsedLayout {
  const vertices: [number, number, number][] = [];
  const groups = new Map<string, number[]>();
  let current = 'default';
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed.startsWith('v ')) {
      const [x, y, z] = trimmed.split(/\s+/).slice(1, 4).map(Number);
      vertices.push([x || 0, y || 0, z || 0]);
    } else if (trimmed.startsWith('o ') || trimmed.startsWith('g ')) {
      current = trimmed.slice(2).trim() || 'default';
    } else if (trimmed.startsWith('f ')) {
      const indices = trimmed.split(/\s+/).slice(1).map((part) => Number(part.split('/')[0]) - 1);
      const list = groups.get(current) ?? [];
      list.push(...indices);
      groups.set(current, list);
    }
  }
  const meshGroups: MeshGroup[] = [...groups.entries()].map(([name, indices]) => {
    const points = indices.map((index) => vertices[index]).filter(Boolean);
    const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]), zs = points.map((p) => p[2]);
    return {
      name,
      min: [Math.min(...xs), Math.min(...ys), Math.min(...zs)],
      max: [Math.max(...xs), Math.max(...ys), Math.max(...zs)],
      vertices: points.length,
    };
  });
  const warnings: string[] = [];
  return {
    format: 'obj',
    parser: 'mesh',
    levels: meshLevels(meshGroups, warnings),
    warnings,
    summary: { vertices: vertices.length, groups: groups.size },
    needsAi: false,
  };
}

export function parseStl(buffer: Buffer): ParsedLayout {
  const binary = !buffer.subarray(0, 5).toString('ascii').toLowerCase().startsWith('solid') || buffer.length > 84 && buffer.readUInt32LE(80) * 50 + 84 === buffer.length;
  let triangles = 0;
  let min: [number, number, number] = [Infinity, Infinity, Infinity];
  let max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  if (binary) {
    triangles = buffer.readUInt32LE(80);
    for (let index = 0; index < triangles; index += 1) {
      const offset = 84 + index * 50 + 12;
      for (let vertex = 0; vertex < 3; vertex += 1) {
        const base = offset + vertex * 12;
        const point: [number, number, number] = [buffer.readFloatLE(base), buffer.readFloatLE(base + 4), buffer.readFloatLE(base + 8)];
        min = [Math.min(min[0], point[0]), Math.min(min[1], point[1]), Math.min(min[2], point[2])];
        max = [Math.max(max[0], point[0]), Math.max(max[1], point[1]), Math.max(max[2], point[2])];
      }
    }
  } else {
    const text = buffer.toString('utf8');
    for (const match of text.matchAll(/vertex\s+(-?[\d.eE+]+)\s+(-?[\d.eE+]+)\s+(-?[\d.eE+]+)/g)) {
      triangles += 1;
      const point: [number, number, number] = [Number(match[1]), Number(match[2]), Number(match[3])];
      min = [Math.min(min[0], point[0]), Math.min(min[1], point[1]), Math.min(min[2], point[2])];
      max = [Math.max(max[0], point[0]), Math.max(max[1], point[1]), Math.max(max[2], point[2])];
    }
    triangles = Math.floor(triangles / 3);
  }
  const warnings = ['STL has no object names or parking labels. Use a labelled format or AI recognition for automatic mapping.'];
  return {
    format: 'stl',
    parser: 'mesh',
    levels: [],
    warnings,
    summary: {
      triangles,
      binary,
      bounds: Number.isFinite(min[0]) ? { min, max } : null,
    },
    needsAi: false,
  };
}

interface GltfNode { name?: string; mesh?: number; translation?: number[]; children?: number[] }

function gltfGroups(json: { nodes?: GltfNode[]; meshes?: { primitives?: { attributes?: Record<string, number> }[] }[]; accessors?: { min?: number[]; max?: number[] }[] }): MeshGroup[] {
  const groups: MeshGroup[] = [];
  for (const node of json.nodes ?? []) {
    if (!node.name) continue;
    const min: [number, number, number] = [0, 0, 0];
    const max: [number, number, number] = [0, 0, 0];
    if (node.translation) {
      for (let i = 0; i < 3; i += 1) {
        min[i] = node.translation[i] ?? 0;
        max[i] = node.translation[i] ?? 0;
      }
    }
    const mesh = node.mesh !== undefined ? json.meshes?.[node.mesh] : undefined;
    for (const primitive of mesh?.primitives ?? []) {
      const accessorIndex = primitive.attributes?.POSITION;
      const accessor = accessorIndex !== undefined ? json.accessors?.[accessorIndex] : undefined;
      if (accessor?.min && accessor?.max) {
        for (let i = 0; i < 3; i += 1) {
          min[i] = Math.min(min[i], (node.translation?.[i] ?? 0) + accessor.min[i]);
          max[i] = Math.max(max[i], (node.translation?.[i] ?? 0) + accessor.max[i]);
        }
      }
    }
    groups.push({ name: node.name, min, max, vertices: 0 });
  }
  return groups;
}

export function parseGltf(text: string): ParsedLayout {
  let json: { asset?: { version?: string }; nodes?: GltfNode[] };
  try {
    json = JSON.parse(text) as typeof json;
  } catch {
    throw new Error('The GLTF file is not valid JSON.');
  }
  if (!json.asset?.version) throw new Error('The GLTF file is missing asset.version.');
  const warnings: string[] = [];
  if ((text.match(/\"uri\"/g) ?? []).length > 0) {
    warnings.push('External buffers/textures were referenced. BMP stores only this file - convert to GLB for a self-contained model.');
  }
  const groups = gltfGroups(json);
  return {
    format: 'gltf',
    parser: 'mesh',
    levels: meshLevels(groups, warnings),
    warnings,
    summary: { nodes: json.nodes?.length ?? 0, version: json.asset.version },
    needsAi: false,
  };
}

export function parseGlb(buffer: Buffer): ParsedLayout {
  if (buffer.subarray(0, 4).toString('ascii') !== 'glTF') throw new Error('The GLB file has an invalid header.');
  const version = buffer.readUInt32LE(4);
  if (version !== 2) throw new Error('Only glTF 2.0 binary models are supported.');
  if (buffer.readUInt32LE(8) !== buffer.length) throw new Error('The GLB length header does not match the file.');
  const chunkLength = buffer.readUInt32LE(12);
  const chunkType = buffer.subarray(16, 20).toString('ascii');
  if (chunkType !== 'JSON') throw new Error('The GLB JSON chunk is missing.');
  const jsonText = buffer.subarray(20, 20 + chunkLength).toString('utf8').trim();
  const parsed = parseGltf(jsonText);
  return { ...parsed, format: 'glb' };
}

// ── AI recognition response validation ─────────────────────────────────────

export interface AiLayoutResult {
  levels: DetectedLevel[];
  warnings: string[];
  scaleNote: string | null;
  /** True only when the drawing itself stated a scale; null when not reported. */
  scaleKnown: boolean | null;
  ramps: DetectedRamp[];
}

const MAX_LEVELS = 10;
const MAX_BAYS_PER_LEVEL = 500;
const MAX_STRUCTURES_PER_LEVEL = 500;
const STRUCTURE_TYPES: StructureType[] = [
  'pillar', 'wall', 'ramp', 'lift', 'stair', 'core', 'entrance', 'exit', 'driveway', 'other',
];

/** Engine vocabulary (core|drive_aisle|column) → stored vocabulary. */
const STRUCTURE_TYPE_MAP: Record<string, StructureType> = {
  column: 'pillar',
  pillars: 'pillar',
  drive_aisle: 'driveway',
  drive: 'driveway',
  aisle: 'driveway',
  staircase: 'stair',
  stairs: 'stair',
  elevator: 'lift',
};

function finite(value: unknown, fallback = 0, max = 1_000_000): number {
  const number = Number(value);
  if (!Number.isFinite(number) || Math.abs(number) > max) return fallback;
  return Math.round(number * 1000) / 1000;
}

/** First finite value among alternate field spellings (engine w/d vs stored width/depth). */
function firstFinite(record: Record<string, unknown>, keys: string[], fallback = 0, max = 1_000_000): number {
  for (const key of keys) {
    const value = record[key];
    if (value !== undefined && value !== null && Number.isFinite(Number(value))) return finite(value, fallback, max);
  }
  return fallback;
}

function optionalText(value: unknown, maxLength = 200): string | null {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, maxLength) : null;
}

function clampConfidence(value: unknown, fallback = 0.5): number {
  return Math.max(0, Math.min(1, finite(value, fallback, 1_000_000)));
}

/**
 * Validates Gemini's structured drawing analysis against the CENTRAL engine
 * schema. The engine emits w/d/rotation_deg/h and structure types
 * core|ramp|drive_aisle|wall|column; stored levels (and admin edits re-saved
 * through this function) use width/depth/rotation/height. Both spellings are
 * accepted so engine geometry is never silently zeroed. Never trusts the
 * model: numbers are bounded, dimensions the drawing did not provide stay 0
 * ("unknown"), and unlabelled bays are kept (label '') so their position is
 * not lost — labels are never guessed.
 */
export function validateAiLayout(raw: unknown): AiLayoutResult {
  const record = (raw ?? {}) as Record<string, unknown>;
  const rawLevels = Array.isArray(record.levels) ? record.levels.slice(0, MAX_LEVELS) : [];
  const warnings: string[] = [];
  const levels: DetectedLevel[] = [];

  rawLevels.forEach((entry, levelIndex) => {
    const levelRecord = (entry ?? {}) as Record<string, unknown>;
    const name = typeof levelRecord.name === 'string' && levelRecord.name.trim()
      ? levelRecord.name.trim().slice(0, 60)
      : `Level ${levelIndex + 1}`;
    const bays: DetectedBay[] = [];
    const seenLabels = new Set<string>();
    const rawBays = Array.isArray(levelRecord.bays) ? levelRecord.bays.slice(0, MAX_BAYS_PER_LEVEL) : [];
    for (const bayEntry of rawBays) {
      const bay = (bayEntry ?? {}) as Record<string, unknown>;
      const label = typeof bay.label === 'string' ? bay.label.trim().slice(0, 40) : '';
      // De-duplicate only labelled bays: two unreadable labels must not merge.
      if (label) {
        if (seenLabels.has(label.toUpperCase())) continue;
        seenLabels.add(label.toUpperCase());
      }
      const width = Math.max(0, firstFinite(bay, ['width', 'w'], 0, 200));
      const depth = Math.max(0, firstFinite(bay, ['depth', 'd'], 0, 200));
      if (width === 0 || depth === 0) {
        warnings.push(
          label
            ? `Bay ${label} has no reliable dimensions in the drawing - confirm before publishing.`
            : `An unlabelled bay on ${name} has no reliable dimensions - confirm before publishing.`,
        );
      }
      if (!label) warnings.push(`Unlabelled bay on ${name} kept at its detected position; add its printed number during review.`);
      bays.push({
        id: `bay-${levelIndex + 1}-${bays.length + 1}`,
        label,
        x: firstFinite(bay, ['x']),
        z: firstFinite(bay, ['z']),
        width,
        depth,
        rotation: firstFinite(bay, ['rotation', 'rotation_deg', 'rotationDeg'], 0, 360),
        confidence: clampConfidence(bay.confidence),
        sourceName: optionalText(bay.source_name ?? bay.sourceName, 120),
        note: optionalText(bay.note),
        vehiclePresent: bay.vehicle_present === true || bay.vehiclePresent === true || bay.vehicle === true,
      });
    }

    const structures: DetectedStructure[] = [];
    const rawStructures = Array.isArray(levelRecord.structures) ? levelRecord.structures.slice(0, MAX_STRUCTURES_PER_LEVEL) : [];
    for (const structureEntry of rawStructures) {
      const structure = (structureEntry ?? {}) as Record<string, unknown>;
      const typeRaw = (typeof structure.type === 'string' ? structure.type.toLowerCase().trim() : 'other').replace(/\s+/g, '_');
      const mapped = STRUCTURE_TYPE_MAP[typeRaw] ?? typeRaw;
      const type = (STRUCTURE_TYPES as string[]).includes(mapped) ? (mapped as StructureType) : 'other';
      structures.push({
        id: `structure-${levelIndex + 1}-${structures.length + 1}`,
        type,
        x: firstFinite(structure, ['x']),
        z: firstFinite(structure, ['z']),
        width: Math.max(0.05, firstFinite(structure, ['width', 'w'], 0.5, 500)),
        depth: Math.max(0.05, firstFinite(structure, ['depth', 'd'], 0.5, 500)),
        height: Math.max(0, firstFinite(structure, ['height', 'h'], 3, 100)),
        rotation: firstFinite(structure, ['rotation', 'rotation_deg', 'rotationDeg'], 0, 360),
        label: optionalText(structure.label),
        confidence: clampConfidence(structure.confidence, 0.5),
        note: optionalText(structure.note),
      });
    }

    let boundary: DetectedLevelBoundary | null = null;
    const rawBoundary = (levelRecord.boundary ?? {}) as Record<string, unknown>;
    if (rawBoundary && typeof rawBoundary === 'object') {
      const bw = firstFinite(rawBoundary, ['width', 'w'], 0, 1000);
      const bd = firstFinite(rawBoundary, ['depth', 'd'], 0, 1000);
      if (bw > 0 && bd > 0) {
        boundary = {
          x: firstFinite(rawBoundary, ['x']),
          z: firstFinite(rawBoundary, ['z']),
          width: bw,
          depth: bd,
        };
      }
    }
    const elevationRaw = levelRecord.elevation_m ?? levelRecord.elevation;
    const elevation = elevationRaw !== undefined && elevationRaw !== null && Number.isFinite(Number(elevationRaw))
      ? finite(elevationRaw, 0, 1000)
      : null;

    levels.push({ id: `level-${levelIndex + 1}`, name, index: levelIndex, bays, structures, boundary, elevation });
  });

  const ramps: DetectedRamp[] = [];
  if (Array.isArray(record.ramps)) {
    for (const entry of record.ramps.slice(0, 50)) {
      const ramp = (entry ?? {}) as Record<string, unknown>;
      const fromLevel = optionalText(ramp.from_level ?? ramp.fromLevel, 60);
      const toLevel = optionalText(ramp.to_level ?? ramp.toLevel, 60);
      if (!fromLevel || !toLevel) continue;
      ramps.push({
        fromLevel,
        toLevel,
        x: firstFinite(ramp, ['x']),
        z: firstFinite(ramp, ['z']),
        width: Math.max(0, firstFinite(ramp, ['width', 'w'], 0, 500)),
        depth: Math.max(0, firstFinite(ramp, ['depth', 'd'], 0, 500)),
        confidence: clampConfidence(ramp.confidence, 0.5),
        note: optionalText(ramp.note),
      });
    }
  }

  const rawWarnings = Array.isArray(record.warnings) ? record.warnings : [];
  for (const warning of rawWarnings.slice(0, 20)) {
    if (typeof warning === 'string' && warning.trim()) warnings.push(warning.trim().slice(0, 300));
  }
  const scaleKnown = typeof record.scale_known === 'boolean' ? record.scale_known : null;
  let scaleNote = typeof record.scaleNote === 'string' && record.scaleNote.trim() ? record.scaleNote.trim().slice(0, 300) : null;
  if (!scaleNote && scaleKnown === false) {
    scaleNote = 'Scale is not stated in the drawing — relative geometry only; dimensions are unverified.';
    warnings.push(scaleNote);
  }
  if (levels.every((level) => level.bays.length === 0)) {
    warnings.push('No parking bays could be identified in this drawing.');
  }
  return { levels, warnings: [...new Set(warnings)].slice(0, 60), scaleNote, scaleKnown, ramps };
}

/** Prompt used for Gemini drawing recognition (PDF / image). */
export function buildDrawingPrompt(payload: { fileName?: string; extractionMethod?: 'vector' | 'raster' | 'dxf' | 'mesh' } = {}): string {
  return buildLayoutPrompt('DETECT_LAYOUT', payload);
}

// ── Central input routing ──────────────────────────────────────────────────

export type ExtractionMethod = 'vector' | 'raster' | 'dxf' | 'mesh';

export interface LayoutRoute {
  format: LayoutFormat;
  extractionMethod: ExtractionMethod;
  mode: 'DETECT_LAYOUT';
}

/** Thrown for formats the application genuinely cannot process. */
export class LayoutRoutingError extends Error {}

const MESH_FORMATS: LayoutFormat[] = ['glb', 'gltf', 'obj', 'stl'];
const RASTER_FORMATS: LayoutFormat[] = ['png', 'jpg', 'webp'];

/**
 * The single routing decision for layout inputs. The application passes the
 * resulting mode and extraction method explicitly to the AI call - the model
 * never chooses them.
 */
export function routeLayoutInput(fileName: string, mimeType: string, buffer: Buffer): LayoutRoute {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) throw new LayoutRoutingError('The file is empty.');
  const detected = detectFormat(fileName, mimeType, buffer);
  if (detected.format === 'unsupported') {
    throw new LayoutRoutingError(detected.hint ?? 'Unsupported file format.');
  }
  const format = detected.format;
  if (format === 'dxf') return { format, extractionMethod: 'dxf', mode: 'DETECT_LAYOUT' };
  if (format === 'svg') return { format, extractionMethod: 'vector', mode: 'DETECT_LAYOUT' };
  if (format === 'pdf') {
    // Stage A inspection decides: a full-page image is a scan (raster) even
    // when a font/OCR text layer is present.
    return { format, extractionMethod: inspectPdf(buffer).extractionMethod, mode: 'DETECT_LAYOUT' };
  }
  if (RASTER_FORMATS.includes(format)) return { format, extractionMethod: 'raster', mode: 'DETECT_LAYOUT' };
  if (MESH_FORMATS.includes(format)) return { format, extractionMethod: 'mesh', mode: 'DETECT_LAYOUT' };
  throw new LayoutRoutingError(`The ${format} format is not supported for layout extraction.`);
}
