import { createHash, randomBytes } from 'node:crypto';
import { logger } from 'firebase-functions';
import type { DocumentReference } from 'firebase-admin/firestore';
import { REGION } from './config';
import { auth, db, FieldValue, Timestamp } from './firebase';
import { defineCallable } from './https';
import { requestContext, requirePermission } from './guards';
import { buildAuditEntry, newAuditRef } from './audit';
import { consumeRateLimit } from './rateLimit';
import { sendMail, appBaseUrl, SMTP_PASS_SECRET } from './mail';
import { invitationEmail } from './emailTemplates';
import { DEFAULT_BHK_ENTITLEMENTS, normalizeBhk } from './eligibility';
import { claimsForUser } from './claims';
import { asRecord, normalizeEmail, normalizeMobile, optionalString, requireId, requireString } from './validate';
import { alreadyExists, badRequest, failedPrecondition, notFound } from './errors';
import type { BasementDoc, BlockDoc, ProjectDoc, UserDoc } from './types';

/**
 * Customer invitations.
 *
 * Only a SHA-256 hash of the invitation token is stored in Firestore. The raw
 * token exists only in the generated URL / email, and is redeemed exactly once
 * inside a Firestore transaction.
 */

type InvitationStatus =
  | 'draft'
  | 'sent'
  | 'opened'
  | 'activated'
  | 'booking_submitted'
  | 'completed'
  | 'expired'
  | 'revoked';

interface EmailLog {
  at: Timestamp;
  to: string;
  status: 'sent' | 'failed';
  provider: string;
  error: string | null;
}

interface InvitationDoc {
  id: string;
  tokenHash: string;
  customerName: string;
  email: string;
  mobile: string;
  customerCode: string;
  projectId: string;
  projectName: string;
  blockId: string;
  blockName: string;
  flatNumber: string;
  basementIds: string[];
  basementNames: string[];
  bhkType: string | null;
  maxEntitlement: number;
  notes: string;
  status: InvitationStatus;
  createdBy: string;
  createdByName: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  expiresAt: Timestamp;
  sentAt: Timestamp | null;
  openedAt: Timestamp | null;
  activatedAt: Timestamp | null;
  usedAt: Timestamp | null;
  revokedAt: Timestamp | null;
  revokedReason: string | null;
  userId: string | null;
  bookingId: string | null;
  emailLogs: EmailLog[];
}

const COLLECTION = 'customerInvitations';
const INVITE_TTL_DAYS = 7;
const CUSTOMER_CODE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9/-]{1,29}$/;

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function newToken(): string {
  return randomBytes(32).toString('base64url');
}

function inviteUrl(token: string): string {
  return `${appBaseUrl()}/invite/${token}`;
}

function formatDate(value: Timestamp): string {
  return new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' }).format(value.toDate());
}

function validatePassword(value: unknown): string {
  const password = requireString(value, 'Password', { min: 8, max: 72 });
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    throw badRequest('Password must be at least 8 characters and include at least one letter and one number.');
  }
  return password;
}

async function findByToken(token: string): Promise<{ ref: DocumentReference; doc: InvitationDoc } | null> {
  const tokenHash = hashToken(token);
  const snap = await db.collection(COLLECTION).where('tokenHash', '==', tokenHash).limit(1).get();
  if (snap.empty) return null;
  const docSnap = snap.docs[0];
  return { ref: docSnap.ref, doc: { ...(docSnap.data() as Omit<InvitationDoc, 'id'>), id: docSnap.id } };
}

async function nextCustomerCode(): Promise<string> {
  const counterRef = db.collection('counters').doc('customerRef');
  const seq = await db.runTransaction(async (tx) => {
    const snap = await tx.get(counterRef);
    const current = ((snap.exists ? (snap.data()?.seq as number) : 0) || 0) + 1;
    tx.set(counterRef, { seq: current, updatedAt: Timestamp.now() }, { merge: true });
    return current;
  });
  return `BMP-C-${String(seq).padStart(4, '0')}`;
}

