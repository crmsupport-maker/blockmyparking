import { DEFAULT_ROLE_PERMISSIONS, isPermissionId, type RegistryRole } from '@/lib/permissionRegistry';
import type { Role } from '@/types';

/**
 * Frontend mirror of the server permission checks.
 *
 * Components use this only to shape navigation and hide actions the server
 * would reject. Every callable re-checks the caller's effective permissions
 * from Firestore, so a tampered client can never grant itself access.
 */
export type Permission = string;

/** Older capability names kept working until every call site migrates. */
const LEGACY_ALIASES: Record<string, string> = {
  'allocations.revoke': 'allocations.revoke',
  'bookings.decide': 'booking_requests.approve',
  'bookings.reassign': 'booking_requests.reassign',
  'bookings.review': 'booking_requests.review',
  'catalog.manage': 'blocks.manage',
  'documents.generate': 'documents.generate',
  'documents.upload': 'documents.upload',
  'inventory.delete': 'parking_inventory.delete',
  'inventory.import': 'parking_inventory.import',
  'inventory.manage': 'parking_inventory.manage',
  'maintenance.run': 'maintenance.run',
  'projects.delete': 'projects.delete',
  'projects.manage': 'projects.manage',
  'reports.export': 'reports.export',
  'settings.booking': 'settings.configure',
  'settings.booking.limited': 'settings.update',
  'settings.general': 'settings.update',
  'settings.notifications': 'settings.update',
  'settings.permissions': 'permissions.configure',
  'slot.override': 'parking_inventory.update',
  'users.manageCustomers': 'customers.manage',
};

let effective: { role: Role; permissions: Set<string> } | null = null;

/**
 * Called after sign-in with the effective permission set returned by the
 * `getMyPermissions` callable. Passing null restores role defaults.
 */
export function setEffectivePermissions(role: Role, permissions: string[] | null): void {
  effective = permissions ? { role, permissions: new Set(permissions) } : null;
}

/** Drops cached effective permissions (sign-out / account switch). */
export function clearEffectivePermissions(): void {
  effective = null;
}

export function hasPermission(role: Role | null | undefined, permission: Permission): boolean {
  if (!role) return false;
  const id = resolvePermissionId(permission);
  if (effective && effective.role === role) return effective.permissions.has(id);
  if (!isPermissionId(id)) return false;
  return DEFAULT_ROLE_PERMISSIONS[role as RegistryRole]?.has(id) ?? false;
}

/** Maps legacy capability names onto registry permission IDs. */
export function resolvePermissionId(permission: string): string {
  return LEGACY_ALIASES[permission] ?? permission;
}

export function assignableRoles(role: Role): Role[] {
  if (role === 'developer') return ['editor', 'admin', 'developer'];
  if (role === 'admin') return ['editor'];
  return [];
}

export function canManageUser(actorRole: Role, targetRole: Role): boolean {
  if (actorRole === 'developer') return true;
  if (actorRole === 'admin') return targetRole === 'viewer' || targetRole === 'editor';
  if (actorRole === 'editor') return targetRole === 'viewer';
  return false;
}

export const ROLE_RANK: Record<Role, number> = {
  viewer: 0,
  editor: 1,
  admin: 2,
  developer: 3,
};
