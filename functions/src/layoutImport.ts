import { MAX_LAYOUT_IMPORT_BYTES, REGION, sanitizeFileName } from './config';
import type { DocumentReference } from 'firebase-admin/firestore';
import { db, Timestamp } from './firebase';
import { defineCallable } from './https';
import { requestContext, requirePermission } from './guards';
import { buildAuditEntry, newAuditRef } from './audit';
import { saveFile, storageProviderForMode } from './blobStore';
import { requireEditorInventoryAccess } from './inventory';
import { consumeRateLimit } from './rateLimit';
import { geminiGenerateJsonParts } from './gemini';
import { buildLayoutPrompt, parseEngineResponse } from './layoutEngine';
import { asRecord, decodeBase64, optionalString, requireId, requireString } from './validate';
import { badRequest, notFound } from './errors';
import {
  buildDrawingPrompt,
  routeLayoutInput,
  parseDxf,
  parseGlb,
  parseGltf,
  parseObj,
  parseStl,
  parseSvg,
  validateAiLayout,
  type DetectedBay,
  type LayoutFormat,
  type ParsedLayout,
} from './layoutParsers';
import type { BasementDoc } from './types';

/**
 * Universal parking-layout import.
 *
 * Original drawings are kept privately, parsed into structured levels/bays/
 * structures (real parsers for CAD/vector/mesh formats, Gemini for PDF/images),
 * reviewed/edited by a Developer and finally published onto existing BMP
 * parking records. Nothing is auto-published.
 */

const AI_FORMATS = new Set<LayoutFormat>(['pdf', 'png', 'jpg', 'webp']);
const AI_MIME: Partial<Record<LayoutFormat, string>> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
};

async function loadBasement(basementId: string): Promise<BasementDoc> {
  const snap = await db.collection('basements').doc(basementId).get();
  if (!snap.exists) throw notFound('Basement not found.');
  return { ...(snap.data() as BasementDoc), id: snap.id };
}

function parseByFormat(format: LayoutFormat, buffer: Buffer): ParsedLayout {
  switch (format) {
    case 'glb':
      return parseGlb(buffer);
    case 'gltf':
      return parseGltf(buffer.toString('utf8'));
    case 'obj':
      return parseObj(buffer.toString('utf8'));
    case 'stl':
      return parseStl(buffer);
    case 'dxf':
      return parseDxf(buffer.toString('utf8'));
    case 'svg':
      return parseSvg(buffer.toString('utf8'));
    default:
      throw badRequest('This format needs a converter before it can be imported.');
  }
}

const bayCount = (levels: { bays: unknown[] }[]) => levels.reduce((sum, level) => sum + level.bays.length, 0);

export const createLayoutImport = defineCallable<
  { basementId: string; fileName: string; mimeType: string; base64: string; requestId?: string },
  {
    importId: string;
    format: LayoutFormat;
    parser: string;
    levels: { name: string; bays: number; structures: number }[];
    warnings: string[];
    message: string;
  }
