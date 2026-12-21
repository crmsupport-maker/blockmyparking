import { db, Timestamp } from './firebase';
import type { DocumentReference } from 'firebase-admin/firestore';
import { REGION } from './config';
import { defineCallable } from './https';
import { getActor, requestContext, requirePermission } from './guards';
import { buildAuditEntry, newAuditRef } from './audit';
import {
  DEFAULT_ROLE_PERMISSIONS,
  PERMISSION_IDS,
  isCustomerModule,
  isPermissionId,
  type RegistryRole,
} from './permissionRegistry';
import {
  effectivePermissionsFor,
  getRolePermissionMatrix,
  invalidatePermissionCache,
  sanitizeOverrides,
  type PermissionOverrides,
  type RolePermissionMatrix,
} from './effectivePermissions';
import { badRequest, notFound, permissionDenied } from './errors';
import { asRecord, optionalString, requireId, requireString } from './validate';
import type { UserDoc } from './types';

const EDITABLE_ROLES: RegistryRole[] = ['admin', 'editor', 'viewer'];

interface PresetDoc {
  id: string;
  name: string;
  description: string;
  permissions: string[];
  createdAt: Timestamp;
  updatedAt: Timestamp;
  createdBy: string;
  createdByName: string;
  updatedBy: string;
  updatedByName: string;
}

function assertEditableRole(value: unknown): RegistryRole {
  if (typeof value !== 'string' || !EDITABLE_ROLES.includes(value as RegistryRole)) {
    throw badRequest('Role must be one of: admin, editor, viewer. The Developer role always holds every permission.');
  }
  return value as RegistryRole;
}

function cleanPermissionList(raw: unknown): string[] {
  if (!Array.isArray(raw)) throw badRequest('Permissions must be a list.');
  const out = new Set<string>();
  for (const entry of raw) {
    if (!isPermissionId(entry)) throw badRequest(`Unknown permission: ${String(entry)}`);
    out.add(entry);
  }
  return [...out].sort();
}

async function loadPreset(presetId: string): Promise<PresetDoc> {
  const snap = await db.collection('permissionPresets').doc(presetId).get();
  if (!snap.exists) throw notFound('Permission preset not found.');
  return { ...(snap.data() as Omit<PresetDoc, 'id'>), id: snap.id };
}

// ── Read the centre ─────────────────────────────────────────────────────────

export const getPermissionCentre = defineCallable<
  Record<string, unknown> | undefined,
  {
    registryVersion: number;
    roleMatrix: RolePermissionMatrix;
    roleDefaults: Record<string, string[]>;
    presets: PresetDoc[];
    updatedAt: number | null;
    updatedByName: string | null;
  }
>({ region: REGION }, async (request) => {
  await requirePermission(request, 'permissions.read');
  const [matrix, settingsSnap, presetsSnap] = await Promise.all([
    getRolePermissionMatrix(),
    db.collection('systemSettings').doc('rolePermissions').get(),
    db.collection('permissionPresets').orderBy('name').limit(200).get(),
  ]);
  const settings = settingsSnap.data() ?? {};
  const roleDefaults = Object.fromEntries(
    EDITABLE_ROLES.map((role) => [role, [...DEFAULT_ROLE_PERMISSIONS[role]].sort()]),
  );
  return {
    registryVersion: 1,
    roleMatrix: matrix,
    roleDefaults,
    presets: presetsSnap.docs.map((doc) => ({ ...(doc.data() as Omit<PresetDoc, 'id'>), id: doc.id })),
    updatedAt: settings.updatedAt?.toMillis?.() ?? null,
    updatedByName: (settings.updatedByName as string | undefined) ?? null,
  };
});

/** Any active account can ask for its own effective permission set. */
export const getMyPermissions = defineCallable<
  Record<string, unknown> | undefined,
  { role: RegistryRole; permissions: string[] }
>({ region: REGION }, async (request) => {
  const actor = await getActor(request);
  const permissions = await effectivePermissionsFor(actor.profile);
  return { role: actor.role, permissions: [...permissions].sort() };
});

