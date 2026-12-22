import type { DocumentReference } from 'firebase-admin/firestore';
import { MAX_3D_MODEL_BYTES, REGION, sanitizeFileName } from './config';
import { db, Timestamp } from './firebase';
import { defineCallable } from './https';
import { requestContext, requirePermission } from './guards';
import { buildAuditEntry, newAuditRef } from './audit';
import { deleteFile, downloadFile, saveFile, storageProviderForMode } from './blobStore';
import { requireEditorInventoryAccess } from './inventory';
import { consumeRateLimit } from './rateLimit';
import { geminiGenerateJson, parseGeminiJson } from './gemini';
import { asRecord, decodeBase64, requireId, requireString } from './validate';
import { badRequest, notFound } from './errors';
import type { BasementDoc } from './types';

/**
 * 3D parking model management.
 *
 * Admins/Developers upload a binary glTF (.glb) model for a basement, map
 * parking bays to anchors on that model (manually or with Gemini assistance)
 * and residents/staff can view the model. Model bytes stay in private storage
 * and are only served through authorized callables.
 */

export const ALLOWED_3D_MODEL_MIME = ['model/gltf-binary', 'application/octet-stream'] as const;
const MODEL_CONTENT_TYPE = 'model/gltf-binary';
const MAX_MAPPING_ENTRIES = 1000;
const MODEL_SIZE_LABEL = `${Math.round(MAX_3D_MODEL_BYTES / 1024 / 1024)} MB`;

export interface ModelAnchor {
  x: number;
  y: number;
  z: number;
  nodeName?: string | null;
}

/** Validates a binary glTF container (magic, version 2 and declared length). */
export function validateGlbBuffer(buffer: Buffer): void {
  if (buffer.length < 20) throw badRequest('The 3D model file is empty or truncated.');
  if (buffer.subarray(0, 4).toString('ascii') !== 'glTF') {
    throw badRequest('Only binary glTF (.glb) 3D models are supported.');
  }
  const version = buffer.readUInt32LE(4);
  const declaredLength = buffer.readUInt32LE(8);
  if (version !== 2) throw badRequest('Only glTF 2.0 models are supported.');
  if (declaredLength !== buffer.length) {
    throw badRequest('The 3D model file appears to be corrupted (invalid length header).');
  }
}

/** Validates one mapping anchor. `null` clears the mapping for that bay. */
export function validateAnchor(raw: unknown): ModelAnchor | null {
  if (raw === null || raw === undefined) return null;
  const record = asRecord(raw, '3D anchor');
  const coordinate = (value: unknown): number => {
    const number = Number(value);
    if (!Number.isFinite(number) || Math.abs(number) > 10000) {
      throw badRequest('3D anchor coordinates must be finite numbers.');
    }
    return Math.round(number * 1000) / 1000;
  };
  const nodeName =
    typeof record.nodeName === 'string' && record.nodeName.trim()
      ? record.nodeName.trim().slice(0, 120)
      : null;
  return { x: coordinate(record.x), y: coordinate(record.y), z: coordinate(record.z), nodeName };
}

/** De-duplicated, bounded list of strings from untrusted input. */
export function parseStringList(raw: unknown, label: string, maxItems: number, maxLength: number): string[] {
  if (!Array.isArray(raw)) throw badRequest(`${label} must be a list.`);
  const out = [
    ...new Set(
      raw
        .map((entry) => requireString(entry, label, { min: 1, max: maxLength }).trim())
        .filter(Boolean),
    ),
  ];
  if (out.length > maxItems) throw badRequest(`${label} can contain at most ${maxItems} entries.`);
  return out;
}

async function loadBasement(basementId: string): Promise<BasementDoc> {
  const snap = await db.collection('basements').doc(basementId).get();
  if (!snap.exists) throw notFound('Basement not found.');
  return { ...(snap.data() as BasementDoc), id: snap.id };
}

// ── Upload / replace ────────────────────────────────────────────────────────

export const upload3DModel = defineCallable<
  { basementId: string; fileName: string; contentType: string; base64: string },
  { fileName: string; size: number; message: string }