async function sendInvitationEmail(ref: DocumentReference, doc: InvitationDoc, token: string): Promise<{ ok: boolean; error?: string }> {
  const content = invitationEmail({
    customerName: doc.customerName,
    customerCode: doc.customerCode,
    projectName: doc.projectName,
    blockName: doc.blockName,
    flatNumber: doc.flatNumber,
    bhkType: doc.bhkType,
    inviteUrl: inviteUrl(token),
    expiresOn: formatDate(doc.expiresAt),
  });
  const result = await sendMail({ to: doc.email, ...content });
  const now = Timestamp.now();
  const log: EmailLog = {
    at: now,
    to: doc.email,
    status: result.ok ? 'sent' : 'failed',
    provider: result.provider,
    error: result.ok ? null : (result.error ?? 'Delivery failed').slice(0, 400),
  };
  await ref
    .set(
      {
        emailLogs: FieldValue.arrayUnion(log),
        status: result.ok ? 'sent' : doc.status === 'draft' ? 'draft' : doc.status,
        sentAt: result.ok ? now : doc.sentAt,
        updatedAt: now,
      },
      { merge: true },
    )
    .catch((error) => logger.error('[invitations] could not record email log', error));
  if (!result.ok) logger.warn('[invitations] invitation email failed', { to: doc.email, error: result.error });
  return { ok: result.ok, error: result.error };
}

// ── Admin: create ──────────────────────────────────────────────────────────

export const createCustomerInvitation = defineCallable<
  {
    customerName: string;
    email: string;
    mobile: string;
    customerCode?: string;
    projectId: string;
    blockId: string;
    flatNumber: string;
    basementIds?: string[];
    bhkType?: string;
    maxEntitlement?: number;
    notes?: string;
  },
  { invitationId: string; inviteUrl: string; customerCode: string; emailSent: boolean; warning: string | null; message: string }
