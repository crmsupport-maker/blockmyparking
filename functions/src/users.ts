import { REGION, ROLES, type Role } from './config';
import { auth, db, Timestamp } from './firebase';
import { defineCallable } from './https';
import { getActor, requestContext, type Actor } from './guards';
import { buildAuditEntry, newAuditRef } from './audit';
import { getNotificationSettings } from './settings';
import { buildNotification } from './notifications';
import { consumeRateLimit } from './rateLimit';
import { assignableRoles, canManageUser } from './permissions';
import { normalizeBhk } from './eligibility';
import { claimsForUser } from './claims';
import {
  asRecord,
  normalizeEmail,
  normalizeMobile,
  optionalString,
  requireEnum,
  requireId,
  requireString,
} from './validate';
import {
  alreadyExists,
  badRequest,
  failedPrecondition,
  notFound,
  permissionDenied,
  unauthenticated,
} from './errors';
import type { BlockDoc, ProjectDoc, UserDoc } from './types';

const ROLE_LABELS: Record<Role, string> = {
  viewer: 'Customer (Viewer)',
  editor: 'Editor',
  admin: 'Admin',
  developer: 'Developer',
};

function mapAuthError(error: unknown): never {
  const code = (error as { code?: string })?.code ?? '';
  if (code === 'auth/email-already-exists') {
    throw alreadyExists('An account with this email address already exists.');
  }
  if (code === 'auth/invalid-password' || code === 'auth/invalid-credential') {
    throw badRequest('The password does not meet Firebase security requirements.');
  }
  if (code === 'auth/invalid-email') throw badRequest('The email address is not valid.');
  throw error;
}

function validatePassword(value: unknown): string {
  const password = requireString(value, 'Password', { min: 8, max: 72 });
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    throw badRequest('Password must be at least 8 characters and include at least one letter and one number.');
  }
  return password;
}

async function loadActiveProjectAndBlock(projectId: string, blockId: string) {
  const [projectSnap, blockSnap] = await Promise.all([
    db.collection('projects').doc(projectId).get(),
    db.collection('blocks').doc(blockId).get(),
  ]);
  const project = projectSnap.data() as ProjectDoc | undefined;
  const block = blockSnap.data() as BlockDoc | undefined;
  if (!project || project.status !== 'active') {
    throw failedPrecondition('The selected residential project is not accepting registrations right now.');
  }
  if (!block || block.projectId !== projectId || block.status !== 'active') {
    throw failedPrecondition('The selected block is not available in this project.');
  }
  return { project, block };
}

// ── registerCustomer ────────────────────────────────────────────────────────

export const registerCustomer = defineCallable<
  {
    fullName: string;
    mobile: string;
    customerCode: string;
    projectId: string;
    blockId: string;
    flatNumber: string;
  },
  { message: string }