>({ region: REGION, timeoutSeconds: 120 }, async (request) => {
  const actor = await requirePermission(request, 'parking_layouts.upload');
  await requireEditorInventoryAccess(actor);
  const payload = asRecord(request.data);
  const basementId = requireId(payload.basementId, 'Basement');
  const fileName = sanitizeFileName(requireString(payload.fileName, 'File name', { min: 1, max: 120 })) || 'parking-model.glb';
  if (!fileName.toLowerCase().endsWith('.glb')) throw badRequest('Upload a .glb (binary glTF) 3D model.');
  const contentType = requireString(payload.contentType, 'File type', { min: 1, max: 80 });
  if (!(ALLOWED_3D_MODEL_MIME as readonly string[]).includes(contentType)) {
    throw badRequest('Only .glb 3D models are supported.');
  }
  if (typeof payload.base64 !== 'string' || payload.base64.length === 0) {
    throw badRequest('Please choose a 3D model file.');
  }
  if (payload.base64.length > Math.ceil((MAX_3D_MODEL_BYTES * 4) / 3) + 2048) {
    throw badRequest(`The 3D model must be ${MODEL_SIZE_LABEL} or smaller.`);
  }
  const buffer = decodeBase64(payload.base64, '3D model');
  if (buffer.length === 0) throw badRequest('The 3D model file is empty.');
  if (buffer.length > MAX_3D_MODEL_BYTES) throw badRequest(`The 3D model must be ${MODEL_SIZE_LABEL} or smaller.`);
  validateGlbBuffer(buffer);

  const basement = await loadBasement(basementId);
  const now = Timestamp.now();
  const storagePath = `parkingModels/${basement.projectId}/${basement.blockId}/${basementId}/${now.toMillis()}-${fileName}`;
  await saveFile(storagePath, buffer, {
    contentType: MODEL_CONTENT_TYPE,
    metadata: { basementId, projectId: basement.projectId, blockId: basement.blockId },
  });

  const previous = basement.threeDModel;
  if (previous?.path && previous.path !== storagePath) {
    await deleteFile(previous.path, previous.storageProvider).catch(() => undefined);
  }

  const auditRef = newAuditRef();
  const batch = db.batch();
  batch.set(
    db.collection('basements').doc(basementId),
    {
      threeDModel: {
        path: storagePath,
        fileName,
        contentType: MODEL_CONTENT_TYPE,
        size: buffer.length,
        updatedAt: now,
        updatedBy: actor.uid,
        storageProvider: storageProviderForMode(),
      },
      updatedAt: now,
      updatedBy: actor.uid,
    },
    { merge: true },
  );
  batch.set(
    auditRef,
    buildAuditEntry({
      actor,
      action: 'basement.3d_model_uploaded',
      entityType: 'basement',
      entityId: basementId,
      projectId: basement.projectId,
      summary: `Uploaded 3D parking model "${fileName}" (${buffer.length} bytes) for ${basement.name}`,
      metadata: { fileName, size: buffer.length, storagePath, replaced: Boolean(previous?.path) },
      request: requestContext(request),
    }),
  );
  await batch.commit();

  return { fileName, size: buffer.length, message: '3D parking model saved.' };
});

// ── Read ───────────────────────────────────────────────────────────────────

export const get3DModel = defineCallable<
  { basementId: string },
  { fileName: string; contentType: string; size: number; base64: string; updatedAt: number | null } | null
>({ region: REGION, timeoutSeconds: 120 }, async (request) => {
  await requirePermission(request, 'parking_layouts.read');
  const payload = asRecord(request.data);
  const basementId = requireId(payload.basementId, 'Basement');
  const basement = await loadBasement(basementId);
  const meta = basement.threeDModel;
  if (!meta?.path) return null;
  const buffer = await downloadFile(meta.path, meta.storageProvider);
  return {
    fileName: meta.fileName,
    contentType: meta.contentType,
    size: buffer.length,
    base64: buffer.toString('base64'),
    updatedAt: meta.updatedAt?.toMillis?.() ?? null,
  };
});

// ── Delete ────────────────────────────────────────────────────────────────

export const delete3DModel = defineCallable<{ basementId: string }, { message: string }>(
  { region: REGION },
  async (request) => {
    const actor = await requirePermission(request, 'parking_layouts.manage');
    const payload = asRecord(request.data);
    const basementId = requireId(payload.basementId, 'Basement');
    const basement = await loadBasement(basementId);
    if (!basement.threeDModel?.path) throw notFound('This basement has no 3D model.');
    await deleteFile(basement.threeDModel.path, basement.threeDModel.storageProvider).catch(() => undefined);

    const now = Timestamp.now();
    const auditRef = newAuditRef();
    const batch = db.batch();
    batch.set(db.collection('basements').doc(basementId), { threeDModel: null, updatedAt: now, updatedBy: actor.uid }, { merge: true });
    batch.set(
      auditRef,
      buildAuditEntry({
        actor,
        action: 'basement.3d_model_deleted',
        entityType: 'basement',
        entityId: basementId,
        projectId: basement.projectId,
        summary: `Deleted 3D parking model "${basement.threeDModel.fileName}" from ${basement.name}`,
        metadata: { fileName: basement.threeDModel.fileName, storagePath: basement.threeDModel.path },
        request: requestContext(request),
      }),
    );
    await batch.commit();
    return { message: '3D parking model removed. Existing bay anchors were kept for reference.' };
  },
);

// ── Mapping ───────────────────────────────────────────────────────────────

export const saveParking3DMapping = defineCallable<
  { basementId: string; mapping: Record<string, unknown> },
  { updated: number; cleared: number; message: string }
