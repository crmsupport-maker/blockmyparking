import type { CallableRequest } from 'firebase-functions/v2/https';
import { db } from './firebase';
import { failedPrecondition, permissionDenied, unauthenticated } from './errors';
import { hasEffectivePermission } from './effectivePermissions';
import type { Role } from './config';
import type { UserDoc } from './types';

export interface Actor {
  uid: string;
  name: string;
  email: string;
  role: Role;
  status: 'active' | 'disabled';
  profile: UserDoc;
}

/**
 * Resolves the caller from their verified Firebase ID token and loads their
 * profile from Firestore. The Firestore profile — never a client-supplied
 * value or stale claim — is the source of truth for role & status.
 */
export async function getActor(request: CallableRequest): Promise<Actor> {
  const uid = request.auth?.uid;
  if (!uid) throw unauthenticated();
  const snap = await db.collection('users').doc(uid).get();
  if (!snap.exists) {
    throw failedPrecondition(
      'Your BMP profile is not set up yet. Please complete your registration first.',
    );
  }
  const profile = snap.data() as UserDoc;
  if (profile.status !== 'active') {
    throw permissionDenied('Your account has been disabled. Please contact the administrator.');
  }
  return {
    uid,
    name: profile.fullName || 'User',
    email: profile.email || request.auth?.token?.email || '',
    role: profile.role,
    status: profile.status,
    profile,
  };
}

/** Requires an active account holding `permission` in its effective permission set. */
export async function requirePermission(
  request: CallableRequest,
  permission: string,
): Promise<Actor> {
  const actor = await getActor(request);
  if (!(await hasEffectivePermission(actor.profile, permission))) {
    throw permissionDenied('You do not have permission to perform this action.');
  }
  return actor;
}

/** Customer-facing actions are only available to active Viewer accounts. */
export async function requireViewer(request: CallableRequest): Promise<Actor> {
  const actor = await getActor(request);
  if (actor.role !== 'viewer') {
    throw permissionDenied('This action is only available to customer (Viewer) accounts.');
  }
  return actor;
}

/** Minimal request context stored with security-relevant audit entries. */
export function requestContext(request: CallableRequest) {
  return { rawRequest: request.rawRequest as { ip?: string; headers?: Record<string, unknown> } };
}
