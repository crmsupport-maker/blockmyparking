import type { Role } from '@/types';

/**
 * Frontend mirror of the server RBAC matrix (functions/src/permissions.ts).
 * Used only to shape navigation and hide actions the server would reject —
 * every callable re-checks permissions with its own authoritative matrix.
 */
export type Permission =
  | 'projects.manage'
  | 'projects.delete'
  | 'catalog.manage'
  | 'inventory.manage'
  | 'inventory.delete'
  | 'inventory.import'
  | 'slot.override'
  | 'bookings.review'
  | 'bookings.decide'
  | 'bookings.reassign'
  | 'allocations.revoke'
  | 'users.view'
  | 'users.manageCustomers'
  | 'users.manageEditors'
  | 'users.manageAdmins'
  | 'users.delete'
  | 'settings.general'
  | 'settings.notifications'
  | 'settings.booking.limited'
  | 'settings.booking'
  | 'settings.permissions'
  | 'audit.view'
  | 'reports.view'
  | 'reports.export'
  | 'documents.generate'
  | 'documents.upload'
  | 'contact.view'
  | 'maintenance.run';

const VIEWER: Permission[] = [];

const EDITOR: Permission[] = [
  'inventory.manage',
  'bookings.review',
  'users.view',
  'users.manageCustomers',
  'reports.view',
  'documents.upload',
];

const ADMIN: Permission[] = [
  ...EDITOR,
  'projects.manage',
  'catalog.manage',
  'inventory.delete',
  'inventory.import',
  'slot.override',
  'bookings.decide',
  'bookings.reassign',
  'allocations.revoke',
  'users.manageEditors',
  'settings.general',
  'settings.notifications',
  'settings.booking.limited',
  'audit.view',
  'reports.export',
  'documents.generate',
  'contact.view',
  'maintenance.run',
];

const DEVELOPER: Permission[] = [
  ...ADMIN,
  'projects.delete',
  'users.manageAdmins',
  'users.delete',
  'settings.booking',
  'settings.permissions',
];

const MATRIX: Record<Role, ReadonlySet<Permission>> = {
  viewer: new Set(VIEWER),
  editor: new Set(EDITOR),
  admin: new Set(ADMIN),
  developer: new Set(DEVELOPER),
};

export function hasPermission(role: Role | null | undefined, permission: Permission): boolean {
  if (!role) return false;
  return MATRIX[role]?.has(permission) ?? false;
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
