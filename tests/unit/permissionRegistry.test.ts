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
});