>({ region: REGION, timeoutSeconds: 60 }, async (request) => {
  const actor = await requirePermission(request, 'parking_layouts.manage');
  const payload = asRecord(request.data);
  const basementId = requireId(payload.basementId, 'Basement');
  const mappingInput = asRecord(payload.mapping, 'Mapping');
  const entries = Object.entries(mappingInput);
  if (entries.length === 0) throw badRequest('There is nothing to save.');
  if (entries.length > MAX_MAPPING_ENTRIES) throw badRequest(`At most ${MAX_MAPPING_ENTRIES} bays can be mapped at once.`);

  await loadBasement(basementId);
  const slotsSnap = await db.collection('parkingSlots').where('basementId', '==', basementId).get();
  const validIds = new Set(slotsSnap.docs.map((doc) => doc.id));

  const updates: { ref: DocumentReference; anchor: ModelAnchor | null }[] = entries.map(([slotId, raw]) => {
    if (!validIds.has(slotId)) throw badRequest(`Parking ${slotId} does not belong to this basement.`);
    return { ref: db.collection('parkingSlots').doc(slotId), anchor: validateAnchor(raw) };
  });

  const now = Timestamp.now();
  let updated = 0;
  let cleared = 0;
  for (let offset = 0; offset < updates.length; offset += 300) {
    const chunk = updates.slice(offset, offset + 300);
    const batch = db.batch();
    for (const entry of chunk) {
      batch.set(
        entry.ref,
        { model3d: entry.anchor, updatedAt: now, updatedBy: actor.uid },
        { merge: true },
      );
      if (entry.anchor) updated += 1;
      else cleared += 1;
    }
    await batch.commit();
  }

  await newAuditRef()
    .set(
      buildAuditEntry({
        actor,
        action: 'parking.model_mapping_saved',
        entityType: 'basement',
        entityId: basementId,
        summary: `Saved 3D bay mapping (${updated} anchored, ${cleared} cleared)`,
        metadata: { updated, cleared },
        request: requestContext(request),
      }),
    )
    .catch(() => undefined);

  return { updated, cleared, message: `${updated} bay(s) mapped, ${cleared} cleared.` };
});

// ── Gemini-assisted mapping ───────────────────────────────────────────────

export interface MappingSuggestion {
  parkingNumber: string;
  nodeName: string;
  confidence: number;
}

export const suggestParking3DMapping = defineCallable<
  { basementId: string; nodeNames: string[]; parkingNumbers: string[] },
  { matches: MappingSuggestion[]; model: string; message: string }
>({ region: REGION, timeoutSeconds: 60 }, async (request) => {
  const actor = await requirePermission(request, 'parking_layouts.manage');
  await consumeRateLimit(actor.uid, 'suggestParking3DMapping', 10, 3600);
  const payload = asRecord(request.data);
  const basementId = requireId(payload.basementId, 'Basement');
  const nodeNames = parseStringList(payload.nodeNames, 'Node names', 500, 120);
  const parkingNumbers = parseStringList(payload.parkingNumbers, 'Parking numbers', 500, 60);
  if (nodeNames.length === 0 || parkingNumbers.length === 0) {
    throw badRequest('Load the 3D model and provide parking bays before asking for suggestions.');
  }
  await loadBasement(basementId);

  const prompt = [
    'You match residential parking bay numbers to named nodes of a 3D parking model.',
    'Use only exact values from the two lists below. Omit a parking number when no node is a plausible match.',
    'Return JSON exactly in this shape: {"matches":[{"parkingNumber":"A-101","nodeName":"node_name","confidence":0.9}]}',
    'confidence is a number between 0 and 1. Never invent names.',
    `Parking numbers: ${JSON.stringify(parkingNumbers)}`,
    `Node names: ${JSON.stringify(nodeNames)}`,
  ].join('\n');

  const { text, model } = await geminiGenerateJson(prompt);
  const parsed = parseGeminiJson<{ matches?: unknown }>(text);
  const rawMatches = Array.isArray(parsed.matches) ? parsed.matches : [];
  const nodeSet = new Set(nodeNames);
  const parkingSet = new Set(parkingNumbers);
  const usedNodes = new Set<string>();
  const matches: MappingSuggestion[] = [];

  for (const entry of rawMatches) {
    if (!entry || typeof entry !== 'object') continue;
    const record = entry as Record<string, unknown>;
    const parkingNumber = typeof record.parkingNumber === 'string' ? record.parkingNumber.trim() : '';
    const nodeName = typeof record.nodeName === 'string' ? record.nodeName.trim() : '';
    const confidence = Math.max(0, Math.min(1, Number(record.confidence) || 0));
    if (!parkingSet.has(parkingNumber) || !nodeSet.has(nodeName)) continue;
    if (usedNodes.has(nodeName) || matches.some((m) => m.parkingNumber === parkingNumber)) continue;
    usedNodes.add(nodeName);
    matches.push({ parkingNumber, nodeName, confidence: Math.round(confidence * 100) / 100 });
  }

  await newAuditRef()
    .set(
      buildAuditEntry({
        actor,
        action: 'parking.model_mapping_suggested',
        entityType: 'basement',
        entityId: basementId,
        summary: `Gemini suggested ${matches.length} 3D mapping(s)`,
        metadata: { model, requested: parkingNumbers.length, suggested: matches.length },
        request: requestContext(request),
      }),
    )
    .catch(() => undefined);

  return { matches, model, message: `${matches.length} suggestion(s) generated by ${model}. Review before saving.` };
});