// ── Role-wide matrix ───────────────────────────────────────────────────────

export const saveRolePermissions = defineCallable<
  { role: RegistryRole; permissions: Record<string, boolean>; reason?: string },
  { role: RegistryRole; granted: number; revoked: number; affectedUsers: number; message: string }
>({ region: REGION }, async (request) => {
  const actor = await requirePermission(request, 'permissions.manage');
  const payload = asRecord(request.data);
  const role = assertEditableRole(payload.role);
  const reason = optionalString(payload.reason, 'Reason', { max: 300 });
  const input = asRecord(payload.permissions, 'Permissions');

  const next: Record<string, boolean> = {};
  for (const id of PERMISSION_IDS) {
    const value = input[id];
    if (value === undefined) continue;
    if (typeof value !== 'boolean') throw badRequest(`Permission ${id} must be true or false.`);
    if (value && role === 'viewer' && !isCustomerModule(id)) {
      throw badRequest('Viewer accounts can only hold customer-portal permissions.');
    }
    next[id] = value;
  }
  if (Object.keys(next).length === 0) throw badRequest('No permissions were provided.');

  const matrix = await getRolePermissionMatrix();
  const previous = matrix[role] ?? {};
  const granted = Object.keys(next).filter((id) => next[id] && previous[id] !== true);
  const revoked = Object.keys(next).filter((id) => !next[id] && previous[id] !== false);

  const updatedMatrix: RolePermissionMatrix = {
    ...matrix,
    [role]: { ...previous, ...next },
  };

  // Bulk revocation must reach every member of the role: strip individual
  // grants for permissions the role no longer allows.
  const effectiveAfter = new Set(
    PERMISSION_IDS.filter((id) => {
      if (role === 'viewer' && !isCustomerModule(id)) return false;
      const value = updatedMatrix[role]?.[id];
      return typeof value === 'boolean' ? value : DEFAULT_ROLE_PERMISSIONS[role].has(id);
    }),
  );
  const affected: { ref: DocumentReference; overrides: PermissionOverrides }[] = [];
  const members = await db.collection('users').where('role', '==', role).limit(500).get();
  for (const doc of members.docs) {
    const overrides = sanitizeOverrides((doc.data() as UserDoc).permissionOverrides);
    const stripped = overrides.granted.filter((id) => !effectiveAfter.has(id));
    if (stripped.length > 0) {
      affected.push({
        ref: doc.ref,
        overrides: { granted: overrides.granted.filter((id) => effectiveAfter.has(id)), denied: overrides.denied },
      });
    }
  }

  const now = Timestamp.now();
  const auditRef = newAuditRef();
  const batch = db.batch();
  batch.set(
    db.collection('systemSettings').doc('rolePermissions'),
    { matrix: updatedMatrix, updatedAt: now, updatedBy: actor.uid, updatedByName: actor.name },
    { merge: true },
  );
  for (const entry of affected) {
    batch.set(entry.ref, { permissionOverrides: entry.overrides, updatedAt: now, updatedBy: actor.uid }, { merge: true });
  }
  batch.set(
    auditRef,
    buildAuditEntry({
      actor,
      action: 'permissions.role_updated',
      entityType: 'permissions',
      entityId: `role:${role}`,
      summary: `Updated ${role} permissions (${granted.length} granted, ${revoked.length} revoked)`,
      metadata: {
        role,
        granted,
        revoked,
        changed: Object.keys(next).filter((id) => (previous[id] ?? DEFAULT_ROLE_PERMISSIONS[role].has(id)) !== next[id]),
        affectedUsers: affected.length,
        reason: reason ?? null,
      },
      request: requestContext(request),
    }),
  );
  await batch.commit();
  invalidatePermissionCache();

  return {
    role,
    granted: granted.length,
    revoked: revoked.length,
    affectedUsers: affected.length,
    message: `${role} permissions saved. ${affected.length} user override(s) adjusted.`,
  };
});

// ── Individual user overrides ──────────────────────────────────────────────

