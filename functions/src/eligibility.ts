import { db, Timestamp } from './firebase';
import { REGION } from './config';
import { defineCallable } from './https';
import { requestContext, requirePermission } from './guards';
import { buildAuditEntry, newAuditRef } from './audit';
import { badRequest, failedPrecondition, notFound } from './errors';
import { asRecord, optionalString, requireId } from './validate';
import type { ProjectDoc, UserDoc } from './types';
import {
  computeHouseholdEntitlement,
  entitlementRefusal,
  normalizeBhk as normalizeBhkBase,
  DEFAULT_BHK_ENTITLEMENTS as DEFAULT_BHK_ENTITLEMENTS_BASE,
  type HouseholdEntitlement,
  type HouseholdPolicy,
} from './householdEntitlement';

/**
 * BHK-based parking eligibility engine.
 *
 * Entitlements are data, not code: each project can define its own BHK policy
 * (Admin-managed, gated by the Developer permission matrix). The values below
 * are only a fallback for projects that have not configured a policy yet.
 */

export const DEFAULT_BHK_ENTITLEMENTS: Record<string, number> = DEFAULT_BHK_ENTITLEMENTS_BASE;

const BHK_VALUES = ['1 BHK', '2 BHK', '3 BHK', '4 BHK', '5 BHK', '6 BHK', '7 BHK', '8 BHK'] as const;

export function normalizeBhk(value: unknown): string | null {
  return normalizeBhkBase(value);
}

export function bhkOptions(): readonly string[] {
  return BHK_VALUES;
}

/** Entitlement snapshot (extends the household model with legacy aliases). */
export interface EntitlementSnapshot extends HouseholdEntitlement {}

/**
 * Entitlement for one household. Legacy callers pass only (user, bhkPolicy)
 * and get exactly the previous behaviour; registered vehicles and the extra
 * policy fields are optional.
 */
export function computeEntitlement(
  user: Pick<UserDoc, 'bhkType' | 'allocatedSlotCount' | 'activeBookingCount'>,
  projectPolicy?: Record<string, number> | HouseholdPolicy | null,
  household?: { registeredVehicles?: number },
): EntitlementSnapshot {
  const policy: HouseholdPolicy | null = projectPolicy
    ? 'bhkEntitlements' in (projectPolicy as HouseholdPolicy)
      ? (projectPolicy as HouseholdPolicy)
      : { bhkEntitlements: projectPolicy as Record<string, number> }
    : null;
  return computeHouseholdEntitlement(
    {
      bhkType: user.bhkType,
      allocated: user.allocatedSlotCount ?? 0,
      pending: user.activeBookingCount ?? 0,
      registeredVehicles: household?.registeredVehicles ?? 0,
    },
    policy,
  );
}

/** Throws when the customer would exceed their effective household entitlement. */
export function assertEntitlement(snapshot: EntitlementSnapshot, requested = 1): void {
  const refusal = entitlementRefusal(snapshot, requested);
  if (refusal) throw failedPrecondition(refusal);
}

export interface ProjectPolicy extends HouseholdPolicy {
  updatedAt?: Timestamp;
  updatedBy?: string;
  updatedByName?: string;
}

/** The BHK map only (kept for existing callers/tests). */
export function projectPolicyOf(project: Pick<ProjectDoc, 'parkingPolicy'> | null | undefined): Record<string, number> | null {
  const policy = project?.parkingPolicy;
  if (!policy || !policy.bhkEntitlements) return null;
  return policy.bhkEntitlements;
}

/** Full policy (BHK map + multi-bay extras) for entitlement calculations. */
export function projectPolicyConfigOf(project: Pick<ProjectDoc, 'parkingPolicy'> | null | undefined): HouseholdPolicy | null {
  const policy = project?.parkingPolicy;
  if (!policy || !policy.bhkEntitlements) return null;
  return {
    bhkEntitlements: policy.bhkEntitlements,
    additionalVehicleBays: policy.additionalVehicleBays,
    maxBaysPerHousehold: policy.maxBaysPerHousehold,
  };
}

function parseEntitlements(raw: unknown): Record<string, number> {
  const input = asRecord(raw, 'BHK entitlements');
  const out: Record<string, number> = {};
  for (const [key, value] of Object.entries(input)) {
    const bhk = normalizeBhk(key);
    if (!bhk) throw badRequest(`"${key}" is not a valid apartment configuration. Use values like "3 BHK".`);
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 10) {
      throw badRequest(`Maximum parking for ${bhk} must be a whole number between 0 and 10.`);
    }
    out[bhk] = value;
  }
  if (Object.keys(out).length === 0) throw badRequest('Add at least one BHK configuration.');
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => parseInt(a) - parseInt(b)));
}