>({ region: REGION, timeoutSeconds: 180 }, async (request) => {
  const actor = await requirePermission(request, 'parking_layouts.upload');
  await requireEditorInventoryAccess(actor);
  await consumeRateLimit(actor.uid, 'createLayoutImport', 20, 3600);

  const payload = asRecord(request.data);
  const basementId = requireId(payload.basementId, 'Basement');
  const fileName = sanitizeFileName(requireString(payload.fileName, 'File name', { min: 1, max: 120 })) || 'drawing';
  const mimeType = requireString(payload.mimeType, 'File type', { min: 1, max: 100 }).toLowerCase();
  if (typeof payload.base64 !== 'string' || payload.base64.length === 0) {
    throw badRequest('Please choose a drawing file.');
  }
  if (payload.base64.length > Math.ceil((MAX_LAYOUT_IMPORT_BYTES * 4) / 3) + 2048) {
    throw badRequest('The drawing must be 3 MB or smaller.');
  }
  const buffer = decodeBase64(payload.base64, 'Drawing');
  if (buffer.length === 0) throw badRequest('The drawing file is empty.');
  if (buffer.length > MAX_LAYOUT_IMPORT_BYTES) throw badRequest('The drawing must be 3 MB or smaller.');

  const route = routeLayoutInput(fileName, mimeType, buffer);
  const basement = await loadBasement(basementId);
  const requestId = optionalString(payload.requestId, 'Request id', {
    max: 64,
    pattern: /^[A-Za-z0-9_-]{8,64}$/,
    patternMessage: 'Request id must be 8-64 characters.',
  });
  if (requestId) {
    const existing = await db.collection('layoutImports').where('requestId', '==', requestId).limit(1).get();
    if (!existing.empty) {
      const data = existing.docs[0].data();
      if (data.basementId !== basementId) throw badRequest('This request id was already used for another basement.');
      const levels = Array.isArray(data.levels) ? data.levels : [];
      return {
        importId: existing.docs[0].id,
        format: data.format,
        parser: data.parser,
        levels: levels.map((level: { name: string; bays?: unknown[]; structures?: unknown[] }) => ({
          name: level.name,
          bays: (level.bays ?? []).length,
          structures: (level.structures ?? []).length,
        })),
        warnings: Array.isArray(data.warnings) ? data.warnings : [],
        message: 'This import was already processed (idempotent retry).',
      };
    }
  }
  const now = Timestamp.now();
  const storagePath = `layoutImports/${basement.projectId}/${basement.blockId}/${basementId}/${now.toMillis()}-${fileName}`;
  await saveFile(storagePath, buffer, {
    contentType: mimeType,
    metadata: { basementId, projectId: basement.projectId, blockId: basement.blockId },
  });

  const baseDoc = {
    basementId,
    requestId: requestId ?? null,
    basementName: basement.name,
    projectId: basement.projectId,
    blockId: basement.blockId,
    fileName,
    mimeType,
    size: buffer.length,
    storagePath,
    storageProvider: storageProviderForMode(),
    createdBy: actor.uid,
    createdByName: actor.name,
    createdAt: now,
    updatedAt: now,
  };

  let parsed: ParsedLayout;
  let scaleNote: string | null = null;
  let aiModel: string | null = null;
  try {
    if (AI_FORMATS.has(route.format)) {
      const aiMime = AI_MIME[route.format];
      if (!aiMime) throw badRequest('This image type cannot be analysed.');
      const result = await geminiGenerateJsonParts(
        [
          { text: buildDrawingPrompt() },
          { inlineData: { mimeType: aiMime, data: buffer.toString('base64') } },
        ],
        { timeoutMs: 60_000 },
      );
      const engine = parseEngineResponse('DETECT_LAYOUT', result.text);
      if (!engine.ok) {
        throw badRequest(
          `The AI layout response was rejected: ${engine.errors.slice(0, 3).map((error) => `${error.path} ${error.message}`).join('; ')}`,
        );
      }
      const validated = validateAiLayout(engine.value);
      parsed = {
        format: route.format,
        parser: 'ai',
        levels: validated.levels,
        warnings: validated.warnings,
        summary: { model: result.model },
        needsAi: false,
      };
      scaleNote = validated.scaleNote;
      aiModel = result.model;
    } else {
      parsed = parseByFormat(route.format, buffer);
    }
  } catch (error) {
    // Keep the original for diagnosis but record the failure.
    await db
      .collection('layoutImports')
      .doc()
      .set({ ...baseDoc, format: route.format, parser: 'none', status: 'failed', levels: [], warnings: [], summary: {} })
      .catch(() => undefined);
    throw error;
  }

  const ref = db.collection('layoutImports').doc();
  const document = {
    id: ref.id,
    ...baseDoc,
    format: route.format,
    parser: parsed.parser,
    status: parsed.levels.length > 0 ? 'ready' : 'needs_review',
    levels: parsed.levels,
    warnings: parsed.warnings,
    summary: { ...parsed.summary, aiModel },
    scaleNote,
    publishedAt: null,
    publishedBy: null,
    publishedByName: null,
  };
  const auditRef = newAuditRef();
  const batch = db.batch();
  batch.set(ref, document);
  batch.set(
    auditRef,
    buildAuditEntry({
      actor,
      action: 'layout.imported',
      entityType: 'basement',
      entityId: basementId,
      projectId: basement.projectId,
      summary: `Imported ${fileName} (${route.format}) for ${basement.name}: ${bayCount(parsed.levels)} bay(s) across ${parsed.levels.length} level(s)`,
      metadata: {
        importId: ref.id,
        format: route.format,
        parser: parsed.parser,
        levels: parsed.levels.length,
        bays: bayCount(parsed.levels),
        warnings: parsed.warnings.length,
      },
      request: requestContext(request),
    }),
  );
  await batch.commit();

  return {
    importId: ref.id,
    format: route.format,
    parser: parsed.parser,
    levels: parsed.levels.map((level) => ({ name: level.name, bays: level.bays.length, structures: level.structures.length })),
    warnings: parsed.warnings,
    message: `${bayCount(parsed.levels)} parking bay(s) detected across ${parsed.levels.length} level(s). Review and publish when ready.`,
  };
});

