import {
  ALLOWED_LAYOUT_IMAGE_MIME,
  MAX_IMPORT_ROWS,
  MAX_LAYOUT_IMAGE_BYTES,
  REGION,
  SLOT_TYPES,
  sanitizeFileName,
  type SlotType,
} from './config';
import { db, Timestamp } from './firebase';
import { defineCallable } from './https';
import { deleteFile, downloadFile, saveFile, storageProviderForMode } from './blobStore';
import { assertFileSignature } from './fileSignatures';
import { requestContext, requirePermission, type Actor } from './guards';
import { buildAuditEntry, newAuditRef } from './audit';
import { getPermissionSettings } from './settings';
import {
  asRecord,
  decodeBase64,
  normalizeParkingNumber,
  optionalBoolean,
  optionalNumber,
  optionalString,
  requireBoolean,
  requireEnum,
  requireId,
  requireNumber,
  requireString,
} from './validate';
import {
  alreadyExists,
  badRequest,
  failedPrecondition,
  notFound,
  permissionDenied,
} from './errors';
import type { BasementDoc, BlockDoc, ProjectDoc, SlotDoc } from './types';

// ── Helpers ─────────────────────────────────────────────────────────────────

export interface SlotFields {
  parkingNumber: string;
  slotType: SlotType;
  floorOrZone: string;
  row: number;
  col: number;
  dimensions: string;
  notes: string;
}

const SLOT_TYPE_ALIASES: Record<string, SlotType> = {
  standard: 'standard',
  car: 'standard',
  normal: 'standard',
  compact: 'compact',
  small: 'compact',
  suv: 'suv',
  large: 'suv',
  ev: 'ev',
  electric: 'ev',
  charging: 'ev',
  accessible: 'accessible',
  handicap: 'accessible',
  handicapped: 'accessible',
  disabled: 'accessible',
  two_wheeler: 'two_wheeler',
  'two wheeler': 'two_wheeler',
  twowheeler: 'two_wheeler',
  bike: 'two_wheeler',
  '2w': 'two_wheeler',
  visitor: 'visitor',
  guest: 'visitor',
};

export function parseSlotType(value: unknown): SlotType {
  if (value === undefined || value === null || value === '') return 'standard';
  if (typeof value !== 'string') throw badRequest('Slot type is invalid.');
  const key = value.trim().toLowerCase().replace(/[\s-]+/g, '_');
  const mapped = SLOT_TYPE_ALIASES[key] ?? SLOT_TYPE_ALIASES[key.replace(/_/g, ' ')];
  if (!mapped || !SLOT_TYPES.includes(mapped)) {
    throw badRequest(`Slot type "${value}" is not recognised. Use standard, compact, suv, ev, accessible, two_wheeler or visitor.`);
  }
  return mapped;
}

function parseSlotFields(input: Record<string, unknown>): SlotFields {
  return {
    parkingNumber: normalizeParkingNumber(input.parkingNumber),
    slotType: parseSlotType(input.slotType),
    floorOrZone: optionalString(input.floorOrZone, 'Zone', { max: 40 }) || 'Zone A',
    row: requireNumber(input.row, 'Row', { min: 1, max: 60, integer: true }),
    col: requireNumber(input.col, 'Column', { min: 1, max: 80, integer: true }),
    dimensions: optionalString(input.dimensions, 'Dimensions', { max: 30 }),
    notes: optionalString(input.notes, 'Notes', { max: 300 }),
  };
}

const coordKey = (zone: string, row: number, col: number) =>
  `${zone.trim().toLowerCase()}|${row}|${col}`;

async function assertSlotUnique(
  basementId: string,
  fields: SlotFields,
  excludeId?: string,
): Promise<void> {
  const snap = await db.collection('parkingSlots').where('basementId', '==', basementId).get();
  const key = coordKey(fields.floorOrZone, fields.row, fields.col);
  for (const doc of snap.docs) {
    if (doc.id === excludeId) continue;
    const slot = doc.data() as SlotDoc;
    if (slot.parkingNumber.toUpperCase() === fields.parkingNumber) {
      throw alreadyExists(`Parking number ${fields.parkingNumber} already exists in this basement.`);
    }
    if (coordKey(slot.floorOrZone || 'Zone A', slot.row, slot.col) === key) {
      throw alreadyExists(
        `Grid position ${fields.floorOrZone} · row ${fields.row} · column ${fields.col} is already occupied by parking ${slot.parkingNumber}.`,
      );
    }
  }
}

