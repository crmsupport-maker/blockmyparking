import { db, Timestamp } from './firebase';
import { REGION } from './config';
import { defineCallable } from './https';
import { requestContext, requirePermission } from './guards';
import { buildAuditEntry, newAuditRef } from './audit';
import { badRequest, failedPrecondition, notFound } from './errors';
import { asRecord, optionalString, requireId } from './validate';
import type { ProjectDoc, UserDoc } from './types';

/**
 * BHK-based parking eligibility engine.
 *
 * Entitlements are data, not code: each project can define its own BHK policy
 * (Admin-managed, gated by the Developer permission matrix). The values below
 * are only a fallback for projects that have not configured a policy yet.
 */

export const DEFAULT_BHK_ENTITLEMENTS: Record<string, number> = {
  '1 BHK': 1,
  '2 BHK': 1,
  '3 BHK': 2,
  '4 BHK': 2,
  '5 BHK': 3,
};

const BHK_VALUES = ['1 BHK', '2 BHK', '3 BHK', '4 BHK', '5 BHK', '6 BHK', '7 BHK', '8 BHK'] as const;

export function normalizeBhk(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const match = value.trim().toUpperCase().match(/^(\d{1,2})\s*BHK$/);
  if (!match) return null;
  const count = Number(match[1]);
  if (count < 1 || count > 8) return null;
  return `${count} BHK`;
}

export function bhkOptions(): readonly string[] {
  return BHK_VALUES;
}

export interface EntitlementSnapshot {
  bhkType: string | null;
  /** null = no BHK configured, so the entitlement ceiling is not enforced. */
  max: number | null;
  allocated: number;
  pending: number;
  remaining: number | null;
  policySource: 'project' | 'default';
}

export function computeEntitlement(
  user: Pick<UserDoc, 'bhkType' | 'allocatedSlotCount' | 'activeBookingCount'>,
  projectPolicy?: Record<string, number> | null,
): EntitlementSnapshot {
  const bhkType = normalizeBhk(user.bhkType);
  const allocated = Math.max(0, user.allocatedSlotCount ?? 0);
  const pending = Math.max(0, user.activeBookingCount ?? 0);
  const hasProjectPolicy = Boolean(projectPolicy && Object.keys(projectPolicy).length > 0);
  const policy = hasProjectPolicy ? projectPolicy! : DEFAULT_BHK_ENTITLEMENTS;
  let max: number | null = null;
  if (bhkType) {
    const value = policy[bhkType];
    max = typeof value === 'number' ? Math.max(0, value) : 0;
  }
  return {
    bhkType,
    max,
    allocated,
    pending,
    remaining: max === null ? null : Math.max(0, max - allocated - pending),
    policySource: hasProjectPolicy ? 'project' : 'default',
  };
}

/** Throws when the customer would exceed their BHK entitlement. */
export function assertEntitlement(snapshot: EntitlementSnapshot, requested = 1): void {
  if (snapshot.max === null) return;
  if (snapshot.allocated + snapshot.pending + requested > snapshot.max) {
    throw failedPrecondition(
      `You have reached your maximum parking entitlement of ${snapshot.max} spaces for your apartment configuration.`,
    );
  }
}

export interface ProjectPolicy {
  bhkEntitlements: Record<string, number>;
  updatedAt?: Timestamp;
  updatedBy?: string;
  updatedByName?: string;
}

export function projectPolicyOf(project: Pick<ProjectDoc, 'parkingPolicy'> | null | undefined): Record<string, number> | null {
  const policy = project?.parkingPolicy;
  if (!policy || !policy.bhkEntitlements) return null;
  return policy.bhkEntitlements;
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
export const saveParkingPolicy = defineCallable<
  { projectId?: string; bhkEntitlements: Record<string, number>; reason?: string },
  { projectId: string | null; bhkEntitlements: Record<string, number>; message: string }
>({ region: REGION }, async (request) => {
  const actor = await requirePermission(request, 'eligibility_rules.update');
  const payload = asRecord(request.data);
  const reason = optionalString(payload.reason, 'Reason', { max: 300 });
  const bhkEntitlements = parseEntitlements(payload.bhkEntitlements);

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
        metadata: { before, after, reason: reason ?? null },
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
    message: projectId ? 'Project parking eligibility saved.' : 'Global parking eligibility fallback saved.',
  };
});