>({ region: REGION, timeoutSeconds: 60, secrets: [SMTP_PASS_SECRET] }, async (request) => {
  const actor = await requirePermission(request, 'customer_invitations.create');
  const payload = asRecord(request.data);
  const customerName = requireString(payload.customerName, 'Customer name', { min: 2, max: 80 });
  const email = normalizeEmail(payload.email, 'Email address');
  const mobile = normalizeMobile(payload.mobile, 'Mobile number');
  const flatNumber = requireString(payload.flatNumber, 'Flat / unit number', { min: 1, max: 20 });
  const projectId = requireId(payload.projectId, 'Project');
  const blockId = requireId(payload.blockId, 'Block');
  const notes = optionalString(payload.notes, 'Notes', { max: 400 }) ?? '';
  const bhkType = payload.bhkType ? normalizeBhk(payload.bhkType) : null;
  if (payload.bhkType && !bhkType) throw badRequest('Apartment configuration must look like "3 BHK".');

  const [projectSnap, blockSnap] = await Promise.all([
    db.collection('projects').doc(projectId).get(),
    db.collection('blocks').doc(blockId).get(),
  ]);
  if (!projectSnap.exists || !blockSnap.exists) throw notFound('Project or block not found.');
  const project = projectSnap.data() as ProjectDoc;
  const block = blockSnap.data() as BlockDoc;
  if (block.projectId !== projectId) throw badRequest('The selected block does not belong to this project.');
  if (project.status !== 'active' || block.status !== 'active') {
    throw failedPrecondition('The selected project or block is inactive.');
  }

  const basementIds = Array.isArray(payload.basementIds)
    ? [...new Set(payload.basementIds.map((id) => requireId(id, 'Basement')))]
    : [];
  const basementNames: string[] = [];
  for (const basementId of basementIds) {
    const snap = await db.collection('basements').doc(basementId).get();
    if (!snap.exists) throw notFound(`Basement ${basementId} not found.`);
    const basement = snap.data() as BasementDoc;
    if (basement.blockId !== blockId) throw badRequest('All eligible basements must belong to the selected block.');
    basementNames.push(basement.name);
  }

  // One live invitation per email address.
  const existingInvite = await db
    .collection(COLLECTION)
    .where('email', '==', email)
    .where('status', 'in', ['draft', 'sent', 'opened'])
    .limit(1)
    .get();
  if (!existingInvite.empty) {
    throw alreadyExists('A pending invitation already exists for this email. Resend or revoke it instead.');
  }

  let customerCode: string;
  if (payload.customerCode !== undefined && payload.customerCode !== null && String(payload.customerCode).trim() !== '') {
    customerCode = requireString(payload.customerCode, 'Customer ID', {
      min: 2,
      max: 30,
      pattern: CUSTOMER_CODE_PATTERN,
      patternMessage: 'Customer ID may contain letters, numbers, hyphens or slashes (2-30 characters).',
    }).toUpperCase();
    const clash = await db.collection('users').where('customerCode', '==', customerCode).limit(1).get();
    if (!clash.empty) throw alreadyExists(`Customer ID ${customerCode} is already assigned to an account.`);
  } else {
    customerCode = await nextCustomerCode();
  }

  const policy = project.parkingPolicy?.bhkEntitlements ?? DEFAULT_BHK_ENTITLEMENTS;
  let maxEntitlement = bhkType ? Math.max(0, policy[bhkType] ?? 0) : 1;
  if (payload.maxEntitlement !== undefined && payload.maxEntitlement !== null) {
    const override = Number(payload.maxEntitlement);
    if (!Number.isInteger(override) || override < 0 || override > 10) {
      throw badRequest('Maximum entitlement must be a whole number between 0 and 10.');
    }
    maxEntitlement = override;
  }

  const now = Timestamp.now();
  const token = newToken();
  const ref = db.collection(COLLECTION).doc();
  const doc: Omit<InvitationDoc, 'id'> = {
    tokenHash: hashToken(token),
    customerName,
    email,
    mobile,
    customerCode,
    projectId,
    projectName: project.name,
    blockId,
    blockName: block.name,
    flatNumber,
    basementIds,
    basementNames,
    bhkType,
    maxEntitlement,
    notes,
    status: 'draft',
    createdBy: actor.uid,
    createdByName: actor.name,
    createdAt: now,
    updatedAt: now,
    expiresAt: Timestamp.fromMillis(now.toMillis() + INVITE_TTL_DAYS * 86_400_000),
    sentAt: null,
    openedAt: null,
    activatedAt: null,
    usedAt: null,
    revokedAt: null,
    revokedReason: null,
    userId: null,
    bookingId: null,
    emailLogs: [],
  };

  await ref.set(doc);
  await newAuditRef().set(
    buildAuditEntry({
      actor,
      action: 'invitation.created',
      entityType: 'customerInvitation',
      entityId: ref.id,
      projectId,
      summary: `Invitation created for ${customerName} (${customerCode}) - ${project.name} / ${block.name} / Flat ${flatNumber}`,
      metadata: { customerCode, email, bhkType, maxEntitlement, basementIds },
      request: requestContext(request),
    }),
  );

  const sent = await sendInvitationEmail(ref, { ...doc, id: ref.id }, token);
  return {
    invitationId: ref.id,
    inviteUrl: inviteUrl(token),
    customerCode,
    emailSent: sent.ok,
    warning: sent.ok ? null : `Invitation saved but the email could not be sent: ${sent.error ?? 'unknown error'}. Copy the link and share it manually.`,
    message: sent.ok
      ? `Invitation sent to ${email}. The link is single-use and expires in ${INVITE_TTL_DAYS} days.`
      : 'Invitation saved. Email delivery failed - copy the secure link and share it manually.',
  };
});

// ── Admin: resend / regenerate / revoke ────────────────────────────────────

async function loadInvitation(invitationId: string) {
  const ref = db.collection(COLLECTION).doc(invitationId);
  const snap = await ref.get();
  if (!snap.exists) throw notFound('Invitation not found.');
  return { ref, doc: { ...(snap.data() as Omit<InvitationDoc, 'id'>), id: snap.id } };
}

export const resendCustomerInvitation = defineCallable<
  { invitationId: string },
  { inviteUrl: string; emailSent: boolean; warning: string | null; message: string }
>({ region: REGION, timeoutSeconds: 60, secrets: [SMTP_PASS_SECRET] }, async (request) => {
  const actor = await requirePermission(request, 'customer_invitations.manage');
  const payload = asRecord(request.data);
  const invitationId = requireId(payload.invitationId, 'Invitation id');
  const { ref, doc } = await loadInvitation(invitationId);
  if (['activated', 'booking_submitted', 'completed', 'revoked'].includes(doc.status)) {
    throw failedPrecondition('This invitation has already been used or revoked and cannot be resent.');
  }

  const token = newToken();
  const expiresAt = Timestamp.fromMillis(Date.now() + INVITE_TTL_DAYS * 86_400_000);
  await ref.set({ tokenHash: hashToken(token), expiresAt, status: 'sent', updatedAt: Timestamp.now() }, { merge: true });
  const sent = await sendInvitationEmail(ref, { ...doc, expiresAt, status: 'sent' }, token);
  await newAuditRef().set(
    buildAuditEntry({
      actor,
      action: 'invitation.resent',
      entityType: 'customerInvitation',
      entityId: invitationId,
      projectId: doc.projectId,
      summary: `Invitation link regenerated and resent to ${doc.email}`,
      metadata: { customerCode: doc.customerCode },
      request: requestContext(request),
    }),
  );
  return {
    inviteUrl: inviteUrl(token),
    emailSent: sent.ok,
    warning: sent.ok ? null : `Email failed: ${sent.error ?? 'unknown error'}. Share the link manually.`,
    message: sent.ok ? `Invitation resent to ${doc.email}. The previous link is now invalid.` : 'New link generated but the email failed.',
  };
});

