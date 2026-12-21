import { db } from './firebase';
import {
  DEFAULT_ROLE_PERMISSIONS,
  PERMISSION_IDS,
  isCustomerModule,
  isPermissionId,
  type RegistryRole,
} from './permissionRegistry';
import type { UserDoc } from './types';

/**
 * Effective permission resolution.
 *
 * Precedence (highest first):
 *   1. Explicit individual deny
 *   2. Mandatory role restriction (a Viewer can never hold staff permissions)
 *   3. Individual grant
 *   4. Configured role matrix (Developer Permission Management Centre)
 *   5. Built-in role defaults
 *
 * The Developer role always holds every registered permission and cannot be
 * edited from the UI.
 */

export interface PermissionOverrides {
  granted: string[];
  denied: string[];
}

export type RolePermissionMatrix = Record<string, Record<string, boolean>>;

export function invalidatePermissionCache(): void {
  // Kept for call sites; permissions are read fresh on every request.
}

export async function getRolePermissionMatrix(): Promise<RolePermissionMatrix> {
  // Deliberately uncached: permission revocation must take effect on the very
  // next request, and Functions instances do not share process memory.
  const snap = await db.collection('systemSettings').doc('rolePermissions').get();
  return (snap.data()?.matrix ?? {}) as RolePermissionMatrix;
}

export function sanitizeOverrides(raw: unknown): PermissionOverrides {
  const record = (raw ?? {}) as Record<string, unknown>;
  const clean = (value: unknown): string[] => {
    if (!Array.isArray(value)) return [];
    return [...new Set(value.filter((entry): entry is string => isPermissionId(entry)))].sort();
  };
  const granted = clean(record.granted);
  const denied = clean(record.denied);
  // A deny always wins; never store the same id in both lists.
  return { granted: granted.filter((id) => !denied.includes(id)), denied };
}

export function resolvePermissionSet(
  role: RegistryRole,
  matrix: RolePermissionMatrix,
  overrides: PermissionOverrides,
): Set<string> {
  if (role === 'developer') return new Set(PERMISSION_IDS);
  const denied = new Set(overrides.denied);
  const granted = new Set(overrides.granted);
  const configured = matrix[role] ?? {};
  const defaults = DEFAULT_ROLE_PERMISSIONS[role];
  const out = new Set<string>();

  for (const id of PERMISSION_IDS) {
    if (denied.has(id)) continue;
    if (role === 'viewer' && !isCustomerModule(id)) continue;
    const value = configured[id];
    const base = typeof value === 'boolean' ? value : defaults.has(id);
    if (base || granted.has(id)) out.add(id);
  }
  return out;
}

export async function effectivePermissionsFor(user: UserDoc): Promise<Set<string>> {
  const matrix = await getRolePermissionMatrix();
  return resolvePermissionSet(user.role, matrix, sanitizeOverrides(user.permissionOverrides));
}

export async function hasEffectivePermission(user: UserDoc, permissionId: string): Promise<boolean> {
  if (!isPermissionId(permissionId)) return false;
  const permissions = await effectivePermissionsFor(user);
  return permissions.has(permissionId);
}