export async function requireEditorInventoryAccess(actor: Actor): Promise<void> {
  if (actor.role !== 'editor') return;
  const perms = await getPermissionSettings();
  if (!perms.editorCanManageInventory) {
    throw permissionDenied('Parking inventory changes have been disabled for Editor accounts by the Developer.');
  }
}

export function buildNewSlot(
  id: string,
  parkingId: string,
  ids: { projectId: string; blockId: string; basementId: string },
  fields: SlotFields,
  actor: Actor,
  now: Timestamp,
): SlotDoc {
  return {
    id,
    parkingId,
    projectId: ids.projectId,
    blockId: ids.blockId,
    basementId: ids.basementId,
    parkingNumber: fields.parkingNumber,
    slotType: fields.slotType,
    floorOrZone: fields.floorOrZone,
    row: fields.row,
    col: fields.col,
    dimensions: fields.dimensions,
    notes: fields.notes,
    status: 'available',
    isActive: true,
    lockedBy: null,
    lockedAt: null,
    lockExpiresAt: null,
    pendingUserId: null,
    pendingExpiresAt: null,
    activeBookingId: null,
    allocatedTo: null,
    allocatedCustomerName: null,
    allocatedAt: null,
    allocationId: null,
    statusNote: null,
    statusUpdatedAt: null,
    statusUpdatedBy: null,
    createdAt: now,
    updatedAt: now,
    createdBy: actor.uid,
    updatedBy: actor.uid,
  };
}

async function loadHierarchy(projectId: string, blockId: string, basementId: string) {
  const [projectSnap, blockSnap, basementSnap] = await Promise.all([
    db.collection('projects').doc(projectId).get(),
    db.collection('blocks').doc(blockId).get(),
    db.collection('basements').doc(basementId).get(),
  ]);
  const project = projectSnap.data() as ProjectDoc | undefined;
  const block = blockSnap.data() as BlockDoc | undefined;
  const basement = basementSnap.data() as BasementDoc | undefined;
  if (!project) throw notFound('The selected project no longer exists.');
  if (!block || block.projectId !== projectId) throw notFound('The selected block was not found in this project.');
  if (!basement || basement.blockId !== blockId || basement.projectId !== projectId) {
    throw notFound('The selected basement was not found in this block.');
  }
  return { project, block, basement };
}

// ── saveSlot ────────────────────────────────────────────────────────────────

export const saveSlot = defineCallable<
  { slot: Record<string, unknown> },
  { id: string; message: string }
