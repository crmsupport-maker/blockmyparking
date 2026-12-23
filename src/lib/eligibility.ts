import type { UserDoc } from '@/types';

/**
 * Client-side mirror of the server household entitlement calculation, used
 * only for display and to disable selection early. The backend re-computes
 * everything from Firestore inside the booking transaction
 * (functions/src/householdEntitlement.ts is the source of truth).
 */

export const DEFAULT_BHK_ENTITLEMENTS: Record<string, number> = {
  '1 BHK': 1,
  '2 BHK': 1,
  '3 BHK': 2,
  '4 BHK': 2,
  '5 BHK': 3,
};

export const BHK_OPTIONS = ['1 BHK', '2 BHK', '3 BHK', '4 BHK', '5 BHK', '6 BHK', '7 BHK', '8 BHK'];

export function normalizeBhk(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const match = value.trim().toUpperCase().match(/^(\d{1,2})\s*BHK$/);
  if (!match) return null;
  const count = Number(match[1]);
  if (count < 1 || count > 8) return null;
  return `${count} BHK`;
}

export interface ParkingPolicyLike {
  bhkEntitlements: Record<string, number>;
  additionalVehicleBays?: number;
  maxBaysPerHousehold?: number | null;
}

export interface EntitlementSnapshot {
  bhkType: string | null;
  baseMax: number | null;
  additionalBays: number;
  max: number | null;
  allocated: number;
  pending: number;
  registeredVehicles: number;
  remaining: number | null;
  canRequestAnother: boolean;
  restrictionReason: string | null;
  policySource: 'project' | 'default';
}

export function computeEntitlement(
  user: Pick<UserDoc, 'bhkType' | 'allocatedSlotCount' | 'activeBookingCount'>,
  projectPolicy?: Record<string, number> | ParkingPolicyLike | null,
  household?: { registeredVehicles?: number },
): EntitlementSnapshot {
  const policy: ParkingPolicyLike | null = projectPolicy
    ? 'bhkEntitlements' in (projectPolicy as ParkingPolicyLike)
      ? (projectPolicy as ParkingPolicyLike)
      : { bhkEntitlements: projectPolicy as Record<string, number> }
    : null;
  const bhkType = normalizeBhk(user.bhkType);
  const allocated = Math.max(0, user.allocatedSlotCount ?? 0);
  const pending = Math.max(0, user.activeBookingCount ?? 0);
  const registeredVehicles = Math.max(0, household?.registeredVehicles ?? 0);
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