>({ region: REGION }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw unauthenticated();
  const email =
    typeof request.auth?.token?.email === 'string' ? request.auth.token.email.toLowerCase() : '';
  if (!email) {
    throw failedPrecondition('Your sign-in account has no email address. Please register with email and password.');
  }
  await consumeRateLimit(uid, 'registerCustomer', 10, 3600);

  const payload = asRecord(request.data);
  const fullName = requireString(payload.fullName, 'Full name', { min: 2, max: 80 });
  const mobile = normalizeMobile(payload.mobile, 'Mobile number');
  const customerCode = requireString(payload.customerCode, 'Customer ID / CRM reference', {
    min: 2,
    max: 30,
    pattern: /^[A-Za-z0-9][A-Za-z0-9/-]{1,29}$/,
    patternMessage: 'Customer ID may contain letters, numbers, hyphens or slashes (2–30 characters).',
  }).toUpperCase();
  const flatNumber = requireString(payload.flatNumber, 'Flat / unit number', { min: 1, max: 20 });
  const projectId = requireId(payload.projectId, 'Project');
  const blockId = requireId(payload.blockId, 'Block');

  const userRef = db.collection('users').doc(uid);
  const existing = await userRef.get();
  if (existing.exists) {
    throw alreadyExists('Your customer profile is already registered. Please sign in to continue.');
  }
  const { project, block } = await loadActiveProjectAndBlock(projectId, blockId);
  const notifySettings = await getNotificationSettings();

  // Custom claims are set before the profile is created. Only the non-privileged
  // Viewer role can ever be self-assigned — privileged roles are provisioned by
  // staff-only callables or the operator script.
  await auth.setCustomUserClaims(uid, claimsForUser({ role: 'viewer', status: 'active', projectId, blockId }));
  await auth.updateUser(uid, { displayName: fullName }).catch(() => undefined);

  const now = Timestamp.now();
  const profile: UserDoc = {
    uid,
    email,
    fullName,
    mobile,
    customerCode,
    role: 'viewer',
    status: 'active',
    projectId: project.id,
    projectName: project.name,
    blockId: block.id,
    blockName: block.name,
    flatNumber,
    activeBookingCount: 0,
    lastLockSlotId: null,
    createdAt: now,
    updatedAt: now,
    createdBy: 'self',
    updatedBy: null,
  };

  const notification = buildNotification(
    {
      userId: uid,
      type: 'account_welcome',
      title: 'Welcome to BMP — Block My Parking',
      message: `Your customer profile is ready. You are registered to ${project.name}, ${block.name}, Flat ${flatNumber}. Explore available parking spaces in your block and submit your first request.`,
      emailTo: notifySettings.notifyOnSubmit ? email : null,
      email: notifySettings.notifyOnSubmit
        ? {
            subject: 'Welcome to BMP — Block My Parking',
            heading: `Welcome to BMP, ${fullName}!`,
            lines: [
              `Your customer profile has been created for ${project.name} · ${block.name} · Flat / Unit ${flatNumber}.`,
              `Customer ID: ${customerCode}`,
              'You can now explore live parking availability in your block, hold a preferred parking space and submit a booking request for society approval.',
            ],
            ctaLabel: 'Explore parking spaces',
            ctaPath: '/portal/find',
          }
        : null,
    },
    now,
  );
  const { id: notificationId, ...notificationData } = notification;
  const auditRef = newAuditRef();
  const actor: Actor = { uid, name: fullName, email, role: 'viewer', status: 'active', profile };

  await db.runTransaction(async (tx) => {
    const fresh = await tx.get(userRef);
    if (fresh.exists) {
      throw alreadyExists('Your customer profile is already registered. Please sign in to continue.');
    }
    tx.set(userRef, profile);
    tx.set(db.collection('notifications').doc(notificationId), notificationData);
    tx.set(
      auditRef,
      buildAuditEntry({
        actor,
        action: 'user.registered',
        entityType: 'user',
        entityId: uid,
        projectId: project.id,
        summary: `${fullName} registered as a customer (${project.name} · ${block.name} · Flat ${flatNumber})`,
        metadata: { email, customerCode, projectId: project.id, blockId: block.id, flatNumber },
        request: requestContext(request),
      }),
    );
  });

  return { message: 'Registration complete. Welcome to BMP!' };
});

// ── updateMyProfile ─────────────────────────────────────────────────────────

export const updateMyProfile = defineCallable<
  { fullName: string; mobile: string; flatNumber: string },
  { message: string }
>({ region: REGION }, async (request) => {
  const actor = await getActor(request);
  const payload = asRecord(request.data);
  const fullName = requireString(payload.fullName, 'Full name', { min: 2, max: 80 });
  const mobile = normalizeMobile(payload.mobile, 'Mobile number');
  const flatNumber = requireString(payload.flatNumber, 'Flat / unit number', { min: 1, max: 20 });
  const now = Timestamp.now();

  const auditRef = newAuditRef();
  await db.runTransaction(async (tx) => {
    const ref = db.collection('users').doc(actor.uid);
    const snap = await tx.get(ref);
    if (!snap.exists) throw notFound('Your profile could not be found.');
    const current = snap.data() as UserDoc;
    tx.set(
      ref,
      {
        fullName,
        mobile,
        flatNumber,
        updatedAt: now,
        updatedBy: actor.uid,
      },
      { merge: true },
    );
    tx.set(
      auditRef,
      buildAuditEntry({
        actor,
        action: 'user.profile_updated',
        entityType: 'user',
        entityId: actor.uid,
        projectId: current.projectId ?? undefined,
        summary: `${current.fullName} updated their profile`,
        metadata: {
          before: { fullName: current.fullName, mobile: current.mobile, flatNumber: current.flatNumber },
          after: { fullName, mobile, flatNumber },
        },
        request: requestContext(request),
      }),
    );
  });
  if (fullName !== actor.name) {
    await auth.updateUser(actor.uid, { displayName: fullName }).catch(() => undefined);
  }
  return { message: 'Profile updated successfully.' };
});

