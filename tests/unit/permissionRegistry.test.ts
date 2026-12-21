import { describe, expect, it } from 'vitest';
import * as client from '@/lib/permissionRegistry';
import * as server from '../../functions/src/permissionRegistry';

/**
 * The permission registry is duplicated so both TS projects stay
 * self-contained. This test guarantees the copies never drift.
 */
describe('permission registry', () => {
  it('is identical on the client and the server', () => {
    expect(server.PERMISSION_MODULES).toEqual(client.PERMISSION_MODULES);
    expect(server.PERMISSION_IDS).toEqual(client.PERMISSION_IDS);
    expect(server.REGISTRY_VERSION).toEqual(client.REGISTRY_VERSION);
    for (const role of ['viewer', 'editor', 'admin', 'developer'] as const) {
      expect([...server.DEFAULT_ROLE_PERMISSIONS[role]].sort()).toEqual(
        [...client.DEFAULT_ROLE_PERMISSIONS[role]].sort(),
      );
    }
  });

  it('has unique permission identifiers', () => {
    const ids = client.PERMISSION_MODULES.flatMap((module) => module.actions.map((action) => `${module.id}.${action}`));
    expect(new Set(ids).size).toBe(ids.length);
    expect(client.PERMISSION_IDS).toEqual(ids);
  });

  it('keeps Viewers inside the customer portal', () => {
    for (const id of client.DEFAULT_ROLE_PERMISSIONS.viewer) {
      expect(client.isCustomerModule(id)).toBe(true);
    }
  });

  it('gives the Developer every registered permission', () => {
    for (const id of client.PERMISSION_IDS) {
      expect(client.DEFAULT_ROLE_PERMISSIONS.developer.has(id)).toBe(true);
    }
  });

  it('inherits Editor permissions in Admin and Admin in Developer', () => {
    for (const id of client.DEFAULT_ROLE_PERMISSIONS.editor) {
      expect(client.DEFAULT_ROLE_PERMISSIONS.admin.has(id)).toBe(true);
    }
    for (const id of client.DEFAULT_ROLE_PERMISSIONS.admin) {
      expect(client.DEFAULT_ROLE_PERMISSIONS.developer.has(id)).toBe(true);
    }
  });

  it('applies explicit deny over grants and role defaults', () => {
    const matrix = { admin: { 'projects.delete': true } };
    const result = client.resolveEffectivePermissionSet('admin', matrix, {
      granted: ['projects.delete', 'reports.read'],
      denied: ['projects.delete'],
    });
    expect(result.has('projects.delete')).toBe(false);
    expect(result.has('reports.read')).toBe(true);
  });

  it('never lets a Viewer gain staff permissions through overrides', () => {
    const result = client.resolveEffectivePermissionSet('viewer', {}, {
      granted: ['permissions.manage', 'profile.update'],
      denied: [],
    });
    expect(result.has('permissions.manage')).toBe(false);
    expect(result.has('profile.update')).toBe(true);
  });

  it('lets the role matrix override defaults and grants override configured denials', () => {
    const matrix = { editor: { 'reports.read': false, 'parking_inventory.delete': true } };
    const withoutGrant = client.resolveEffectivePermissionSet('editor', matrix, { granted: [], denied: [] });
    expect(withoutGrant.has('reports.read')).toBe(false);
    expect(withoutGrant.has('parking_inventory.delete')).toBe(true);

    const withGrant = client.resolveEffectivePermissionSet('editor', matrix, {
      granted: ['reports.read'],
      denied: [],
    });
    expect(withGrant.has('reports.read')).toBe(true);
  });

  it('sanitises overrides: unknown ids dropped and deny wins', () => {
    expect(
      client.sanitizePermissionOverrides({
        granted: ['reports.read', 'not.a.permission', 'projects.delete'],
        denied: ['projects.delete'],
      }),
    ).toEqual({ granted: ['reports.read'], denied: ['projects.delete'] });
  });
});
