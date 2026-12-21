import { randomUUID } from 'node:crypto';
import type { DocumentReference } from 'firebase-admin/firestore';
import { REGION } from './config';
import { db, Timestamp } from './firebase';
import { defineCallable } from './https';
import { requestContext, requirePermission } from './guards';
import { buildAuditEntry, newAuditRef } from './audit';
import { buildNewSlot, type SlotFields } from './inventory';
import { asRecord, optionalNumber, requireId, requireString } from './validate';
import { badRequest, failedPrecondition, notFound } from './errors';
import type {
  BasementDoc,
  BlockDoc,
  ProjectDoc,
  ResidentialUnitRow,
  SlotDoc,
} from './types';

/**
 * Residential unit configuration and automatic parking-inventory generation.
 *
 * - Configuration is stored on the block (`residentialConfig.rows`).
 * - Generation derives the requirement from the configuration, compares it
 *   with bays that were themselves generated (`generatedFromConfig`), and only
 *   creates the missing difference. Nothing is ever deleted or overwritten.
 * - Basement capacity is authoritative: a generation can never exceed it.
 * - A block-level lock prevents duplicate concurrent generation; slot ids are
 *   deterministic so a retry can never create the same bay twice.
 */

const UNIT_TYPE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 +-]{0,29}$/;
const MAX_TOTAL_BAYS = 2000;

export function normalizeUnitType(raw: unknown): string {
  const value = requireString(raw, 'Unit type', { min: 1, max: 30 }).trim();
  if (!UNIT_TYPE_PATTERN.test(value)) throw badRequest('Unit type may use letters, numbers, spaces, + or -.');
  const bhk = value.match(/^(\d{1,2})\s*BHK$/i);
  return bhk ? `${Number(bhk[1])} BHK` : value.toUpperCase();
}

export function unitTypeCode(unitType: string): string {
  return unitType.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 8) || 'UNIT';
}

function parseRows(raw: unknown): ResidentialUnitRow[] {
  if (!Array.isArray(raw)) throw badRequest('Residential units must be a list.');
  if (raw.length > 20) throw badRequest('At most 20 unit types can be configured per block.');

  const seenTypes = new Set<string>();
  const seenNumbers = new Set<string>();
  const rows = raw.map((entry, index) => {
    const row = asRecord(entry, `Unit row ${index + 1}`);
    const unitType = normalizeUnitType(row.unitType);
    if (seenTypes.has(unitType)) throw badRequest(`Unit type ${unitType} is configured more than once.`);
    seenTypes.add(unitType);

    const parkingPerUnit =
      optionalNumber(row.parkingPerUnit, `Parking per unit (${unitType})`, { min: 0, max: 10, integer: true }) ?? 0;

    let unitNumbers: string[] = [];
    if (Array.isArray(row.unitNumbers)) {
      unitNumbers = [...new Set(
        row.unitNumbers.map((number) =>
          requireString(number, `Unit number (${unitType})`, { min: 1, max: 20 }).trim().toUpperCase(),
        ),
      )];
      for (const number of unitNumbers) {
        if (seenNumbers.has(number)) throw badRequest(`Unit number ${number} is listed more than once.`);
        seenNumbers.add(number);
      }
    }

    const count =
      unitNumbers.length > 0
        ? unitNumbers.length
        : optionalNumber(row.count, `Number of units (${unitType})`, { min: 0, max: 999, integer: true }) ?? 0;

    return {
      id: typeof row.id === 'string' && row.id.trim() ? row.id.trim().slice(0, 40) : `${unitTypeCode(unitType)}-${index + 1}`,
      unitType,
      count,
      unitNumbers,
      parkingPerUnit,
    };
  });

  const total = rows.reduce((sum, row) => sum + row.count * row.parkingPerUnit, 0);
  if (total > MAX_TOTAL_BAYS) throw badRequest(`The total parking requirement cannot exceed ${MAX_TOTAL_BAYS} bays per block.`);
  return rows;
}

interface BlockContext {
  block: BlockDoc;
  project: ProjectDoc;
  basements: BasementDoc[];
  slots: SlotDoc[];
}