>({ region: REGION }, async (request) => {
  const actor = await requirePermission(request, 'parking_inventory.manage');
  await requireEditorInventoryAccess(actor);
  const payload = asRecord(request.data);
  const input = asRecord(payload.slot, 'Slot');
  const id = input.id ? requireId(input.id, 'Slot id') : undefined;
  const now = Timestamp.now();

  if (id) {
    const ref = db.collection('parkingSlots').doc(id);
    const snap = await ref.get();
    if (!snap.exists) throw notFound('Parking slot not found.');
    const existing = snap.data() as SlotDoc;

    for (const key of ['projectId', 'blockId', 'basementId'] as const) {
      if (typeof input[key] === 'string' && input[key] !== existing[key]) {
        throw failedPrecondition(
          'Parking slots cannot be moved between projects, blocks or basements. Create a new slot in the target basement instead.',
        );
      }
    }

    const fields = parseSlotFields(input);
    const desiredActive = optionalBoolean(input.isActive, 'Active status');
    await assertSlotUnique(existing.basementId, fields, id);

    const update: Record<string, unknown> = {
      ...fields,
      updatedAt: now,
      updatedBy: actor.uid,
    };

    if (desiredActive !== undefined && desiredActive !== existing.isActive) {
      if (request.auth && actor.role === 'editor') {
        throw permissionDenied(
          'Only Administrators or Developers can deactivate or reactivate parking slots.',
        );
      }
      if (!desiredActive) {
        if (!['available', 'unavailable'].includes(existing.status)) {
          throw failedPrecondition(
            `This slot is currently "${existing.status}". Release or revoke the active lock, booking or allocation before deactivating it.`,
          );
        }
        Object.assign(update, {
          isActive: false,
          status: 'unavailable',
          statusNote: 'Deactivated',
          statusUpdatedAt: now,
          statusUpdatedBy: actor.uid,
        });
      } else {
        update.isActive = true;
        if (existing.status === 'unavailable') {
          Object.assign(update, {
            status: 'available',
            statusNote: null,
            statusUpdatedAt: now,
            statusUpdatedBy: actor.uid,
          });
        }
      }
    }

    const auditRef = newAuditRef();
    const batch = db.batch();
    batch.set(ref, update, { merge: true });
    batch.set(
      auditRef,
      buildAuditEntry({
        actor,
        action: 'slot.updated',
        entityType: 'parkingSlot',
        entityId: id,
        projectId: existing.projectId,
        summary: `Updated parking ${existing.parkingNumber} → ${fields.parkingNumber} (${fields.slotType}, ${fields.floorOrZone} R${fields.row}C${fields.col})`,
        metadata: {
          before: {
            parkingNumber: existing.parkingNumber,
            slotType: existing.slotType,
            floorOrZone: existing.floorOrZone,
            row: existing.row,
            col: existing.col,
            dimensions: existing.dimensions,
            notes: existing.notes,
            isActive: existing.isActive,
          },
          after: { ...fields, isActive: update.isActive ?? existing.isActive },
        },
        request: requestContext(request),
      }),
    );
    await batch.commit();
    return { id, message: `Parking ${fields.parkingNumber} updated successfully.` };
  }

  // Create
  const projectId = requireId(input.projectId, 'Project');
  const blockId = requireId(input.blockId, 'Block');
  const basementId = requireId(input.basementId, 'Basement');
  const fields = parseSlotFields(input);
  if (input.isActive === false) {
    throw badRequest('New parking slots are created as active. You can deactivate the slot afterwards.');
  }
  const { project, block, basement } = await loadHierarchy(projectId, blockId, basementId);
  if (basement.status !== 'active') {
    throw failedPrecondition('Activate the basement before adding parking slots to it.');
  }
  await assertSlotUnique(basementId, fields);

  const ref = db.collection('parkingSlots').doc();
  const parkingId = [project.code, block.code, basement.code, fields.parkingNumber.replace(/\s+/g, '')].join('-');
  const slot = buildNewSlot(ref.id, parkingId, { projectId, blockId, basementId }, fields, actor, now);

  const auditRef = newAuditRef();
  const batch = db.batch();
  batch.set(ref, slot);
  batch.set(
    auditRef,
    buildAuditEntry({
      actor,
      action: 'slot.created',
      entityType: 'parkingSlot',
      entityId: ref.id,
      projectId,
      summary: `Added parking ${fields.parkingNumber} (${fields.slotType}) to ${block.name} · ${basement.name}`,
      metadata: { parkingId, parkingNumber: fields.parkingNumber, slotType: fields.slotType, row: fields.row, col: fields.col, floorOrZone: fields.floorOrZone },
      request: requestContext(request),
    }),
  );
  await batch.commit();
  return { id: ref.id, message: `Parking ${fields.parkingNumber} added successfully.` };
});

// ── deleteSlot ──────────────────────────────────────────────────────────────

