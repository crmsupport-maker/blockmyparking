import type { UserDoc } from '@/types';

/**
 * Client-side mirror of the server BHK entitlement calculation, used only for
 * display and to disable selection early. The backend re-computes everything
 * from Firestore inside the booking transaction.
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

export interface EntitlementSnapshot {
  bhkType: string | null;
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
  const max = bhkType ? Math.max(0, policy[bhkType] ?? 0) : null;
  return {
    bhkType,
    max,
    allocated,
    pending,
    remaining: max === null ? null : Math.max(0, max - allocated - pending),
    policySource: hasProjectPolicy ? 'project' : 'default',
  };
}