async function loadBlockContext(blockId: string): Promise<BlockContext> {
  const blockSnap = await db.collection('blocks').doc(blockId).get();
  if (!blockSnap.exists) throw notFound('Block not found.');
  const block = { ...(blockSnap.data() as BlockDoc), id: blockSnap.id };
  const projectSnap = await db.collection('projects').doc(block.projectId).get();
  if (!projectSnap.exists) throw notFound('The project for this block no longer exists.');
  const project = { ...(projectSnap.data() as ProjectDoc), id: projectSnap.id };
  const [basementsSnap, slotsSnap] = await Promise.all([
    db.collection('basements').where('blockId', '==', blockId).get(),
    db.collection('parkingSlots').where('blockId', '==', blockId).get(),
  ]);
  return {
    block,
    project,
    basements: basementsSnap.docs
      .map((doc) => ({ ...(doc.data() as BasementDoc), id: doc.id }))
      .sort((a, b) => (b.level ?? -1) - (a.level ?? -1)),
    slots: slotsSnap.docs.map((doc) => ({ ...(doc.data() as SlotDoc), id: doc.id })),
  };
}

export interface UnitPlanRow {
  unitType: string;
  count: number;
  parkingPerUnit: number;
  required: number;
  existing: number;
  delta: number;
}

export interface BasementPlan {
  id: string;
  name: string;
  code: string;
  level: number;
  capacity: number | null;
  occupied: number;
  remaining: number | null;
  planned: number;
}

export interface ParkingPlan {
  blockId: string;
  blockName: string;
  blockCode: string;
  rows: UnitPlanRow[];
  totalUnits: number;
  totalRequired: number;
  totalExisting: number;
  totalDelta: number;
  basements: BasementPlan[];
  distribution: Record<string, number>;
  warnings: string[];
  errors: string[];
  canGenerate: boolean;
}

function computePlan(context: BlockContext, rows: ResidentialUnitRow[], manual?: Record<string, number> | null): ParkingPlan {
  const existingGenerated = context.slots.filter((slot) => slot.generatedFromConfig === true);
  const existingByType = new Map<string, number>();
  for (const slot of existingGenerated) {
    const key = slot.unitType || 'Unspecified';
    existingByType.set(key, (existingByType.get(key) ?? 0) + 1);
  }

  const planRows: UnitPlanRow[] = rows.map((row) => {
    const required = row.count * row.parkingPerUnit;
    const existing = existingByType.get(row.unitType) ?? 0;
    return {
      unitType: row.unitType,
      count: row.count,
      parkingPerUnit: row.parkingPerUnit,
      required,
      existing,
      delta: Math.max(0, required - existing),
    };
  });

  const totalUnits = rows.reduce((sum, row) => sum + row.count, 0);
  const totalRequired = planRows.reduce((sum, row) => sum + row.required, 0);
  const totalExisting = planRows.reduce((sum, row) => sum + row.existing, 0);
  const totalDelta = planRows.reduce((sum, row) => sum + row.delta, 0);

  const warnings: string[] = [];
  const errors: string[] = [];
  if (totalExisting > totalRequired) {
    warnings.push('The configuration now requires fewer bays than already exist. Existing bays are kept - nothing is deleted.');
  }

  const occupiedByBasement = new Map<string, number>();
  for (const slot of context.slots) {
    occupiedByBasement.set(slot.basementId, (occupiedByBasement.get(slot.basementId) ?? 0) + 1);
  }

  const basementPlans: BasementPlan[] = context.basements.map((basement) => {
    const occupied = occupiedByBasement.get(basement.id) ?? 0;
    const capacity = typeof basement.capacity === 'number' ? basement.capacity : null;
    return {
      id: basement.id,
      name: basement.name,
      code: basement.code,
      level: basement.level ?? -1,
      capacity,
      occupied,
      remaining: capacity === null ? null : Math.max(0, capacity - occupied),
      planned: 0,
    };
  });

  const distribution: Record<string, number> = {};
  if (totalDelta > 0) {
    if (manual && Object.keys(manual).length > 0) {
      let sum = 0;
      for (const [basementId, raw] of Object.entries(manual)) {
        const target = basementPlans.find((entry) => entry.id === basementId);
        if (!target) throw badRequest('A selected basement does not belong to this block.');
        const amount = Number(raw);
        if (!Number.isInteger(amount) || amount < 0) throw badRequest('Basement distribution must be whole, non-negative numbers.');
        if (target.remaining === null) {
          errors.push(`${target.name} has no capacity configured - set its capacity before assigning bays to it.`);
        } else if (amount > target.remaining) {
          errors.push(`${target.name} can hold at most ${target.remaining} more bay(s) (capacity ${target.capacity}, ${target.occupied} used).`);
        }
        distribution[basementId] = amount;
        target.planned = amount;
        sum += amount;
      }
      if (sum !== totalDelta) {
        errors.push(`The distribution assigns ${sum} bay(s) but ${totalDelta} are required.`);
      }
    } else {
      let left = totalDelta;
      for (const target of basementPlans) {
        if (left <= 0) break;
        if (target.remaining === null || target.remaining <= 0) continue;
        const amount = Math.min(left, target.remaining);
        distribution[target.id] = amount;
        target.planned = amount;
        left -= amount;
      }
      if (left > 0) {
        errors.push(
          `Not enough basement capacity: ${left} bay(s) cannot be placed. Increase capacity or free up bays in this block's basements.`,
        );
      }
    }
  }

  for (const target of basementPlans) {
    if (target.capacity === null && totalDelta > 0) {
      warnings.push(`${target.name} has no capacity configured and will not receive generated bays.`);
    }
  }

  return {
    blockId: context.block.id,
    blockName: context.block.name,
    blockCode: context.block.code,
    rows: planRows,
    totalUnits,
    totalRequired,
    totalExisting,
    totalDelta,
    basements: basementPlans,
    distribution,
    warnings: [...new Set(warnings)],
    errors: [...new Set(errors)],
    canGenerate: totalDelta > 0 && errors.length === 0 && Object.values(distribution).some((value) => value > 0),
  };
}