export const deleteSlot = defineCallable<{ slotId: string }, { message: string }>(
  { region: REGION },
  async (request) => {
    const payload = asRecord(request.data);
    const slotId = requireId(payload.slotId, 'Slot id');
    const actor = await requirePermission(request, 'parking_inventory.delete');
    const ref = db.collection('parkingSlots').doc(slotId);
    const snap = await ref.get();
    if (!snap.exists) throw notFound('Parking slot not found.');
    const slot = snap.data() as SlotDoc;
    if (!['available', 'unavailable'].includes(slot.status) || slot.activeBookingId) {
      throw failedPrecondition(
        `Parking ${slot.parkingNumber} cannot be deleted while its status is "${slot.status}". Release or revoke its lock, booking or allocation first.`,
      );
    }
    const activeBooking = await db
      .collection('bookings')
      .where('slotId', '==', slotId)
      .where('isActive', '==', true)
      .limit(1)
      .get();
    if (!activeBooking.empty) {
      throw failedPrecondition('This slot is referenced by an active booking. Resolve the booking before deleting it.');
    }

    const auditRef = newAuditRef();
    const batch = db.batch();
    batch.delete(ref);
    batch.set(
      auditRef,
      buildAuditEntry({
        actor,
        action: 'slot.deleted',
        entityType: 'parkingSlot',
        entityId: slotId,
        projectId: slot.projectId,
        summary: `Deleted parking ${slot.parkingNumber} (${slot.parkingId})`,
        metadata: { parkingNumber: slot.parkingNumber, basementId: slot.basementId, status: slot.status },
        request: requestContext(request),
      }),
    );
    await batch.commit();
    return { message: `Parking ${slot.parkingNumber} deleted.` };
  },
);

// ── bulkImportSlots ─────────────────────────────────────────────────────────

interface ImportRowResult {
  row: number;
  message: string;
}

export interface BulkImportResult {
  created: number;
  updated: number;
  skipped: number;
  total: number;
  errorCount: number;
  errors: ImportRowResult[];
  message: string;
}

export const bulkImportSlots = defineCallable<
  {
    projectId: string;
    blockId: string;
    basementId: string;
    mode: 'skip' | 'update';
    rows: Record<string, unknown>[];
  },
  BulkImportResult