export const saveUserPermissions = defineCallable<
  { userId: string; granted: string[]; denied: string[]; reason?: string },
  { userId: string; granted: number; denied: number; message: string }
>({ region: REGION }, async (request) => {
  const actor = await requirePermission(request, 'permissions.manage');
  const payload = asRecord(request.data);
  const userId = requireId(payload.userId, 'User id');
  const reason = optionalString(payload.reason, 'Reason', { max: 300 });
  const granted = cleanPermissionList(payload.granted ?? []);
  const denied = cleanPermissionList(payload.denied ?? []);

  const ref = db.collection('users').doc(userId);
  const snap = await ref.get();
  if (!snap.exists) throw notFound('User not found.');
  const target = snap.data() as UserDoc;
  if (target.role === 'developer') {
    throw permissionDenied('Developer permissions cannot be modified.');
  }
  if (target.role === 'viewer') {
    const invalid = [...granted, ...denied].filter((id) => !isCustomerModule(id));
    if (invalid.length > 0) {
      throw badRequest('Viewer accounts can only hold customer-portal permissions.');
    }
  }
  const overrides = sanitizeOverrides({ granted, denied });
  const before = sanitizeOverrides(target.permissionOverrides);

  const now = Timestamp.now();
  const auditRef = newAuditRef();
  const batch = db.batch();
  batch.set(ref, { permissionOverrides: overrides, updatedAt: now, updatedBy: actor.uid }, { merge: true });
  batch.set(
    auditRef,
    buildAuditEntry({
      actor,
      action: 'permissions.user_updated',
      entityType: 'user',
      entityId: userId,
      summary: `Updated permissions for ${target.fullName} (${target.role})`,
      metadata: {
        userId,
        targetName: target.fullName,
        targetRole: target.role,
        before,
        after: overrides,
        reason: reason ?? null,
      },
      request: requestContext(request),
    }),
  );
  await batch.commit();

  return {
    userId,
    granted: overrides.granted.length,
    denied: overrides.denied.length,
    message: `Permissions updated for ${target.fullName}.`,
  };
});

// ── Presets ────────────────────────────────────────────────────────────────

export const savePermissionPreset = defineCallable<
  { presetId?: string; name: string; description?: string; permissions: string[] },
  { presetId: string; message: string }
>({ region: REGION }, async (request) => {
  const actor = await requirePermission(request, 'permissions.manage');
  const payload = asRecord(request.data);
  const name = requireString(payload.name, 'Preset name', { min: 2, max: 60 });
  const description = optionalString(payload.description, 'Description', { max: 200 }) ?? '';
  const permissions = cleanPermissionList(payload.permissions);
  if (permissions.length === 0) throw badRequest('Choose at least one permission for the preset.');

  const now = Timestamp.now();
  const presetId = payload.presetId ? requireId(payload.presetId, 'Preset id') : db.collection('permissionPresets').doc().id;
  const ref = db.collection('permissionPresets').doc(presetId);
  const existing = await ref.get();
  const base = existing.exists ? (existing.data() as PresetDoc) : null;

  const data: Omit<PresetDoc, 'id'> = {
    name,
    description,
    permissions,
    createdAt: base?.createdAt ?? now,
    updatedAt: now,
    createdBy: base?.createdBy ?? actor.uid,
    createdByName: base?.createdByName ?? actor.name,
    updatedBy: actor.uid,
    updatedByName: actor.name,
  };
  const auditRef = newAuditRef();
  const batch = db.batch();
  batch.set(ref, data);
  batch.set(
    auditRef,
    buildAuditEntry({
      actor,
      action: existing.exists ? 'permissions.preset_updated' : 'permissions.preset_created',
      entityType: 'permissionPreset',
      entityId: presetId,
      summary: `${existing.exists ? 'Updated' : 'Created'} permission preset "${name}" (${permissions.length} permissions)`,
      metadata: { presetId, name, permissions },
      request: requestContext(request),
    }),
  );
  await batch.commit();
  return { presetId, message: `Preset "${name}" saved.` };
});

