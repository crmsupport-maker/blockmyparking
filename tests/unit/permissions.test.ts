import { describe, expect, it } from 'vitest';
import {
  ROLE_RANK,
  assignableRoles,
  canManageUser,
  hasPermission,
} from '@/lib/permissions';

describe('RBAC permission matrix', () => {
  it('keeps viewers inside their own portal and denies nullish roles', () => {
    const customerPermissions = [
      'customer_dashboard.read',
      'parking_selection.read',
      'parking_selection.create',
      'my_bookings.read',
      'my_bookings.cancel',
      'my_documents.download',
      'profile.update',
    ];
    for (const p of customerPermissions) {
      expect(hasPermission('viewer', p), p).toBe(true);
      expect(hasPermission(null, p)).toBe(false);
      expect(hasPermission(undefined, p)).toBe(false);
    }
    for (const p of ['projects.read', 'booking_requests.approve', 'permissions.manage', 'users.manage']) {
      expect(hasPermission('viewer', p), p).toBe(false);
    }
    for (const p of customerPermissions) {
      expect(hasPermission('developer', p), p).toBe(true);
    }
  });

  it('restricts editors to review, inventory, customers, upload and reports', () => {
    expect(hasPermission('editor', 'booking_requests.review')).toBe(true);
    expect(hasPermission('editor', 'parking_inventory.manage')).toBe(true);
    expect(hasPermission('editor', 'customers.manage')).toBe(true);
    expect(hasPermission('editor', 'documents.upload')).toBe(true);
    expect(hasPermission('editor', 'reports.read')).toBe(true);

    expect(hasPermission('editor', 'booking_requests.approve')).toBe(false);
    expect(hasPermission('editor', 'booking_requests.reassign')).toBe(false);
    expect(hasPermission('editor', 'allocations.revoke')).toBe(false);
    expect(hasPermission('editor', 'parking_inventory.delete')).toBe(false);
    expect(hasPermission('editor', 'parking_inventory.import')).toBe(false);
    expect(hasPermission('editor', 'projects.manage')).toBe(false);
    expect(hasPermission('editor', 'audit_logs.read')).toBe(false);
    expect(hasPermission('editor', 'settings.read')).toBe(false);
    expect(hasPermission('editor', 'reports.export')).toBe(false);
    expect(hasPermission('editor', 'team.create')).toBe(false);
    expect(hasPermission('editor', 'users.manage')).toBe(false);
  });

  it('gives admins operational control but keeps developer-only powers', () => {
    for (const p of [
      'projects.manage',
      'blocks.manage',
      'basements.manage',
      'parking_inventory.delete',
      'parking_inventory.import',
      'booking_requests.approve',
      'booking_requests.reassign',
      'allocations.revoke',
      'team.create',
      'settings.update',
      'audit_logs.read',
      'reports.export',
      'documents.generate',
      'contact_messages.read',
      'maintenance.run',
      'eligibility_rules.update',
    ]) {
      expect(hasPermission('admin', p), p).toBe(true);
    }

    expect(hasPermission('admin', 'projects.delete')).toBe(false);
    expect(hasPermission('admin', 'users.manage')).toBe(false);
    expect(hasPermission('admin', 'users.delete')).toBe(false);
    expect(hasPermission('admin', 'settings.configure')).toBe(false);
    expect(hasPermission('admin', 'permissions.manage')).toBe(false);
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