// ── createStaffUser (Admin → Editor; Developer → Editor/Admin/Developer) ────

export const createStaffUser = defineCallable<
  { fullName: string; email: string; mobile: string; role: Role; password: string },
  { uid: string; message: string }
>({ region: REGION }, async (request) => {
  const actor = await getActor(request);
  const payload = asRecord(request.data);
  const role = requireEnum(payload.role, 'Role', ROLES);
  const allowed: Role[] = assignableRoles(actor.role);
  if (!allowed.includes(role)) {
    throw permissionDenied(
      actor.role === 'admin'
        ? 'Admins can only create Editor accounts. Admin and Developer accounts must be created by a Developer.'
        : 'You do not have permission to create staff accounts.',
    );
  }
  const fullName = requireString(payload.fullName, 'Full name', { min: 2, max: 80 });
  const email = normalizeEmail(payload.email, 'Email address');
  const mobile = normalizeMobile(payload.mobile, 'Mobile number');
  const password = validatePassword(payload.password);
  await consumeRateLimit(actor.uid, 'createStaffUser', 30, 3600);

  let createdUid: string;
  try {
    const created = await auth.createUser({ email, password, displayName: fullName, emailVerified: false });
    createdUid = created.uid;
  } catch (error) {
    mapAuthError(error);
  }

  try {
    await auth.setCustomUserClaims(createdUid, claimsForUser({ role, status: 'active' }));
    const now = Timestamp.now();
    const notifySettings = await getNotificationSettings();
    const ref = db.collection('users').doc(createdUid);
    const profile: UserDoc = {
      uid: createdUid,
      email,
      fullName,
      mobile,
      customerCode: null,
      role,
      status: 'active',
      projectId: null,
      projectName: null,
      blockId: null,
      blockName: null,
      flatNumber: null,
      activeBookingCount: 0,
      lastLockSlotId: null,
      createdAt: now,
      updatedAt: now,
      createdBy: actor.uid,
      updatedBy: actor.uid,
    };
    const notification = buildNotification(
      {
        userId: createdUid,
        type: 'account_welcome',
        title: `Your BMP ${ROLE_LABELS[role]} account is ready`,
        message: `${actor.name} created your ${ROLE_LABELS[role]} account. Sign in with your email and the initial password shared with you, then review your profile.`,
        emailTo: notifySettings.notifyOnSubmit ? email : null,
        email: notifySettings.notifyOnSubmit
          ? {
              subject: `Your Ratna Corp. ${ROLE_LABELS[role]} account has been created`,
              heading: `Welcome to the BMP team, ${fullName}`,
              lines: [
                `${actor.name} has created your ${ROLE_LABELS[role]} account on BMP — Block My Parking.`,
                'Sign in using your email address and the initial password shared with you by your administrator. For security, change your password after your first sign-in.',
              ],
              ctaLabel: 'Sign in to BMP',
              ctaPath: '/login',
            }
          : null,
      },
      now,
    );
    const { id: notificationId, ...notificationData } = notification;
    const batch = db.batch();
    batch.set(ref, profile);
    batch.set(db.collection('notifications').doc(notificationId), notificationData);
    batch.set(
      newAuditRef(),
      buildAuditEntry({
        actor,
        action: 'user.created',
        entityType: 'user',
        entityId: createdUid,
        summary: `Created ${ROLE_LABELS[role]} account for ${fullName} (${email})`,
        metadata: { email, role, fullName },
        request: requestContext(request),
      }),
    );
    await batch.commit();
  } catch (error) {
    // Roll back the Auth account so a failed profile write doesn't leave a ghost login.
    await auth.deleteUser(createdUid).catch(() => undefined);
    throw error;
  }

  return { uid: createdUid, message: `${ROLE_LABELS[role]} account created for ${fullName}. Share the initial password securely.` };
});