export const deletePermissionPreset = defineCallable<
  { presetId: string },
  { message: string }
>({ region: REGION }, async (request) => {
  const actor = await requirePermission(request, 'permissions.manage');
  const payload = asRecord(request.data);
  const presetId = requireId(payload.presetId, 'Preset id');
  const preset = await loadPreset(presetId);

  const auditRef = newAuditRef();
  const batch = db.batch();
  batch.delete(db.collection('permissionPresets').doc(presetId));
  batch.set(
    auditRef,
    buildAuditEntry({
      actor,
      action: 'permissions.preset_deleted',
      entityType: 'permissionPreset',
      entityId: presetId,
      summary: `Deleted permission preset "${preset.name}"`,
      metadata: { presetId, name: preset.name },
      request: requestContext(request),
    }),
  );
  await batch.commit();
  return { message: `Preset "${preset.name}" deleted.` };
});

export const applyPermissionPreset = defineCallable<
  { presetId: string; target: 'role' | 'user'; role?: RegistryRole; userId?: string },
  { message: string }
>({ region: REGION }, async (request) => {
  const actor = await requirePermission(request, 'permissions.manage');
  const payload = asRecord(request.data);
  const presetId = requireId(payload.presetId, 'Preset id');
  const target = payload.target;
  if (target !== 'role' && target !== 'user') throw badRequest('Target must be "role" or "user".');
  const preset = await loadPreset(presetId);

  if (target === 'role') {
    const role = assertEditableRole(payload.role);
    const matrix = await getRolePermissionMatrix();
    const next = { ...(matrix[role] ?? {}) };
    for (const id of preset.permissions) {
      if (role === 'viewer' && !isCustomerModule(id)) continue;
      next[id] = true;
    }
    const now = Timestamp.now();
    const auditRef = newAuditRef();
    const batch = db.batch();
    batch.set(
      db.collection('systemSettings').doc('rolePermissions'),
      { matrix: { ...matrix, [role]: next }, updatedAt: now, updatedBy: actor.uid, updatedByName: actor.name },
      { merge: true },
    );
    batch.set(
      auditRef,
      buildAuditEntry({
        actor,
        action: 'permissions.preset_applied',
        entityType: 'permissions',
        entityId: `role:${role}`,
        summary: `Applied preset "${preset.name}" to ${role}`,
        metadata: { presetId, presetName: preset.name, target: 'role', role, permissions: preset.permissions },
        request: requestContext(request),
      }),
    );
    await batch.commit();
    invalidatePermissionCache();
    return { message: `Preset "${preset.name}" applied to all ${role} accounts.` };
  }

  const userId = requireId(payload.userId, 'User id');
  const ref = db.collection('users').doc(userId);
  const snap = await ref.get();
  if (!snap.exists) throw notFound('User not found.');
  const user = snap.data() as UserDoc;
  if (user.role === 'developer') throw permissionDenied('Developer permissions cannot be modified.');
  const before = sanitizeOverrides(user.permissionOverrides);
  const allowed = preset.permissions.filter(
    (id) => user.role !== 'viewer' || isCustomerModule(id),
  );
  const overrides: PermissionOverrides = {
    granted: [...new Set([...before.granted, ...allowed])].filter((id) => !before.denied.includes(id)).sort(),
    denied: before.denied,
  };
  const now = Timestamp.now();
  const auditRef = newAuditRef();
  const batch = db.batch();
  batch.set(ref, { permissionOverrides: overrides, updatedAt: now, updatedBy: actor.uid }, { merge: true });
  batch.set(
    auditRef,
    buildAuditEntry({
      actor,
      action: 'permissions.preset_applied',
      entityType: 'user',
      entityId: userId,
      summary: `Applied preset "${preset.name}" to ${user.fullName}`,
      metadata: { presetId, presetName: preset.name, target: 'user', userId, permissions: allowed },
      request: requestContext(request),
    }),
  );
  await batch.commit();
  return { message: `Preset "${preset.name}" applied to ${user.fullName}.` };
});