>({ region: REGION, timeoutSeconds: 120 }, async (request) => {
  const actor = await requirePermission(request, 'parking_inventory.import');
  const payload = asRecord(request.data);
  const projectId = requireId(payload.projectId, 'Project');
  const blockId = requireId(payload.blockId, 'Block');
  const basementId = requireId(payload.basementId, 'Basement');
  const mode = requireEnum(payload.mode ?? 'skip', 'Import mode', ['skip', 'update'] as const);
  if (!Array.isArray(payload.rows) || payload.rows.length === 0) {
    throw badRequest('The import file contains no data rows.');
  }
  if (payload.rows.length > MAX_IMPORT_ROWS) {
    throw badRequest(`A single import can contain at most ${MAX_IMPORT_ROWS} rows. Split the file and try again.`);
  }
  const { project, block, basement } = await loadHierarchy(projectId, blockId, basementId);
  if (basement.status !== 'active') {
    throw failedPrecondition('Activate the basement before importing parking slots into it.');
  }

  const now = Timestamp.now();
  const existingSnap = await db.collection('parkingSlots').where('basementId', '==', basementId).get();
  const byNumber = new Map<string, SlotDoc>();
  const coordOwner = new Map<string, string>();
  for (const doc of existingSnap.docs) {
    const slot = doc.data() as SlotDoc;
    byNumber.set(slot.parkingNumber.toUpperCase(), slot);
    coordOwner.set(coordKey(slot.floorOrZone || 'Zone A', slot.row, slot.col), slot.parkingNumber.toUpperCase());
  }

  const seenInFile = new Map<string, number>();
  const ops: { ref: FirebaseFirestore.DocumentReference; data: Record<string, unknown>; merge: boolean }[] = [];
  const errors: ImportRowResult[] = [];
  let created = 0;
  let updated = 0;
  let skipped = 0;

  payload.rows.forEach((rawRow, index) => {
    const row = (rawRow && typeof rawRow === 'object' ? rawRow : {}) as Record<string, unknown>;
    const rowNumber = typeof row.rowNumber === 'number' && Number.isFinite(row.rowNumber) ? row.rowNumber : index + 2;
    try {
      const parkingNumber = normalizeParkingNumber(row.parkingNumber);
      const firstSeen = seenInFile.get(parkingNumber);
      if (firstSeen !== undefined) {
        throw badRequest(`Duplicate parking number ${parkingNumber} in the file (first seen on row ${firstSeen}).`);
      }
      const slotType = parseSlotType(row.slotType);
      const floorOrZone = optionalString(row.floorOrZone ?? row.zone, 'Zone', { max: 40 }) || 'Zone A';
      const gridRow = requireNumber(row.row ?? row.gridRow, 'Row', { min: 1, max: 60, integer: true });
      const col = requireNumber(row.col ?? row.gridCol ?? row.column, 'Column', { min: 1, max: 80, integer: true });
      const dimensions = optionalString(row.dimensions, 'Dimensions', { max: 30 });
      const notes = optionalString(row.notes, 'Notes', { max: 300 });
      const key = coordKey(floorOrZone, gridRow, col);
      const existing = byNumber.get(parkingNumber);

      if (existing) {
        if (mode === 'skip') {
          skipped += 1;
          seenInFile.set(parkingNumber, rowNumber);
          return;
        }
        const owner = coordOwner.get(key);
        if (owner && owner !== parkingNumber) {
          throw alreadyExists(`Grid position ${floorOrZone} · row ${gridRow} · column ${col} is already used by parking ${owner}.`);
        }
        const oldKey = coordKey(existing.floorOrZone || 'Zone A', existing.row, existing.col);
        if (coordOwner.get(oldKey) === parkingNumber) coordOwner.delete(oldKey);
        coordOwner.set(key, parkingNumber);
        ops.push({
          ref: db.collection('parkingSlots').doc(existing.id),
          data: { slotType, floorOrZone, row: gridRow, col, dimensions, notes, updatedAt: now, updatedBy: actor.uid },
          merge: true,
        });
        updated += 1;
        seenInFile.set(parkingNumber, rowNumber);
        return;
      }

      const owner = coordOwner.get(key);
      if (owner) {
        throw alreadyExists(`Grid position ${floorOrZone} · row ${gridRow} · column ${col} is already used by parking ${owner}.`);
      }
      const ref = db.collection('parkingSlots').doc();
      const fields: SlotFields = { parkingNumber, slotType, floorOrZone, row: gridRow, col, dimensions, notes };
      const parkingId = [project.code, block.code, basement.code, parkingNumber.replace(/\s+/g, '')].join('-');
      const slot = buildNewSlot(ref.id, parkingId, { projectId, blockId, basementId }, fields, actor, now);
      ops.push({ ref, data: slot as unknown as Record<string, unknown>, merge: false });
      byNumber.set(parkingNumber, slot);
      coordOwner.set(key, parkingNumber);
      created += 1;
      seenInFile.set(parkingNumber, rowNumber);
    } catch (error) {
      errors.push({ row: rowNumber, message: error instanceof Error ? error.message : 'Invalid row.' });
    }
  });

  // Commit in chunks (Firestore allows max 500 writes per batch).
  const CHUNK = 400;
  for (let i = 0; i < ops.length; i += CHUNK) {
    const batch = db.batch();
    for (const op of ops.slice(i, i + CHUNK)) {
      batch.set(op.ref, op.data, { merge: op.merge });
    }
    await batch.commit();
  }

  const summary = `Imported parking slots into ${block.name} · ${basement.name}: ${created} created, ${updated} updated, ${skipped} skipped, ${errors.length} failed`;
  const auditRef = newAuditRef();
  await auditRef.set(
    buildAuditEntry({
      actor,
      action: 'inventory.imported',
      entityType: 'basement',
      entityId: basementId,
      projectId,
      summary,
      metadata: { projectId, blockId, basementId, mode, created, updated, skipped, errorCount: errors.length, total: payload.rows.length },
      request: requestContext(request),
    }),
  );

  return {
    created,
    updated,
    skipped,
    total: payload.rows.length,
    errorCount: errors.length,
    errors: errors.slice(0, 100),
    message: summary,
  };
});