export const revokeCustomerInvitation = defineCallable<
  { invitationId: string; reason?: string },
  { message: string }
>({ region: REGION }, async (request) => {
  const actor = await requirePermission(request, 'customer_invitations.revoke');
  const payload = asRecord(request.data);
  const invitationId = requireId(payload.invitationId, 'Invitation id');
  const reason = optionalString(payload.reason, 'Reason', { max: 300 }) ?? 'Revoked by the society office';
  const { ref, doc } = await loadInvitation(invitationId);
  if (['activated', 'completed'].includes(doc.status)) {
    throw failedPrecondition('An activated invitation cannot be revoked - manage the customer account instead.');
  }
  await ref.set(
    { status: 'revoked', revokedAt: Timestamp.now(), revokedReason: reason, updatedAt: Timestamp.now() },
    { merge: true },
  );
  await newAuditRef().set(
    buildAuditEntry({
      actor,
      action: 'invitation.revoked',
      entityType: 'customerInvitation',
      entityId: invitationId,
      projectId: doc.projectId,
      summary: `Invitation revoked for ${doc.customerName} (${doc.customerCode})`,
      metadata: { reason },
      request: requestContext(request),
    }),
  );
  return { message: 'Invitation revoked. The link can no longer be used.' };
});

// ── Public: look up a token ────────────────────────────────────────────────

export interface InvitationPreview {
  valid: boolean;
  reason: 'not_found' | 'expired' | 'revoked' | 'used' | null;
  customerName?: string;
  customerCode?: string;
  projectName?: string;
  blockName?: string;
  flatNumber?: string;
  bhkType?: string | null;
  maxEntitlement?: number;
  basementNames?: string[];
  expiresAt?: string;
}

export const getCustomerInvitationByToken = defineCallable<
  { token: string },
  InvitationPreview
>({ region: REGION }, async (request) => {
  const payload = asRecord(request.data);
  const token = requireString(payload.token, 'Invitation token', { min: 20, max: 200 });
  const ip = request.rawRequest?.ip || 'unknown';
  await consumeRateLimit(`invite_${createHash('sha256').update(ip).digest('hex').slice(0, 24)}`, 'invitationLookup', 30, 600);

  const found = await findByToken(token);
  if (!found) return { valid: false, reason: 'not_found' };
  const { doc } = found;
  if (doc.status === 'revoked') return { valid: false, reason: 'revoked' };
  if (['activated', 'booking_submitted', 'completed'].includes(doc.status)) return { valid: false, reason: 'used' };
  if (doc.expiresAt.toMillis() <= Date.now() || doc.status === 'expired') return { valid: false, reason: 'expired' };

  if (doc.status === 'sent') {
    await found.ref
      .set({ status: 'opened', openedAt: Timestamp.now(), updatedAt: Timestamp.now() }, { merge: true })
      .catch(() => undefined);
  }

  return {
    valid: true,
    reason: null,
    customerName: doc.customerName,
    customerCode: doc.customerCode,
    projectName: doc.projectName,
    blockName: doc.blockName,
    flatNumber: doc.flatNumber,
    bhkType: doc.bhkType,
    maxEntitlement: doc.maxEntitlement,
    basementNames: doc.basementNames,
    expiresAt: doc.expiresAt.toDate().toISOString(),
  };
});

// ── Public: activate the account (single use) ─────────────────────────────

export const activateCustomerInvitation = defineCallable<
  { token: string; password: string },
  { email: string; message: string }
