import { db } from './firebase';
import {
  DEFAULT_ROLE_PERMISSIONS,
  resolveEffectivePermissionSet,
  sanitizePermissionOverrides,
  type PermissionOverrides,
  type RegistryRole,
  type RolePermissionMatrix,
} from './permissionRegistry';
import type { UserDoc } from './types';

export type { PermissionOverrides, RolePermissionMatrix };

/**
 * Reads the Developer-configured role matrix. Deliberately uncached: a
 * permission revocation must take effect on the very next request, and
 * Functions instances do not share process memory.
 */
export async function getRolePermissionMatrix(): Promise<RolePermissionMatrix> {
  const snap = await db.collection('systemSettings').doc('rolePermissions').get();
  return (snap.data()?.matrix ?? {}) as RolePermissionMatrix;
}

export function invalidatePermissionCache(): void {
  // Kept for call sites; permissions are read fresh on every request.
}

export function sanitizeOverrides(raw: unknown): PermissionOverrides {
  return sanitizePermissionOverrides(raw);
}

export function resolvePermissionSet(
  role: RegistryRole,
  matrix: RolePermissionMatrix,
  overrides: PermissionOverrides,
): Set<string> {
  return resolveEffectivePermissionSet(role, matrix, overrides);
}

export async function effectivePermissionsFor(user: UserDoc): Promise<Set<string>> {
  const matrix = await getRolePermissionMatrix();
  return resolveEffectivePermissionSet(user.role, matrix, sanitizePermissionOverrides(user.permissionOverrides));
}

export async function hasEffectivePermission(user: UserDoc, permissionId: string): Promise<boolean> {
  const permissions = await effectivePermissionsFor(user);
  return permissions.has(permissionId);
}

// Re-exported so older imports keep working.
export { DEFAULT_ROLE_PERMISSIONS };