// ── Read ──────────────────────────────────────────────────────────────────

export const listLayoutImports = defineCallable<
  { basementId: string },
  {
    imports: {
      id: string;
      fileName: string;
      format: LayoutFormat;
      parser: string;
      status: string;
      createdAt: number | null;
      levelCount: number;
      bayCount: number;
      publishedAt: number | null;
    }[];
  }
>({ region: REGION }, async (request) => {
  await requirePermission(request, 'parking_layouts.read');
  const basementId = requireId(asRecord(request.data).basementId, 'Basement');
  const snap = await db.collection('layoutImports').where('basementId', '==', basementId).limit(30).get();
  const imports = snap.docs
    .map((doc) => {
      const data = doc.data();
      const levels = Array.isArray(data.levels) ? data.levels : [];
      return {
        id: doc.id,
        fileName: String(data.fileName ?? ''),
        format: (data.format ?? 'unsupported') as LayoutFormat,
        parser: String(data.parser ?? 'none'),
        status: String(data.status ?? ''),
        createdAt: data.createdAt?.toMillis?.() ?? null,
        levelCount: levels.length,
        bayCount: bayCount(levels),
        publishedAt: data.publishedAt?.toMillis?.() ?? null,
      };
    })
    .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
  return { imports };
});

export const getLayoutImport = defineCallable<{ importId: string }, Record<string, unknown> | null>(
  { region: REGION },
  async (request) => {
    await requirePermission(request, 'parking_layouts.read');
    const importId = requireId(asRecord(request.data).importId, 'Import');
    const snap = await db.collection('layoutImports').doc(importId).get();
    if (!snap.exists) throw notFound('Import not found.');
    return { ...snap.data(), id: snap.id } as Record<string, unknown>;
  },
);

// ── Edit ──────────────────────────────────────────────────────────────────

export const saveLayoutImportEdits = defineCallable<
  { importId: string; levels: unknown },
  { message: string; levels: number; bays: number }
>({ region: REGION }, async (request) => {
  const actor = await requirePermission(request, 'parking_layouts.manage');
  const payload = asRecord(request.data);
  const importId = requireId(payload.importId, 'Import');
  const ref = db.collection('layoutImports').doc(importId);
  const snap = await ref.get();
  if (!snap.exists) throw notFound('Import not found.');
  const current = snap.data() as Record<string, unknown>;

  const validated = validateAiLayout({ levels: payload.levels });
  if (validated.levels.length === 0) throw badRequest('Keep at least one level.');
  const totalBays = bayCount(validated.levels);
  const now = Timestamp.now();
  const batch = db.batch();
  batch.set(ref, { levels: validated.levels, warnings: validated.warnings, updatedAt: now, updatedBy: actor.uid }, { merge: true });
  batch.set(
    newAuditRef(),
    buildAuditEntry({
      actor,
      action: 'layout.import_edited',
      entityType: 'basement',
      entityId: String(current.basementId ?? ''),
      projectId: String(current.projectId ?? ''),
      summary: `Edited imported layout ${String(current.fileName ?? importId)} (${totalBays} bays)`,
      metadata: { importId, levels: validated.levels.length, bays: totalBays },
      request: requestContext(request),
    }),
  );
  await batch.commit();
  return { message: 'Reconstruction edits saved.', levels: validated.levels.length, bays: totalBays };
});