// ── updateUser ──────────────────────────────────────────────────────────────

export const updateUser = defineCallable<Record<string, unknown>, { message: string }>(
  { region: REGION },
  async (request) => {
    const actor = await getActor(request);
    const payload = asRecord(request.data);
    const userId = requireId(payload.userId, 'User id');
    if (actor.role === 'viewer') throw permissionDenied();

    const targetRef = db.collection('users').doc(userId);
    const targetSnap = await targetRef.get();
    if (!targetSnap.exists) throw notFound('User not found.');
    const target = targetSnap.data() as UserDoc;
    if (!canManageUser(actor.role, target.role)) {
      throw permissionDenied(
        actor.role === 'admin'
          ? 'Admins cannot modify Admin or Developer accounts.'
          : 'You do not have permission to modify this account.',
      );
    }

    const updates: Record<string, unknown> = {};
    const changeSummary: string[] = [];

    if ('fullName' in payload) {
      const fullName = requireString(payload.fullName, 'Full name', { min: 2, max: 80 });
      if (fullName !== target.fullName) {
        updates.fullName = fullName;
        changeSummary.push('name');
      }
    }
    if ('mobile' in payload) {
      const mobile = normalizeMobile(payload.mobile, 'Mobile number');
      if (mobile !== target.mobile) {
        updates.mobile = mobile;
        changeSummary.push('mobile');
      }
    }
    if ('customerCode' in payload) {
      const raw = payload.customerCode;
      if (raw === null || raw === '') {
        if (target.customerCode !== null) {
          updates.customerCode = null;
          changeSummary.push('customer ID');
        }
      } else {
        const code = requireString(raw, 'Customer ID / CRM reference', {
          min: 2,
          max: 30,
          pattern: /^[A-Za-z0-9][A-Za-z0-9/-]{1,29}$/,
          patternMessage: 'Customer ID may contain letters, numbers, hyphens or slashes (2–30 characters).',
        }).toUpperCase();
        if (code !== target.customerCode) {
          updates.customerCode = code;
          changeSummary.push('customer ID');
        }
      }
    }
    if ('flatNumber' in payload) {
      const raw = payload.flatNumber;
      if (raw === null || raw === '') {
        if (target.flatNumber !== null) {
          updates.flatNumber = null;
          changeSummary.push('flat/unit');
        }
      } else {
        const flat = requireString(raw, 'Flat / unit number', { min: 1, max: 20 });
        if (flat !== target.flatNumber) {
          updates.flatNumber = flat;
          changeSummary.push('flat/unit');
        }
      }
    }

    if ('bhkType' in payload) {
      const raw = payload.bhkType;
      if (raw === null || raw === '') {
        if (target.bhkType) {
          updates.bhkType = null;
          changeSummary.push('BHK configuration');
        }
      } else {
        const bhk = normalizeBhk(raw);
        if (!bhk) throw badRequest('Apartment configuration must look like "3 BHK".');
        if (bhk !== target.bhkType) {
          updates.bhkType = bhk;
          changeSummary.push('BHK configuration');
        }
      }
    }

    // Project & block assignment (customer onboarding / correction)
    const wantsOrgChange =
      ('projectId' in payload && payload.projectId !== undefined) ||
      ('blockId' in payload && payload.blockId !== undefined);
    if (wantsOrgChange) {
      if (target.role !== 'viewer') {
        throw badRequest('Project and block can only be assigned to customer accounts.');
      }
      const projectId = requireId(payload.projectId, 'Project');
      const blockId = requireId(payload.blockId, 'Block');
      if (projectId !== target.projectId || blockId !== target.blockId) {
        const { project, block } = await loadActiveProjectAndBlock(projectId, blockId);
        updates.projectId = project.id;
        updates.projectName = project.name;
        updates.blockId = block.id;
        updates.blockName = block.name;
        changeSummary.push('project/block');
      }
    }

    // Role change (only roles lower than or permitted for the actor)
    let nextRole: Role = target.role;
    let roleChanged = false;
    if ('role' in payload && payload.role !== undefined && payload.role !== target.role) {
      nextRole = requireEnum(payload.role, 'Role', ROLES);
      if (!assignableRoles(actor.role).includes(nextRole)) {
        throw permissionDenied(
          actor.role === 'admin'
            ? 'Admins can only assign the Editor role. Only a Developer can assign Admin or Developer roles.'
            : 'You do not have permission to assign roles.',
        );
      }
      if (userId === actor.uid) throw failedPrecondition('You cannot change your own role.');
      roleChanged = true;
      changeSummary.push(`role → ${ROLE_LABELS[nextRole]}`);
    }

    // Status change
    let nextStatus: UserDoc['status'] = target.status;
    let statusChanged = false;
    if ('status' in payload && payload.status !== undefined && payload.status !== target.status) {
      nextStatus = requireEnum(payload.status, 'Status', ['active', 'disabled'] as const);
      if (actor.role === 'editor') throw permissionDenied('Editors cannot change account status.');
      if (userId === actor.uid) throw failedPrecondition('You cannot change the status of your own account.');
      statusChanged = true;
      changeSummary.push(nextStatus === 'disabled' ? 'account disabled' : 'account re-enabled');
    }

    if (Object.keys(updates).length === 0 && !roleChanged && !statusChanged) {
      return { message: 'No changes to save.' };
    }

    // Never allow the last active Developer to be demoted or disabled.
    if (
      target.role === 'developer' &&
      ((roleChanged && nextRole !== 'developer') || (statusChanged && nextStatus !== 'active'))
    ) {
      const devs = await db
        .collection('users')
        .where('role', '==', 'developer')
        .where('status', '==', 'active')
        .get();
      const otherActiveDevs = devs.docs.filter((d) => d.id !== userId).length;
      if (otherActiveDevs === 0) {
        throw failedPrecondition('At least one active Developer account must remain in the system.');
      }
    }

    // Sync Firebase Auth (claims + disabled flag) first so access is revoked promptly.
    const orgChanged = 'projectId' in updates || 'blockId' in updates;
    if (roleChanged || statusChanged || orgChanged) {
      if (statusChanged && nextStatus === 'active') {
        // Re-enable the Auth account before writing claims.
        await auth.updateUser(userId, { disabled: false }).catch((err) => {
          if ((err as { code?: string })?.code !== 'auth/user-not-found') throw err;
        });
      }
      await auth.setCustomUserClaims(
        userId,
        claimsForUser({
          role: nextRole,
          status: nextStatus,
          projectId: (updates.projectId as string | undefined) ?? target.projectId,
          blockId: (updates.blockId as string | undefined) ?? target.blockId,
        }),
      );
      if (statusChanged) {
        await auth.updateUser(userId, { disabled: nextStatus === 'disabled' }).catch((err) => {
          if ((err as { code?: string })?.code !== 'auth/user-not-found') throw err;
        });
        if (nextStatus === 'disabled') {
          await auth.revokeRefreshTokens(userId).catch(() => undefined);
        }
      }
    }
    if (typeof updates.fullName === 'string') {
      await auth.updateUser(userId, { displayName: updates.fullName }).catch(() => undefined);
    }

    const now = Timestamp.now();
    const auditRef = newAuditRef();
    const notificationData = roleChanged
      ? (() => {
          const built = buildNotification(
            {
              userId,
              type: 'account_updated',
              title: 'Your BMP role was updated',
              message: `Your account role has been changed to ${ROLE_LABELS[nextRole]} by ${actor.name}. Sign out and sign back in if your menus do not refresh automatically.`,
              emailTo: nextStatus === 'active' ? target.email : null,
              email:
                nextStatus === 'active'
                  ? {
                      subject: `Your Ratna Corp. role is now ${ROLE_LABELS[nextRole]}`,
                      heading: 'Your account role was updated',
                      lines: [
                        `Dear ${target.fullName},`,
                        `${actor.name} has changed your BMP account role to ${ROLE_LABELS[nextRole]}.`,
                        'Sign out and sign back in to refresh your access if your dashboard does not update automatically.',
                      ],
                      ctaLabel: 'Sign in to BMP',
                      ctaPath: '/login',
                    }
                  : null,
            },
            now,
          );
          const { id, ...rest } = built;
          return { id, data: rest };
        })()
      : null;

    await db.runTransaction(async (tx) => {
      const fresh = await tx.get(targetRef);
      if (!fresh.exists) throw notFound('User not found.');
      tx.set(
        targetRef,
        {
          ...updates,
          role: nextRole,
          status: nextStatus,
          ...(statusChanged && nextStatus === 'disabled'
            ? { disabledReason: optionalString(payload.reason, 'Reason', { max: 200 }) || null, lastLockSlotId: null }
            : {}),
          ...(statusChanged && nextStatus === 'active' ? { disabledReason: null } : {}),
          updatedAt: now,
          updatedBy: actor.uid,
        },
        { merge: true },
      );
      if (notificationData) {
        tx.set(db.collection('notifications').doc(notificationData.id), notificationData.data);
      }
      tx.set(
        auditRef,
        buildAuditEntry({
          actor,
          action: roleChanged ? 'user.role_changed' : statusChanged ? 'user.status_changed' : 'user.updated',
          entityType: 'user',
          entityId: userId,
          projectId: (updates.projectId as string | undefined) ?? target.projectId ?? undefined,
          summary: `Updated ${target.fullName} (${target.email}): ${changeSummary.join(', ')}`,
          metadata: {
            targetEmail: target.email,
            targetRoleBefore: target.role,
            targetRoleAfter: nextRole,
            statusBefore: target.status,
            statusAfter: nextStatus,
            changes: updates,
          },
          request: requestContext(request),
        }),
      );
    });

    return { message: `${target.fullName}'s account was updated.` };
  },
);

