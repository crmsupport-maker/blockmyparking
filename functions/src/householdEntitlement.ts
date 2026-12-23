import { createHash } from 'node:crypto';

/**
 * Household parking entitlement (pure, unit-testable).
 *
 * Extends the existing BHK policy without changing its defaults:
 *  • base entitlement stays the per-project BHK map (unchanged);
 *  • each *additional registered vehicle* beyond the first can add
 *    `additionalVehicleBays` extra entitlement when the project configures it;
 *  • `maxBaysPerHousehold` is a hard cap on the effective ceiling.
 *
 * Extra entitlement only raises the ceiling - a bay is still never granted
 * automatically: every bay requires an approved request.
 */

export interface HouseholdPolicy {
  bhkEntitlements: Record<string, number>;
  /** Extra entitlement per additional registered vehicle (default 0 = legacy). */
  additionalVehicleBays?: number;
  /** Hard cap on effective entitlement per household (null = no cap). */
  maxBaysPerHousehold?: number | null;
}

export const DEFAULT_BHK_ENTITLEMENTS: Record<string, number> = {
  '1 BHK': 1,
  '2 BHK': 1,
  '3 BHK': 2,
  '4 BHK': 2,
  '5 BHK': 3,
};

export function normalizeBhk(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const match = value.trim().toUpperCase().match(/^(\d{1,2})\s*BHK$/);
  if (!match) return null;
  const count = Number(match[1]);
  if (count < 1 || count > 8) return null;
  return `${count} BHK`;
}

/** Uppercase alphanumeric plate, e.g. "ka 01-ab 1234" → "KA01AB1234". */
export function normalizeVehicleRegistration(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const normalized = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (normalized.length < 4 || normalized.length > 15) return null;
  return normalized;
}

/** Deterministic id scoped per project → atomically prevents duplicates. */
export function vehicleDocId(projectId: string, normalizedRegistration: string): string {
  return createHash('sha256').update(`${projectId}:${normalizedRegistration}`).digest('hex').slice(0, 32);
}

export const VEHICLE_TYPES = ['car', 'suv', 'ev', 'two_wheeler'] as const;
export type VehicleType = (typeof VEHICLE_TYPES)[number];

export const MAX_VEHICLES_PER_HOUSEHOLD = 6;

export interface HouseholdEntitlementInput {
  bhkType: unknown;
  allocated: number;
  pending: number;
  registeredVehicles: number;
}

export interface HouseholdEntitlement {
  bhkType: string | null;
  /** BHK-only ceiling from the policy. */
  baseMax: number | null;
  /** Extra bays granted by additional registered vehicles. */
  additionalBays: number;
  /** Effective ceiling (base + additional, capped). */
  max: number | null;
  allocated: number;
  pending: number;
  registeredVehicles: number;
  remaining: number | null;
  canRequestAnother: boolean;
  /** Set when a new request would be refused, with a resident-facing reason. */
  restrictionReason: string | null;
  policySource: 'project' | 'default';
}

export function computeHouseholdEntitlement(
  input: HouseholdEntitlementInput,
  policy?: HouseholdPolicy | null,
): HouseholdEntitlement {
  const bhkType = normalizeBhk(input.bhkType);
  const allocated = Math.max(0, Math.floor(input.allocated) || 0);
  const pending = Math.max(0, Math.floor(input.pending) || 0);
  const registeredVehicles = Math.max(0, Math.floor(input.registeredVehicles) || 0);
  const hasProjectPolicy = Boolean(policy && Object.keys(policy.bhkEntitlements ?? {}).length > 0);
  const entitlements = hasProjectPolicy ? policy!.bhkEntitlements : DEFAULT_BHK_ENTITLEMENTS;

  const baseMax = bhkType ? Math.max(0, entitlements[bhkType] ?? 0) : null;
  const perExtraVehicle = Math.max(0, policy?.additionalVehicleBays ?? 0);
  const additionalBays = baseMax === null ? 0 : Math.max(0, registeredVehicles - 1) * perExtraVehicle;
  let max = baseMax === null ? null : baseMax + additionalBays;
  const cap = policy?.maxBaysPerHousehold;
  if (max !== null && typeof cap === 'number' && Number.isFinite(cap) && cap >= 0) max = Math.min(max, Math.floor(cap));

  const remaining = max === null ? null : Math.max(0, max - allocated - pending);
  const canRequestAnother = remaining === null || remaining > 0;
  const restrictionReason = canRequestAnother
    ? null
    : max === 0
      ? 'No parking bays are included with this apartment configuration. Please contact the society office.'
      : `You have reached your maximum parking entitlement of ${max} bay${max === 1 ? '' : 's'} (${allocated} allocated, ${pending} pending).`;

  return {
    bhkType,
    baseMax,
    additionalBays,
    max,
    allocated,
    pending,
    registeredVehicles,
    remaining,
    canRequestAnother,
    restrictionReason,
    policySource: hasProjectPolicy ? 'project' : 'default',
  };
}

/** Throws a failed-precondition style error carrier when over entitlement. */
export function entitlementRefusal(entitlement: HouseholdEntitlement, requested = 1): string | null {
  if (entitlement.max === null) return null;
  if (entitlement.allocated + entitlement.pending + requested > entitlement.max) {
    return entitlement.restrictionReason ?? `You have reached your maximum parking entitlement of ${entitlement.max} spaces.`;
  }
  return null;
}