// ── overrideSlot ────────────────────────────────────────────────────────────

export const overrideSlot = defineCallable<
  { slotId: string; action: 'reserve' | 'mark_unavailable' | 'mark_available' | 'mark_occupied'; note?: string },
  { status: string; message: string }
>({ region: REGION }, async (request) => {
  const actor = await requirePermission(request, 'parking_inventory.update');
  const payload = asRecord(request.data);
  const slotId = requireId(payload.slotId, 'Slot id');
  const action = requireEnum(payload.action, 'Action', ['reserve', 'mark_unavailable', 'mark_available', 'mark_occupied'] as const);
  const note = optionalString(payload.note, 'Note', { max: 200 });
  const now = Timestamp.now();

  const result = await db.runTransaction(async (tx) => {
    const ref = db.collection('parkingSlots').doc(slotId);
    const snap = await tx.get(ref);
    if (!snap.exists) throw notFound('Parking slot not found.');
    const slot = snap.data() as SlotDoc;

    let nextStatus: SlotDoc['status'];
    let auditAction: string;
    let summary: string;

    switch (action) {
      case 'reserve':
        if (slot.status !== 'available') throw failedPrecondition(`Only available slots can be reserved (current status: ${slot.status}).`);
        nextStatus = 'reserved';
        auditAction = 'slot.reserved';
        summary = `Reserved parking ${slot.parkingNumber}${note ? ` — ${note}` : ''}`;
        break;
      case 'mark_unavailable':
        if (!['available', 'reserved'].includes(slot.status)) throw failedPrecondition(`Only available or reserved slots can be marked unavailable (current status: ${slot.status}).`);
        nextStatus = 'unavailable';
        auditAction = 'slot.marked_unavailable';
        summary = `Marked parking ${slot.parkingNumber} unavailable${note ? ` — ${note}` : ''}`;
        break;
      case 'mark_available':
        if (!['reserved', 'unavailable'].includes(slot.status)) throw failedPrecondition(`Only reserved or unavailable slots can be released back to available (current status: ${slot.status}). To release an allocation, use Revoke Allocation.`);
        nextStatus = 'available';
        auditAction = 'slot.marked_available';
        summary = `Released parking ${slot.parkingNumber} back to available${note ? ` — ${note}` : ''}`;
        break;
      case 'mark_occupied':
        if (slot.status !== 'allocated') throw failedPrecondition(`Only allocated slots can be marked occupied (current status: ${slot.status}).`);
        nextStatus = 'occupied';
        auditAction = 'slot.marked_occupied';
        summary = `Recorded handover — parking ${slot.parkingNumber} is now occupied${note ? ` — ${note}` : ''}`;
        break;
    }

    const auditRef = newAuditRef();
    tx.set(
      ref,
      {
        status: nextStatus,
        isActive: action === 'mark_available' ? true : slot.isActive,
        statusNote: action === 'reserve' || action === 'mark_unavailable' ? (note || null) : null,
        statusUpdatedAt: now,
        statusUpdatedBy: actor.uid,
        updatedAt: now,
        updatedBy: actor.uid,
      },
      { merge: true },
    );
    tx.set(
      auditRef,
      buildAuditEntry({
        actor,
        action: auditAction,
        entityType: 'parkingSlot',
        entityId: slotId,
        projectId: slot.projectId,
        summary,
        metadata: { previousStatus: slot.status, newStatus: nextStatus, note: note || null },
        request: requestContext(request),
      }),
    );
    return { parkingNumber: slot.parkingNumber, previousStatus: slot.status, status: nextStatus };
  });

  return {
    status: result.status,
    message: `Parking ${result.parkingNumber} is now ${result.status.replace('_', ' ')}.`,
  };
});

// ── Layout reference image ──────────────────────────────────────────────────