// ── deleteUser ──────────────────────────────────────────────────────────────

export const deleteUser = defineCallable<{ userId: string }, { message: string }>(
  { region: REGION },
  async (request) => {
    const actor = await getActor(request);
    const payload = asRecord(request.data);
    const userId = requireId(payload.userId, 'User id');
    if (actor.role === 'viewer' || actor.role === 'editor') {
      throw permissionDenied('Only Admins and Developers can delete accounts.');
    }
    if (userId === actor.uid) throw failedPrecondition('You cannot delete your own account.');
    const targetRef = db.collection('users').doc(userId);
    const targetSnap = await targetRef.get();
    if (!targetSnap.exists) throw notFound('User not found.');
    const target = targetSnap.data() as UserDoc;

    if (!canManageUser(actor.role, target.role)) {
      throw permissionDenied('Admins cannot delete Admin or Developer accounts.');
    }
    if (target.role === 'developer') {
      const devs = await db.collection('users').where('role', '==', 'developer').where('status', '==', 'active').get();
      const others = devs.docs.filter((d) => d.id !== userId).length;
      if (others === 0) throw failedPrecondition('At least one active Developer account must remain in the system.');
    }

    const activeBookings = await db
      .collection('bookings')
      .where('userId', '==', userId)
      .where('isActive', '==', true)
      .limit(1)
      .get();
    if (!activeBookings.empty) {
      throw failedPrecondition(
        'This user has active booking or allocation records. Cancel or revoke them before deleting the account.',
      );
    }

    try {
      await auth.deleteUser(userId);
    } catch (error) {
      const code = (error as { code?: string })?.code;
      if (code !== 'auth/user-not-found') throw error;
    }

    const batch = db.batch();
    batch.delete(targetRef);
    batch.set(
      newAuditRef(),
      buildAuditEntry({
        actor,
        action: 'user.deleted',
        entityType: 'user',
        entityId: userId,
        projectId: target.projectId ?? undefined,
        summary: `Deleted account for ${target.fullName} (${target.email}, ${ROLE_LABELS[target.role]})`,
        metadata: {
          email: target.email,
          fullName: target.fullName,
          role: target.role,
          customerCode: target.customerCode,
          flatNumber: target.flatNumber,
        },
        request: requestContext(request),
      }),
    );
    await batch.commit();

    return { message: `Account for ${target.fullName} was deleted.` };
  },
);