function residentialRows(block: BlockDoc): ResidentialUnitRow[] {
  return Array.isArray(block.residentialConfig?.rows) ? block.residentialConfig!.rows : [];
}

// ── Preview ─────────────────────────────────────────────────────────────────

export const previewBlockParking = defineCallable<
  { blockId: string; distribution?: Record<string, number> | null },
  ParkingPlan
>({ region: REGION }, async (request) => {
  await requirePermission(request, 'parking_inventory.read');
  const payload = asRecord(request.data);
  const blockId = requireId(payload.blockId, 'Block');
  const context = await loadBlockContext(blockId);
  const rows = residentialRows(context.block);
  const manual = payload.distribution ? (asRecord(payload.distribution) as Record<string, number>) : null;
  return computePlan(context, rows, manual);
});

// ── Save configuration ─────────────────────────────────────────────────────

export const saveBlockUnitConfig = defineCallable<
  { blockId: string; rows: ResidentialUnitRow[] },
  { message: string; totalRequired: number; assignedBays: number }
>({ region: REGION }, async (request) => {
  const actor = await requirePermission(request, 'blocks.update');
  const payload = asRecord(request.data);
  const blockId = requireId(payload.blockId, 'Block');
  const rows = parseRows(payload.rows);

  const context = await loadBlockContext(blockId);
  const before = residentialRows(context.block);
  const beforeTotal = before.reduce((sum, row) => sum + row.count * row.parkingPerUnit, 0);
  const afterTotal = rows.reduce((sum, row) => sum + row.count * row.parkingPerUnit, 0);
  const now = Timestamp.now();

  // Assign newly entered unit numbers to unassigned generated bays of the
  // same type. Never touches held, pending or allocated bays.
  let assignedBays = 0;
  const assignments: { ref: DocumentReference; unitNumber: string }[] = [];
  for (const row of rows) {
    if (row.unitNumbers.length === 0 || row.parkingPerUnit === 0) continue;
    const queue: string[] = [];
    for (const unitNumber of row.unitNumbers) {
      for (let i = 0; i < row.parkingPerUnit; i += 1) queue.push(unitNumber);
    }
    const candidates = context.slots
      .filter(
        (slot) =>
          slot.generatedFromConfig === true &&
          slot.unitType === row.unitType &&
          !slot.residentialUnitNumber &&
          slot.status === 'available' &&
          !slot.activeBookingId &&
          !slot.allocatedTo,
      )
      .sort((a, b) => a.parkingNumber.localeCompare(b.parkingNumber, undefined, { numeric: true }));
    for (let index = 0; index < candidates.length && index < queue.length; index += 1) {
      assignments.push({ ref: db.collection('parkingSlots').doc(candidates[index].id), unitNumber: queue[index] });
    }
  }
  for (let index = 0; index < assignments.length; index += 300) {
    const batch = db.batch();
    for (const entry of assignments.slice(index, index + 300)) {
      batch.set(entry.ref, { residentialUnitNumber: entry.unitNumber, updatedAt: now, updatedBy: actor.uid }, { merge: true });
    }
    await batch.commit();
    assignedBays += Math.min(300, assignments.length - index);
  }

  const auditRef = newAuditRef();
  const batch = db.batch();
  batch.set(
    db.collection('blocks').doc(blockId),
    {
      residentialConfig: {
        rows,
        updatedAt: now,
        updatedBy: actor.uid,
        updatedByName: actor.name,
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
      action: 'block.residential_config_updated',
      entityType: 'block',
      entityId: blockId,
      projectId: context.block.projectId,
      summary: `Updated residential unit configuration for ${context.block.name} (${afterTotal} parking required)`,
      metadata: {
        before: before.map((row) => ({ unitType: row.unitType, count: row.count, parkingPerUnit: row.parkingPerUnit })),
        after: rows.map((row) => ({ unitType: row.unitType, count: row.count, parkingPerUnit: row.parkingPerUnit })),
        beforeTotal,
        afterTotal,
        assignedBays,
      },
      request: requestContext(request),
    }),
  );
  await batch.commit();

  return {
    message: `Configuration saved. ${afterTotal} parking bay(s) required${assignedBays ? `, ${assignedBays} existing bay(s) linked to unit numbers` : ''}.`,
    totalRequired: afterTotal,
    assignedBays,
  };
});