export const uploadLayoutReference = defineCallable<
  { basementId: string; fileName: string; contentType: string; base64: string },
  { fileName: string; message: string }
>({ region: REGION, timeoutSeconds: 60 }, async (request) => {
  const actor = await requirePermission(request, 'parking_layouts.upload');
  await requireEditorInventoryAccess(actor);
  const payload = asRecord(request.data);
  const basementId = requireId(payload.basementId, 'Basement');
  const fileName = sanitizeFileName(requireString(payload.fileName, 'File name', { min: 1, max: 120 })) || 'layout-reference';
  const contentType = requireEnum(payload.contentType, 'File type', ALLOWED_LAYOUT_IMAGE_MIME as unknown as readonly string[]);
  if (typeof payload.base64 !== 'string' || payload.base64.length === 0) throw badRequest('Please choose an image to upload.');
  if (payload.base64.length > Math.ceil((MAX_LAYOUT_IMAGE_BYTES * 4) / 3) + 1024) {
    throw badRequest('The layout reference image must be 2 MB or smaller.');
  }
  const buffer = decodeBase64(payload.base64, 'Image');
  if (buffer.length === 0) throw badRequest('The uploaded image is empty.');
  if (buffer.length > MAX_LAYOUT_IMAGE_BYTES) throw badRequest('The layout reference image must be 2 MB or smaller.');
  assertFileSignature(buffer, contentType, 'layout image');

  const basementRef = db.collection('basements').doc(basementId);
  const snap = await basementRef.get();
  if (!snap.exists) throw notFound('Basement not found.');
  const basement = snap.data() as BasementDoc;
  const now = Timestamp.now();
  const ext = contentType === 'image/png' ? '.png' : contentType === 'image/webp' ? '.webp' : '.jpg';
  const storagePath = `layoutReferences/${basement.projectId}/${basement.blockId}/${basementId}/${now.toMillis()}-${fileName.replace(/\.[^.]+$/, '')}${ext}`;

  await saveFile(storagePath, buffer, {
    contentType,
    metadata: { basementId, projectId: basement.projectId, blockId: basement.blockId },
  });
  if (basement.layoutReference?.path && basement.layoutReference.path !== storagePath) {
    await deleteFile(basement.layoutReference.path, basement.layoutReference.storageProvider).catch(() => undefined);
  }

  const auditRef = newAuditRef();
  const batch = db.batch();
  batch.set(
    basementRef,
    {
      layoutReference: { path: storagePath, fileName, contentType, size: buffer.length, updatedAt: now, updatedBy: actor.uid, storageProvider: storageProviderForMode() },
      updatedAt: now,
      updatedBy: actor.uid,
    },
    { merge: true },
  );
  batch.set(
    auditRef,
    buildAuditEntry({
      actor,
      action: 'basement.layout_uploaded',
      entityType: 'basement',
      entityId: basementId,
      projectId: basement.projectId,
      summary: `Uploaded layout reference "${fileName}" for ${basement.name}`,
      metadata: { fileName, contentType, size: buffer.length, blockId: basement.blockId },
      request: requestContext(request),
    }),
  );
  await batch.commit();
  return { fileName, message: 'Layout reference image uploaded.' };
});

export const getLayoutReference = defineCallable<
  { basementId: string },
  { fileName: string; contentType: string; base64: string } | null
>({ region: REGION }, async (request) => {
  await requirePermission(request, 'parking_layouts.download');
  const payload = asRecord(request.data);
  const basementId = requireId(payload.basementId, 'Basement');
  const snap = await db.collection('basements').doc(basementId).get();
  if (!snap.exists) throw notFound('Basement not found.');
  const basement = snap.data() as BasementDoc;
  const ref = basement.layoutReference;
  if (!ref?.path) return null;
  try {
    const buffer = await downloadFile(ref.path, ref.storageProvider);
    return { fileName: ref.fileName, contentType: ref.contentType, base64: buffer.toString('base64') };
  } catch {
    return null;
  }
});

// Silence unused import warning for optionalNumber while keeping validator handy.
void optionalNumber;
void requireBoolean;
