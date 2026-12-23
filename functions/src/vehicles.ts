import { REGION } from './config';
import { db, Timestamp } from './firebase';
import { defineCallable } from './https';
import { requestContext, requireViewer } from './guards';
import { buildAuditEntry, newAuditRef } from './audit';
import { badRequest, failedPrecondition, notFound } from './errors';
import { asRecord, optionalString, requireEnum, requireString } from './validate';
import {
  MAX_VEHICLES_PER_HOUSEHOLD,
  normalizeVehicleRegistration,
  vehicleDocId,
  VEHICLE_TYPES,
  type VehicleType,
} from './householdEntitlement';
import type { VehicleDoc } from './types';

/**
 * Resident vehicle registry.
 *
 * Vehicles belong to a resident household and are scoped to the resident's
 * project. The document id is derived from (project, normalised plate), so the
 * same plate cannot be registered twice in one project - enforced atomically
 * by the transaction, not by a client check. Only the owner can change their
 * own vehicles; Firestore rules deny all client writes.
 */

export const saveMyVehicle = defineCallable<
  { registrationNumber: string; vehicleType: string; model?: string },
  { vehicleId: string; registrationNumber: string; message: string }
>({ region: REGION }, async (request) => {
  const actor = await requireViewer(request);
  const payload = asRecord(request.data);
  const normalized = normalizeVehicleRegistration(requireString(payload.registrationNumber, 'Registration number', { min: 4, max: 20 }));
  if (!normalized) throw badRequest('Enter a valid vehicle registration number (letters and digits, 4–15 characters).');
  const vehicleType = requireEnum(payload.vehicleType, 'Vehicle type', VEHICLE_TYPES) as VehicleType;
  const model = optionalString(payload.model, 'Model', { max: 60 });
  const projectId = actor.profile.projectId;
  if (!projectId) throw failedPrecondition('Your profile is not linked to a project yet. Please contact the society office.');
  const display = requireString(payload.registrationNumber, 'Registration number', { min: 4, max: 20 })
    .trim()
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .slice(0, 20);

  const vehicleId = vehicleDocId(projectId, normalized);
  const ref = db.collection('vehicles').doc(vehicleId);
  const now = Timestamp.now();

  const existingCount = await db.collection('vehicles').where('userId', '==', actor.uid).get();
  const ownsExisting = existingCount.docs.some((doc) => doc.id === vehicleId);

  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (snap.exists) {
      const existing = snap.data() as VehicleDoc;
      if (existing.userId !== actor.uid) {
        // Never reveal which household holds the plate.
        throw failedPrecondition('This vehicle registration is already registered in this project. Please contact the society office.');
      }
      tx.set(
        ref,
        { registrationNumber: display, vehicleType, model: model ?? null, updatedAt: now, updatedBy: actor.uid },
        { merge: true },
      );
      return;
    }
    if (!ownsExisting && existingCount.size >= MAX_VEHICLES_PER_HOUSEHOLD) {
      throw failedPrecondition(`A household can register at most ${MAX_VEHICLES_PER_HOUSEHOLD} vehicles. Remove one first.`);
    }
    const vehicle: VehicleDoc = {
      id: vehicleId,
      userId: actor.uid,
      projectId,
      blockId: actor.profile.blockId ?? null,
      registrationNumber: display,
      normalizedRegistration: normalized,
      vehicleType,
      model: model ?? null,
      createdAt: now,
      updatedAt: now,
      createdBy: actor.uid,
      updatedBy: actor.uid,
    };
    tx.set(ref, vehicle);
  });

  await newAuditRef()
    .set(
      buildAuditEntry({
        actor,
        action: 'vehicle.saved',
        entityType: 'user',
        entityId: actor.uid,
        projectId,
        summary: `Registered vehicle ${display} (${vehicleType})`,
        metadata: { vehicleId, vehicleType, model: model ?? null, registrationMasked: `${display.slice(0, 3)}***` },
        request: requestContext(request),
      }),
    )
    .catch(() => undefined);

  return { vehicleId, registrationNumber: display, message: 'Vehicle saved.' };
});

export const deleteMyVehicle = defineCallable<{ vehicleId: string }, { message: string }>(
  { region: REGION },
  async (request) => {
    const actor = await requireViewer(request);
    const payload = asRecord(request.data);
    const vehicleId = requireString(payload.vehicleId, 'Vehicle', { min: 8, max: 64, pattern: /^[a-f0-9]+$/ });
    const ref = db.collection('vehicles').doc(vehicleId);
    const snap = await ref.get();
    if (!snap.exists) throw notFound('Vehicle not found.');
    const vehicle = snap.data() as VehicleDoc;
    if (vehicle.userId !== actor.uid) throw notFound('Vehicle not found.');
    await ref.delete();
    await newAuditRef()
      .set(
        buildAuditEntry({
          actor,
          action: 'vehicle.deleted',
          entityType: 'user',
          entityId: actor.uid,
          projectId: vehicle.projectId,
          summary: `Removed vehicle ${vehicle.registrationNumber}`,
          metadata: { vehicleId },
          request: requestContext(request),
        }),
      )
      .catch(() => undefined);
    return { message: 'Vehicle removed.' };
  },
);
