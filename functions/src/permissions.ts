import type { Role } from './config';

/**
 * Server-side RBAC matrix. This is the authoritative permission table —
 * frontend checks are purely cosmetic and never trusted by the backend.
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

export function hasPermission(role: Role, permission: Permission): boolean {
  return MATRIX[role]?.has(permission) ?? false;
}

export function permissionsFor(role: Role): Permission[] {
  return [...(MATRIX[role] ?? [])];
}

/**
 * Roles an actor is allowed to create or assign.
 *  • Developer → editor, admin, developer
 *  • Admin     → editor only (never admin/developer)
 *  • Editor    → none
 */
export function assignableRoles(actorRole: Role): Role[] {
  if (actorRole === 'developer') return ['editor', 'admin', 'developer'];
  if (actorRole === 'admin') return ['editor'];
  return [];
}

/**
 * Whether `actorRole` may modify a user whose current role is `targetRole`.
 * Admins can manage operational users (editors) and customers (viewers),
 * but never other admins or developers.
 */
export function canManageUser(actorRole: Role, targetRole: Role): boolean {
  if (actorRole === 'developer') return true;
  if (actorRole === 'admin') return targetRole === 'viewer' || targetRole === 'editor';
  if (actorRole === 'editor') return targetRole === 'viewer';
  return false;
}