// ── Publish ──────────────────────────────────────────────────────────────

export const publishLayoutImport = defineCallable<
  { importId: string; mappings: Record<string, string | null> },
  { mapped: number; message: string }
>({ region: REGION, timeoutSeconds: 60 }, async (request) => {
  const actor = await requirePermission(request, 'parking_layouts.manage');
  const payload = asRecord(request.data);
  const importId = requireId(payload.importId, 'Import');
  const mappings = asRecord(payload.mappings, 'Mappings');
  const ref = db.collection('layoutImports').doc(importId);
  const snap = await ref.get();
  if (!snap.exists) throw notFound('Import not found.');
  const current = snap.data() as Record<string, unknown>;
  const basementId = requireId(current.basementId, 'Basement');
  const levels = Array.isArray(current.levels) ? (current.levels as { name: string; bays: DetectedBay[] }[]) : [];
  const baysById = new Map<string, DetectedBay>();
  for (const level of levels) for (const bay of level.bays ?? []) baysById.set(bay.id, bay);

  const entries = Object.entries(mappings).filter(([, value]) => typeof value === 'string' && value.length > 0) as [string, string][];
  if (entries.length === 0) throw badRequest('Map at least one detected bay to a BMP parking record.');
  if (entries.length > 1000) throw badRequest('Too many mappings.');

  const slotsSnap = await db.collection('parkingSlots').where('basementId', '==', basementId).get();
  const slotIds = new Set(slotsSnap.docs.map((doc) => doc.id));
  const now = Timestamp.now();
  const updates: { ref: DocumentReference; data: Record<string, unknown> }[] = [];
  for (const [bayId, slotId] of entries) {
    const bay = baysById.get(bayId);
    if (!bay) throw badRequest(`Detected bay ${bayId} no longer exists in this import.`);
    if (!slotIds.has(slotId)) throw badRequest('A mapped parking record does not belong to this basement.');
    updates.push({
      ref: db.collection('parkingSlots').doc(slotId),
      data: {
        model3d: { x: bay.x, y: 0.6, z: bay.z, nodeName: bay.label },
        layoutImportId: importId,
        updatedAt: now,
        updatedBy: actor.uid,
      },
    });
  }

  for (let offset = 0; offset < updates.length; offset += 300) {
    const batch = db.batch();
    for (const entry of updates.slice(offset, offset + 300)) batch.set(entry.ref, entry.data, { merge: true });
    await batch.commit();
  }

  const batch = db.batch();
  batch.set(
    db.collection('basements').doc(basementId),
    {
      layoutReconstruction: {
        importId,
        levels: levels.map((level) => ({ name: level.name, bays: (level.bays ?? []).length })),
        publishedAt: now,
        updatedAt: now,
        updatedBy: actor.uid,
      },
      updatedAt: now,
      updatedBy: actor.uid,
    },
    { merge: true },
  );
  batch.set(
    ref,
    { status: 'published', publishedAt: now, publishedBy: actor.uid, publishedByName: actor.name, updatedAt: now },
    { merge: true },
  );
  batch.set(
    newAuditRef(),
    buildAuditEntry({
      actor,
      action: 'layout.published',
      entityType: 'basement',
      entityId: basementId,
      projectId: String(current.projectId ?? ''),
      summary: `Published layout import ${String(current.fileName ?? importId)}: ${updates.length} bay mapping(s)`,
      metadata: { importId, mapped: updates.length, levels: levels.length },
      request: requestContext(request),
    }),
  );
  await batch.commit();

  return { mapped: updates.length, message: `${updates.length} bay mapping(s) published to the parking inventory.` };
});