/**
 * Save the BHK entitlement policy for one project (or the global fallback when
 * projectId is omitted). Admin-managed, gated by `eligibility_rules.update`.
 */
function boundedWholeNumber(value: unknown, label: string, min: number, max: number): number {
  const number = Number(value);
  if (!Number.isInteger(number) || number < min || number > max) {
    throw badRequest(`${label} must be a whole number between ${min} and ${max}.`);
  }
  return number;
}

export const saveParkingPolicy = defineCallable<
  {
    projectId?: string;
    bhkEntitlements: Record<string, number>;
    additionalVehicleBays?: number;
    maxBaysPerHousehold?: number | null;
    reason?: string;
  },
  {
    projectId: string | null;
    bhkEntitlements: Record<string, number>;
    additionalVehicleBays: number;
    maxBaysPerHousehold: number | null;
    message: string;
  }
>({ region: REGION }, async (request) => {
  const actor = await requirePermission(request, 'eligibility_rules.update');
  const payload = asRecord(request.data);
  const reason = optionalString(payload.reason, 'Reason', { max: 300 });
  const bhkEntitlements = parseEntitlements(payload.bhkEntitlements);
  const additionalVehicleBays =
    payload.additionalVehicleBays === undefined ? 0 : boundedWholeNumber(payload.additionalVehicleBays, 'Extra bays per additional vehicle', 0, 5);
  const maxBaysPerHousehold =
    payload.maxBaysPerHousehold === undefined || payload.maxBaysPerHousehold === null
      ? null
      : boundedWholeNumber(payload.maxBaysPerHousehold, 'Maximum bays per household', 1, 20);

  let projectId: string | null = null;
  let before: Record<string, number> | null = null;
  let after: Record<string, number> = bhkEntitlements;

  if (payload.projectId !== undefined && payload.projectId !== null && payload.projectId !== '') {
    projectId = requireId(payload.projectId, 'Project');
    const ref = db.collection('projects').doc(projectId);
    const snap = await ref.get();
    if (!snap.exists) throw notFound('Project not found.');
    const project = snap.data() as ProjectDoc;
    before = project.parkingPolicy?.bhkEntitlements ?? null;
    const now = Timestamp.now();
    const policy: ProjectPolicy = {
      bhkEntitlements,
      additionalVehicleBays,
      maxBaysPerHousehold,
      updatedAt: now,
      updatedBy: actor.uid,
      updatedByName: actor.name,
    };
    const auditRef = newAuditRef();
    const batch = db.batch();
    batch.set(ref, { parkingPolicy: policy, updatedAt: now, updatedBy: actor.uid }, { merge: true });
    batch.set(
      auditRef,
      buildAuditEntry({
        actor,
        action: 'eligibility.project_policy_updated',
        entityType: 'project',
        entityId: projectId,
        projectId,
        summary: `Updated BHK parking entitlement for ${project.name}`,
        metadata: { before, after, additionalVehicleBays, maxBaysPerHousehold, reason: reason ?? null },
        request: requestContext(request),
      }),
    );
    await batch.commit();
  } else {
    const ref = db.collection('systemSettings').doc('eligibility');
    const snap = await ref.get();
    before = (snap.data()?.bhkEntitlements as Record<string, number> | undefined) ?? null;
    after = bhkEntitlements;
    const now = Timestamp.now();
    const auditRef = newAuditRef();
    const batch = db.batch();
    batch.set(ref, { bhkEntitlements, updatedAt: now, updatedBy: actor.uid, updatedByName: actor.name }, { merge: true });
    batch.set(
      auditRef,
      buildAuditEntry({
        actor,
        action: 'eligibility.global_policy_updated',
        entityType: 'systemSettings',
        entityId: 'eligibility',
        summary: 'Updated the global BHK parking entitlement fallback',
        metadata: { before, after, reason: reason ?? null },
        request: requestContext(request),
      }),
    );
    await batch.commit();
  }

  return {
    projectId,
    bhkEntitlements: after,
    additionalVehicleBays,
    maxBaysPerHousehold,
    message: projectId ? 'Project parking eligibility saved.' : 'Global parking eligibility fallback saved.',
  };
});
