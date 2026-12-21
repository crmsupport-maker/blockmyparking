import { describe, expect, it } from 'vitest';
import {
  ROLE_RANK,
  assignableRoles,
  canManageUser,
  hasPermission,
  type Permission,
} from '@/lib/permissions';

describe('RBAC permission matrix', () => {
  it('never grants permissions to viewers or nullish roles', () => {
    const all: Permission[] = [
      'projects.manage',
      'projects.delete',
      'catalog.manage',
      'inventory.manage',
      'inventory.delete',
      'inventory.import',
      'slot.override',
      'bookings.review',
      'bookings.decide',
      'bookings.reassign',
      'allocations.revoke',
      'users.view',
      'users.manageCustomers',
      'users.manageEditors',
      'users.manageAdmins',
      'users.delete',
      'settings.general',
      'settings.notifications',
      'settings.booking.limited',
      'settings.booking',
      'settings.permissions',
      'audit.view',
      'reports.view',
      'reports.export',
      'documents.generate',
      'documents.upload',
      'contact.view',
      'maintenance.run',
    ];
    for (const p of all) {
      expect(hasPermission('viewer', p)).toBe(false);
      expect(hasPermission(null, p)).toBe(false);
      expect(hasPermission(undefined, p)).toBe(false);
      expect(hasPermission('developer', p)).toBe(true);
    }
  });

  it('restricts editors to review, inventory, customers, upload and reports', () => {
    expect(hasPermission('editor', 'bookings.review')).toBe(true);
    expect(hasPermission('editor', 'inventory.manage')).toBe(true);
    expect(hasPermission('editor', 'users.manageCustomers')).toBe(true);
    expect(hasPermission('editor', 'documents.upload')).toBe(true);
    expect(hasPermission('editor', 'reports.view')).toBe(true);

    expect(hasPermission('editor', 'bookings.decide')).toBe(false);
    expect(hasPermission('editor', 'bookings.reassign')).toBe(false);
    expect(hasPermission('editor', 'allocations.revoke')).toBe(false);
    expect(hasPermission('editor', 'slot.override')).toBe(false);
    expect(hasPermission('editor', 'inventory.delete')).toBe(false);
    expect(hasPermission('editor', 'inventory.import')).toBe(false);
    expect(hasPermission('editor', 'projects.manage')).toBe(false);
    expect(hasPermission('editor', 'audit.view')).toBe(false);
    expect(hasPermission('editor', 'settings.general')).toBe(false);
    expect(hasPermission('editor', 'reports.export')).toBe(false);
    expect(hasPermission('editor', 'users.manageEditors')).toBe(false);
    expect(hasPermission('editor', 'users.manageAdmins')).toBe(false);
  });

  it('gives admins operational control but keeps developer-only powers', () => {
    for (const p of [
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
    ] as Permission[]) {
      expect(hasPermission('admin', p), p).toBe(true);
    }

    expect(hasPermission('admin', 'projects.delete')).toBe(false);
    expect(hasPermission('admin', 'users.manageAdmins')).toBe(false);
    expect(hasPermission('admin', 'users.delete')).toBe(false);
    expect(hasPermission('admin', 'settings.booking')).toBe(false);
    expect(hasPermission('admin', 'settings.permissions')).toBe(false);
  });

  it('only lets developers assign admin/developer roles', () => {
    expect(assignableRoles('developer')).toEqual(['editor', 'admin', 'developer']);
    expect(assignableRoles('admin')).toEqual(['editor']);
    expect(assignableRoles('editor')).toEqual([]);
    expect(assignableRoles('viewer')).toEqual([]);
  });

  it('encodes who may manage whom', () => {
    expect(canManageUser('developer', 'developer')).toBe(true);
    expect(canManageUser('developer', 'admin')).toBe(true);
    expect(canManageUser('developer', 'editor')).toBe(true);
    expect(canManageUser('developer', 'viewer')).toBe(true);

    expect(canManageUser('admin', 'viewer')).toBe(true);
    expect(canManageUser('admin', 'editor')).toBe(true);
    expect(canManageUser('admin', 'admin')).toBe(false);
    expect(canManageUser('admin', 'developer')).toBe(false);

    expect(canManageUser('editor', 'viewer')).toBe(true);
    expect(canManageUser('editor', 'editor')).toBe(false);
    expect(canManageUser('editor', 'admin')).toBe(false);

    for (const target of ['viewer', 'editor', 'admin', 'developer'] as const) {
      expect(canManageUser('viewer', target)).toBe(false);
    }
  });

  it('orders role ranks strictly', () => {
    expect(ROLE_RANK.viewer).toBeLessThan(ROLE_RANK.editor);
    expect(ROLE_RANK.editor).toBeLessThan(ROLE_RANK.admin);
    expect(ROLE_RANK.admin).toBeLessThan(ROLE_RANK.developer);
  });
});