// ── Generation ─────────────────────────────────────────────────────────────

interface BayDescriptor {
  unitType: string;
  unitNumber: string | null;
  parkingNumber: string;
  sequence: number;
}

function buildNewBays(
  rows: ResidentialUnitRow[],
  existingCountByType: Map<string, number>,
  maxSequenceByType: Map<string, number>,
  blockCode: string,
): BayDescriptor[] {
  const out: BayDescriptor[] = [];
  for (const row of rows) {
    const units: (string | null)[] =
      row.unitNumbers.length > 0 ? row.unitNumbers : Array.from({ length: row.count }, () => null);
    const all: Omit<BayDescriptor, 'parkingNumber'>[] = [];
    for (const unitNumber of units) {
      for (let i = 0; i < row.parkingPerUnit; i += 1) {
        all.push({ unitType: row.unitType, unitNumber, sequence: all.length + 1 });
      }
    }
    const existing = existingCountByType.get(row.unitType) ?? 0;
    const maxSeq = maxSequenceByType.get(row.unitType) ?? 0;
    all.slice(existing).forEach((entry, index) => {
      const sequence = maxSeq + index + 1;
      out.push({
        ...entry,
        sequence,
        parkingNumber: `${blockCode}-${unitTypeCode(row.unitType)}-${String(sequence).padStart(3, '0')}`,
      });
    });
  }
  return out;
}

export const generateBlockParking = defineCallable<
  { blockId: string; distribution?: Record<string, number> | null },
  {
    batchId: string;
    generated: number;
    byType: Record<string, number>;
    byBasement: Record<string, number>;
    message: string;
  }