// ── READ_LABELS ────────────────────────────────────────────────────────────

/**
 * Reads printed labels from an image/PDF drawing. Returns labels only - it
 * never creates or changes parking geometry.
 */
export const readLayoutLabels = defineCallable<
  { basementId: string; fileName: string; mimeType: string; base64: string; requestId?: string },
  { labels: { text: string; kind: string; x: number; z: number; confidence: number; note: string | null }[]; warnings: string[] }
>({ region: REGION, timeoutSeconds: 120 }, async (request) => {
  const actor = await requirePermission(request, 'parking_layouts.read');
  await consumeRateLimit(actor.uid, 'readLayoutLabels', 20, 3600);
  const payload = asRecord(request.data);
  const basementId = requireId(payload.basementId, 'Basement');
  const basement = await loadBasement(basementId);
  const fileName = sanitizeFileName(requireString(payload.fileName, 'File name', { min: 1, max: 120 })) || 'drawing';
  const mimeType = requireString(payload.mimeType, 'File type', { min: 1, max: 100 }).toLowerCase();
  if (typeof payload.base64 !== 'string' || payload.base64.length === 0) throw badRequest('Please choose a drawing file.');
  if (payload.base64.length > Math.ceil((MAX_LAYOUT_IMPORT_BYTES * 4) / 3) + 2048) throw badRequest('The drawing must be 3 MB or smaller.');
  const buffer = decodeBase64(payload.base64, 'Drawing');
  if (buffer.length === 0) throw badRequest('The drawing file is empty.');
  if (buffer.length > MAX_LAYOUT_IMPORT_BYTES) throw badRequest('The drawing must be 3 MB or smaller.');

  const route = routeLayoutInput(fileName, mimeType, buffer);
  const aiMime = AI_MIME[route.format];
  if (!aiMime) throw badRequest('READ_LABELS accepts a PDF or an image drawing (PNG/JPG/WEBP).');

  const result = await geminiGenerateJsonParts(
    [
      { text: buildLayoutPrompt('READ_LABELS', { fileName }) },
      { inlineData: { mimeType: aiMime, data: buffer.toString('base64') } },
    ],
    { timeoutMs: 60_000 },
  );
  const parsed = parseEngineResponse('READ_LABELS', result.text);
  if (!parsed.ok) {
    throw badRequest(
      `The AI label response was rejected: ${parsed.errors.slice(0, 3).map((error) => `${error.path} ${error.message}`).join('; ')}`,
    );
  }
  const rawLabels = Array.isArray(parsed.value.labels) ? (parsed.value.labels as Record<string, unknown>[]) : [];
  const labels = rawLabels.map((label) => ({
    text: String(label.text ?? '').slice(0, 120),
    kind: typeof label.kind === 'string' ? label.kind : 'other',
    x: Number.isFinite(Number(label.x)) ? Number(label.x) : 0,
    z: Number.isFinite(Number(label.z)) ? Number(label.z) : 0,
    confidence: Math.max(0, Math.min(1, Number(label.confidence) || 0)),
    note: typeof label.note === 'string' ? label.note.slice(0, 200) : null,
  }));

  await newAuditRef()
    .set(
      buildAuditEntry({
        actor,
        action: 'layout.labels_read',
        entityType: 'basement',
        entityId: basementId,
        projectId: basement.projectId,
        summary: `Read ${labels.length} label(s) from ${fileName} (READ_LABELS)`,
        metadata: { labels: labels.length, mode: 'READ_LABELS' },
        request: requestContext(request),
      }),
    )
    .catch(() => undefined);

  return { labels, warnings: parsed.warnings };
});