>({ region: REGION, timeoutSeconds: 60 }, async (request) => {
  const payload = asRecord(request.data);
  const token = requireString(payload.token, 'Invitation token', { min: 20, max: 200 });
  const password = validatePassword(payload.password);
  const ip = request.rawRequest?.ip || 'unknown';
  await consumeRateLimit(`invite_${createHash('sha256').update(ip).digest('hex').slice(0, 24)}`, 'invitationActivate', 10, 3600);

  const found = await findByToken(token);
  if (!found) throw notFound('This invitation link has already been used or has expired. Please contact the BMP administration team if you need assistance.');
  const { ref, doc } = found;
  if (doc.status === 'revoked') throw failedPrecondition('This invitation was revoked. Please contact your society office.');
  if (['activated', 'booking_submitted', 'completed'].includes(doc.status)) {
    throw failedPrecondition('This invitation link has already been used. Please sign in to your account instead.');
  }
  if (doc.expiresAt.toMillis() <= Date.now() || doc.status === 'expired') {
    throw failedPrecondition('This invitation link has expired. Please contact the BMP administration team for a new invitation.');
  }

  // Create (or reuse a half-created) Firebase Auth account for the invitee.
  let uid: string;
  try {
    const existing = await auth.getUserByEmail(doc.email);
    const profile = await db.collection('users').doc(existing.uid).get();
    if (profile.exists) {
      throw alreadyExists('An account already exists for this email. Please sign in instead.');
    }
    uid = existing.uid;
    await auth.updateUser(uid, { password, displayName: doc.customerName });
  } catch (error) {
    if (error instanceof Error && 'code' in error && String((error as { code?: string }).code).includes('already-exists')) throw error;
    if (error instanceof Error && 'code' in error && (error as { code?: string }).code === 'auth/user-not-found') {
      const created = await auth.createUser({
        email: doc.email,
        password,
        displayName: doc.customerName,
        emailVerified: false,
      });
      uid = created.uid;
    } else if (error instanceof Error && (error as { code?: string }).code === 'auth/email-already-exists') {
      throw alreadyExists('An account already exists for this email. Please sign in instead.');
    } else {
      throw error;
    }
  }

  await auth.setCustomUserClaims(uid, claimsForUser({ role: 'viewer', status: 'active', projectId: doc.projectId, blockId: doc.blockId }));
  const now = Timestamp.now();
  const userRef = db.collection('users').doc(uid);

  await db.runTransaction(async (tx) => {
    const fresh = await tx.get(ref);
    if (!fresh.exists) throw failedPrecondition('This invitation is no longer available.');
    const current = fresh.data() as InvitationDoc;
    if (current.tokenHash !== hashToken(token) || !['sent', 'opened'].includes(current.status)) {
      throw failedPrecondition('This invitation link has already been used or has expired. Please contact the BMP administration team if you need assistance.');
    }
    if (current.expiresAt.toMillis() <= now.toMillis()) {
      throw failedPrecondition('This invitation link has expired. Please contact the BMP administration team for a new invitation.');
    }

    const profile: UserDoc = {
      uid,
      email: current.email,
      fullName: current.customerName,
      mobile: current.mobile,
      customerCode: current.customerCode,
      role: 'viewer',
      status: 'active',
      projectId: current.projectId,
      projectName: current.projectName,
      blockId: current.blockId,
      blockName: current.blockName,
      flatNumber: current.flatNumber,
      bhkType: current.bhkType,
      preferredEmail: null,
      pendingEmail: null,
      activeBookingCount: 0,
      allocatedSlotCount: 0,
      lastLockSlotId: null,
      invitationId: ref.id,
      createdAt: now,
      updatedAt: now,
      createdBy: 'invitation',
      updatedBy: null,
    };

    tx.set(userRef, profile, { merge: true });
    tx.set(
      ref,
      {
        status: 'activated',
        activatedAt: now,
        usedAt: now,
        userId: uid,
        updatedAt: now,
      },
      { merge: true },
    );
    tx.set(
      newAuditRef(),
      buildAuditEntry({
        actor: { uid, name: current.customerName, role: 'viewer' },
        action: 'invitation.activated',
        entityType: 'customerInvitation',
        entityId: ref.id,
        projectId: current.projectId,
        summary: `${current.customerName} activated invitation ${current.customerCode}`,
        metadata: { customerCode: current.customerCode, email: current.email, userId: uid },
      }),
    );
  });

  return {
    email: doc.email,
    message: 'Your account is active. Signing you in…',
  };
});