>({ region: REGION, timeoutSeconds: 120 }, async (request) => {
  const actor = await requirePermission(request, 'blocks.update');
  const payload = asRecord(request.data);
  const blockId = requireId(payload.blockId, 'Block');
  const manual = payload.distribution ? (asRecord(payload.distribution) as Record<string, number>) : null;
  const blockRef = db.collection('blocks').doc(blockId);
  const now = Timestamp.now();

  // ── Acquire the generation lock ──
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(blockRef);
    if (!snap.exists) throw notFound('Block not found.');
    const block = snap.data() as BlockDoc;
    const lockedAt = block.inventoryGeneration?.lockedAt?.toMillis?.() ?? 0;
    if (lockedAt && Date.now() - lockedAt < 10 * 60 * 1000) {
      throw failedPrecondition('A parking generation is already running for this block. Please wait a few minutes and retry.');
    }
    tx.set(
      blockRef,
      { 'inventoryGeneration.lockedAt': now, 'inventoryGeneration.lockedBy': actor.uid },
      { merge: true },
    );
  });

  try {
    const context = await loadBlockContext(blockId);
    const rows = residentialRows(context.block);
    if (rows.length === 0) throw failedPrecondition('Configure residential units for this block first.');

    const plan = computePlan(context, rows, manual);
    if (plan.errors.length > 0) throw failedPrecondition(plan.errors.join(' '));
    if (plan.totalDelta === 0) {
      throw failedPrecondition('There is nothing to generate - the existing generated bays already cover the configuration.');
    }

    const existingByType = new Map<string, number>();
    const maxSequenceByType = new Map<string, number>();
    for (const row of plan.rows) existingByType.set(row.unitType, row.existing);
    for (const slot of context.slots) {
      if (slot.generatedFromConfig !== true || !slot.unitType) continue;
      const suffix = Number((slot.parkingNumber.match(/(\d+)$/) ?? [])[1] ?? 0);
      if (suffix > (maxSequenceByType.get(slot.unitType) ?? 0)) maxSequenceByType.set(slot.unitType, suffix);
    }
    const descriptors = buildNewBays(rows, existingByType, maxSequenceByType, context.block.code);
    if (descriptors.length !== plan.totalDelta) {
      throw failedPrecondition('The generation plan changed while preparing. Please preview again.');
    }

    // Distribute the descriptors across basements according to the plan.
    const byBasement: Record<string, number> = {};
    const basementSlots: { basement: BasementDoc; bays: BayDescriptor[] }[] = [];
    let cursor = 0;
    for (const basementPlan of plan.basements) {
      const count = plan.distribution[basementPlan.id] ?? 0;
      if (count <= 0) continue;
      const basement = context.basements.find((entry) => entry.id === basementPlan.id);
      if (!basement) throw notFound('A basement in the plan no longer exists.');
      const bays = descriptors.slice(cursor, cursor + count);
      cursor += count;
      basementSlots.push({ basement, bays });
      byBasement[basementPlan.id] = bays.length;
    }
    if (cursor !== descriptors.length) throw failedPrecondition('The distribution does not cover every required bay.');

    const batchId = `GEN-${now.toMillis()}-${randomUUID().slice(0, 8)}`;
    const byType: Record<string, number> = {};
    let generated = 0;
    let pending: { ref: DocumentReference; data: SlotDoc }[] = [];

    const flush = async () => {
      if (pending.length === 0) return;
      const batch = db.batch();
      for (const entry of pending) batch.create(entry.ref, entry.data);
      await batch.commit();
      generated += pending.length;
      pending = [];
    };

    for (const { basement, bays } of basementSlots) {
      const occupied = context.slots.filter((slot) => slot.basementId === basement.id).length;
      if (basement.capacity !== null && basement.capacity !== undefined && occupied + bays.length > basement.capacity) {
        throw failedPrecondition(`${basement.name} would exceed its parking capacity. No bays were generated in this run.`);
      }
      bays.forEach((bay, index) => {
        const position = occupied + index;
        const fields: SlotFields = {
          parkingNumber: bay.parkingNumber,
          slotType: 'standard',
          floorOrZone: `Zone ${basement.code}`,
          row: Math.floor(position / 8) + 1,
          col: (position % 8) + 1,
          dimensions: '',
          notes: [bay.unitType, bay.unitNumber ? `Unit ${bay.unitNumber}` : null, 'Auto-generated from block configuration']
            .filter(Boolean)
            .join(' · '),
        };
        const ref = db.collection('parkingSlots').doc(`gen_${blockId}_${unitTypeCode(bay.unitType)}_${bay.sequence}`);
        const data: SlotDoc = {
          ...buildNewSlot(
            ref.id,
            `${context.project.code}-${context.block.code}-${basement.code}-${bay.parkingNumber}`,
            { projectId: context.project.id, blockId: context.block.id, basementId: basement.id },
            fields,
            actor,
            now,
          ),
          unitType: bay.unitType,
          residentialUnitNumber: bay.unitNumber,
          generatedFromConfig: true,
          generationBatchId: batchId,
        };
        pending.push({ ref, data });
        byType[bay.unitType] = (byType[bay.unitType] ?? 0) + 1;
      });
      if (pending.length >= 300) await flush();
    }
    await flush();

    await blockRef.set(
      {
        'inventoryGeneration.lastGeneratedAt': now,
        'inventoryGeneration.lastBatchId': batchId,
      },
      { merge: true },
    );
    await newAuditRef().set(
      buildAuditEntry({
        actor,
        action: 'block.parking_generated',
        entityType: 'block',
        entityId: blockId,
        projectId: context.block.projectId,
        summary: `Generated ${generated} parking bay(s) for ${context.block.name}`,
        metadata: { batchId, byType, byBasement, required: plan.totalRequired, existingBefore: plan.totalExisting },
        request: requestContext(request),
      }),
    );

    return {
      batchId,
      generated,
      byType,
      byBasement,
      message: `${generated} parking bay(s) generated across ${Object.keys(byBasement).length} basement(s).`,
    };
  } finally {
    await blockRef
      .set({ 'inventoryGeneration.lockedAt': null, 'inventoryGeneration.lockedBy': null }, { merge: true })
      .catch(() => undefined);
  }
});
