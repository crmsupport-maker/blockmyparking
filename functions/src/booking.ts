import {
  REGION,
  SLOT_TYPE_LABELS,
  currentYear,
  type SlotStatus,
  type SlotType,
} from './config';
import { db, Timestamp } from './firebase';
import { defineCallable } from './https';
import { getActor, requestContext, requirePermission, requireViewer, type Actor } from './guards';
import { buildAuditEntry, newAuditRef } from './audit';
import { getBookingSettings, getNotificationSettings, getPermissionSettings } from './settings';
import { hasEffectivePermission } from './effectivePermissions';
import { buildNotification } from './notifications';
import {
  asRecord,
  optionalString,
  requireBoolean,
  requireId,
  requireString,
} from './validate';
import {
  badRequest,
  failedPrecondition,
  notFound,
  permissionDenied,
} from './errors';
import { generateLetterForBooking } from './documents';
import { VERIFICATION_COLLECTION } from './documentVerification';
import { parkingApprovedEmail, parkingRejectedEmail } from './emailTemplates';
import { assertEntitlement, computeEntitlement, projectPolicyConfigOf } from './eligibility';
import { consumeRateLimit } from './rateLimit';
import type {
  AllocationDoc,
  BasementDoc,
  BlockDoc,
  BookingDoc,
  DocumentDoc,
  ProjectDoc,
  SlotDoc,
  TimelineEvent,
  UserDoc,
} from './types';

// ── Helpers ─────────────────────────────────────────────────────────────────

const pad = (n: number, len: number) => String(n).padStart(len, '0');

/** Latest verified communication email, falling back to the login email. */
function communicationEmail(booking: BookingDoc): string {
  return booking.customerCommunicationEmail || booking.customerEmail;
}

function unavailableMessage(status: SlotStatus, parkingNumber: string): string {
  switch (status) {
    case 'locked':
      return `Parking ${parkingNumber} is temporarily held by another customer. Please choose another slot.`;
    case 'pending':
      return `Parking ${parkingNumber} already has a booking request awaiting approval.`;
    case 'approved':
    case 'allocated':
    case 'occupied':
      return `Parking ${parkingNumber} is already allotted and cannot be requested.`;
    case 'reserved':
      return `Parking ${parkingNumber} is reserved by the society and cannot be requested.`;
    case 'unavailable':
      return `Parking ${parkingNumber} is currently unavailable.`;
    default:
      return `Parking ${parkingNumber} is not available.`;
  }
}

function event(
  type: string,
  label: string,
  actor: { uid: string; name: string; role: string } | 'system',
  at: Timestamp,
  note?: string | null,
): TimelineEvent {
  return {
    type,
    label,
    note: note || null,
    at,
    byUid: actor === 'system' ? 'system' : actor.uid,
    byName: actor === 'system' ? 'BMP Automation' : actor.name,
    byRole: actor === 'system' ? 'system' : actor.role,
  };
}

/** Staff who may review requests: editors (if permitted), admins & developers. */
async function requireReviewAccess(request: Parameters<typeof getActor>[0]): Promise<Actor> {
  const actor = await getActor(request);
  if (!(await hasEffectivePermission(actor.profile, 'booking_requests.review'))) {
    throw permissionDenied('You do not have permission to review booking requests.');
  }
  if (actor.role === 'editor') {
    const perms = await getPermissionSettings();
    if (!perms.editorCanReviewBookings) {
      throw permissionDenied('Booking reviews have been disabled for Editor accounts by the Developer.');
    }
  }
  return actor;
}

// ── lockSlot ────────────────────────────────────────────────────────────────

export const lockSlot = defineCallable<
  { slotId: string },
  { slotId: string; expiresAt: number; parkingNumber: string; message: string }
>({ region: REGION }, async (request) => {
  const actor = await requireViewer(request);
  const payload = asRecord(request.data);
  const slotId = requireId(payload.slotId, 'Slot id');
  await consumeRateLimit(actor.uid, 'lockSlot', 40, 600);
  const settings = await getBookingSettings();
  const nowMs = Date.now();

  const result = await db.runTransaction(async (tx) => {
    const userRef = db.collection('users').doc(actor.uid);
    const slotRef = db.collection('parkingSlots').doc(slotId);
    const [userSnap, slotSnap] = await Promise.all([tx.get(userRef), tx.get(slotRef)]);
    const user = userSnap.data() as UserDoc | undefined;
    const slot = slotSnap.data() as SlotDoc | undefined;

    if (!user || user.status !== 'active') throw permissionDenied('Your account is not active.');
    if (!user.projectId || !user.blockId || !user.flatNumber) {
      throw failedPrecondition('Add your project, block and flat/unit number to your profile before selecting a parking space.');
    }
    if (!slot || !slot.isActive) throw notFound('This parking slot is no longer available.');
    if (slot.projectId !== user.projectId || slot.blockId !== user.blockId) {
      throw permissionDenied('You can only select parking spaces within your registered project and block.');
    }

    const lockExpired =
      slot.status === 'locked' && (!slot.lockExpiresAt || slot.lockExpiresAt.toMillis() <= nowMs);

    if (slot.status !== 'available' && !lockExpired) {
      if (slot.status === 'locked' && slot.lockedBy === actor.uid) {
        return {
          alreadyMine: true,
          expiresAt: slot.lockExpiresAt?.toMillis() ?? nowMs,
          parkingNumber: slot.parkingNumber,
        };
      }
      throw failedPrecondition(unavailableMessage(slot.status, slot.parkingNumber));
    }

    const activeCount = user.activeBookingCount ?? 0;
    if (activeCount >= settings.maxActiveRequestsPerUser) {
      throw failedPrecondition(
        activeCount <= 1
          ? 'You already have an active parking request. You can hold one active request at a time — wait for it to be processed or cancel it before selecting another slot.'
          : `You already have ${activeCount} active parking requests, which is the maximum allowed.`,
      );
    }

    // If the customer holds a different slot, release it in the same transaction.
    const prevSlotId = user.lastLockSlotId && user.lastLockSlotId !== slotId ? user.lastLockSlotId : null;
    const prevSlotSnap = prevSlotId ? await tx.get(db.collection('parkingSlots').doc(prevSlotId)) : null;

    // ── All reads complete → writes ──
    const at = Timestamp.fromMillis(nowMs);
    const expiresAt = Timestamp.fromMillis(nowMs + settings.lockDurationMinutes * 60_000);

    if (prevSlotSnap?.exists) {
      const prev = prevSlotSnap.data() as SlotDoc;
      if (prev.status === 'locked' && prev.lockedBy === actor.uid) {
        tx.set(
          prevSlotSnap.ref,
          { status: 'available', lockedBy: null, lockedAt: null, lockExpiresAt: null, updatedAt: at },
          { merge: true },
        );
        tx.set(
          newAuditRef(),
          buildAuditEntry({
            actor,
            action: 'slot.lock_released',
            entityType: 'parkingSlot',
            entityId: prevSlotSnap.id,
            projectId: prev.projectId,
            summary: `Hold on parking ${prev.parkingNumber} released automatically when a new slot was selected`,
            metadata: { reason: 'superseded_by_new_lock', newSlotId: slotId },
            request: requestContext(request),
          }),
        );
      }
    }

    tx.set(
      slotRef,
      {
        status: 'locked',
        lockedBy: actor.uid,
        lockedAt: at,
        lockExpiresAt: expiresAt,
        pendingUserId: null,
        pendingExpiresAt: null,
        updatedAt: at,
      },
      { merge: true },
    );
    tx.set(userRef, { lastLockSlotId: slotId, updatedAt: at }, { merge: true });
    tx.set(
      newAuditRef(),
      buildAuditEntry({
        actor,
        action: 'slot.locked',
        entityType: 'parkingSlot',
        entityId: slotId,
        projectId: slot.projectId,
        summary: `Held parking ${slot.parkingNumber} for ${settings.lockDurationMinutes} minutes`,
        metadata: {
          parkingNumber: slot.parkingNumber,
          expiresAt: expiresAt.toMillis(),
          lockDurationMinutes: settings.lockDurationMinutes,
          tookOverExpiredLock: lockExpired && slot.lockedBy !== actor.uid,
        },
        request: requestContext(request),
      }),
    );

    return { alreadyMine: false, expiresAt: expiresAt.toMillis(), parkingNumber: slot.parkingNumber };
  });

  return {
    slotId,
    expiresAt: result.expiresAt,
    parkingNumber: result.parkingNumber,
    message: result.alreadyMine
      ? `You already hold parking ${result.parkingNumber}.`
      : `Parking ${result.parkingNumber} is now held for you. Complete your request before the hold expires.`,
  };
});

// ── releaseLock ─────────────────────────────────────────────────────────────

export const releaseLock = defineCallable<{ slotId: string }, { released: boolean; message: string }>(
  { region: REGION },
  async (request) => {
    const actor = await getActor(request);
    const payload = asRecord(request.data);
    const slotId = requireId(payload.slotId, 'Slot id');
    const isStaff = actor.role !== 'viewer';

    return db.runTransaction(async (tx) => {
      const slotRef = db.collection('parkingSlots').doc(slotId);
      const slotSnap = await tx.get(slotRef);
      if (!slotSnap.exists) return { released: false, message: 'This parking slot no longer exists.' };
      const slot = slotSnap.data() as SlotDoc;
      if (slot.status !== 'locked') {
        if (slot.lockedBy === actor.uid || isStaff) {
          return { released: false, message: 'This slot is no longer on hold.' };
        }
        throw permissionDenied('You can only release a hold that belongs to you.');
      }
      if (slot.lockedBy !== actor.uid && !isStaff) {
        throw permissionDenied('You can only release a hold that belongs to you.');
      }
      const holderRef = slot.lockedBy ? db.collection('users').doc(slot.lockedBy) : null;
      const holderSnap = holderRef ? await tx.get(holderRef) : null;
      const at = Timestamp.now();
      tx.set(
        slotRef,
        { status: 'available', lockedBy: null, lockedAt: null, lockExpiresAt: null, updatedAt: at },
        { merge: true },
      );
      if (holderRef && holderSnap?.exists && (holderSnap.data() as UserDoc).lastLockSlotId === slotId) {
        tx.set(holderRef, { lastLockSlotId: null, updatedAt: at }, { merge: true });
      }
      tx.set(
        newAuditRef(),
        buildAuditEntry({
          actor,
          action: 'slot.lock_released',
          entityType: 'parkingSlot',
          entityId: slotId,
          projectId: slot.projectId,
          summary: `Hold on parking ${slot.parkingNumber} released${isStaff && slot.lockedBy !== actor.uid ? ' by staff' : ''}`,
          metadata: { releasedForUser: slot.lockedBy, parkingNumber: slot.parkingNumber },
          request: requestContext(request),
        }),
      );
      return { released: true, message: `Hold on parking ${slot.parkingNumber} released.` };
    });
  },
);

// ── createBooking ───────────────────────────────────────────────────────────

export const createBooking = defineCallable<
  { slotId: string; termsAccepted: boolean; note?: string },
  { bookingId: string; bookingRef: string; message: string }
>({ region: REGION }, async (request) => {
  const actor = await requireViewer(request);
  const payload = asRecord(request.data);
  const slotId = requireId(payload.slotId, 'Slot id');
  const termsAccepted = requireBoolean(payload.termsAccepted, 'Terms acceptance');
  if (!termsAccepted) throw badRequest('Please accept the allotment terms and conditions to submit your request.');
  const note = optionalString(payload.note, 'Note', { max: 300 });
  await consumeRateLimit(actor.uid, 'createBooking', 20, 3600);

  const bookingSettings = await getBookingSettings();
  const notifySettings = await getNotificationSettings();
  const now = Timestamp.now();
  // Queries are not allowed inside a transaction; the household vehicle count
  // only raises the entitlement ceiling, so a stale read can never over-allocate
  // a bay (the bay itself is still locked transactionally).
  const vehiclesSnap = await db.collection('vehicles').where('userId', '==', actor.uid).get();
  const registeredVehicles = vehiclesSnap.size;

  return db.runTransaction(async (tx) => {
    const userRef = db.collection('users').doc(actor.uid);
    const slotRef = db.collection('parkingSlots').doc(slotId);
    const [userSnap, slotSnap] = await Promise.all([tx.get(userRef), tx.get(slotRef)]);
    const user = userSnap.data() as UserDoc | undefined;
    const slot = slotSnap.data() as SlotDoc | undefined;

    if (!user || user.status !== 'active') throw permissionDenied('Your account is not active.');
    if (!user.projectId || !user.blockId || !user.flatNumber) {
      throw failedPrecondition('Complete your profile (project, block and flat number) before submitting a booking request.');
    }
    if (!slot || !slot.isActive) throw notFound('This parking slot is no longer available.');
    if (slot.projectId !== user.projectId || slot.blockId !== user.blockId) {
      throw permissionDenied('You can only book parking spaces within your registered project and block.');
    }
    if (slot.status !== 'locked' || slot.lockedBy !== actor.uid || !slot.lockExpiresAt) {
      throw failedPrecondition(
        slot.status === 'locked' && slot.lockedBy === actor.uid
          ? 'Your hold on this slot is no longer valid. Please select the slot again.'
          : unavailableMessage(slot.status, slot.parkingNumber),
      );
    }
    if (slot.lockExpiresAt.toMillis() <= now.toMillis()) {
      throw failedPrecondition('Your hold on this slot has expired. Please select the slot again.');
    }
    if (slot.activeBookingId) {
      throw failedPrecondition('This parking slot already has a booking request in progress.');
    }
    const activeCount = user.activeBookingCount ?? 0;
    if (activeCount >= bookingSettings.maxActiveRequestsPerUser) {
      throw failedPrecondition(
        'You already have an active parking request. Wait for it to be processed or cancel it before submitting another.',
      );
    }

    const projectRef = db.collection('projects').doc(slot.projectId);
    const blockRef = db.collection('blocks').doc(slot.blockId);
    const basementRef = db.collection('basements').doc(slot.basementId);
    const counterRef = db.collection('counters').doc('bookingRef');
    const [projectSnap, blockSnap, basementSnap, counterSnap] = await Promise.all([
      tx.get(projectRef),
      tx.get(blockRef),
      tx.get(basementRef),
      tx.get(counterRef),
    ]);
    if (!projectSnap.exists || !blockSnap.exists || !basementSnap.exists) {
      throw failedPrecondition('The project configuration for this slot is incomplete. Please contact the administrator.');
    }
    const project = projectSnap.data() as ProjectDoc;
    const block = blockSnap.data() as BlockDoc;
    const basement = basementSnap.data() as BasementDoc;

    // Household entitlement ceiling (project BHK policy + multi-vehicle
    // extras, Admin-managed). Never trusts client-supplied BHK, vehicle or
    // entitlement values - they come from profile, project and vehicles.
    const entitlement = computeEntitlement(user, projectPolicyConfigOf(project), { registeredVehicles });
    assertEntitlement(entitlement, 1);

    // ── All reads complete → writes ──
    const bookingDocRef = db.collection('bookings').doc();
    const seq = ((counterSnap.exists ? (counterSnap.data()?.seq as number) : 0) || 0) + 1;
    const bookingRef = `BMP-${currentYear()}-${pad(seq, 6)}`;
    const expiresAt = Timestamp.fromMillis(now.toMillis() + bookingSettings.pendingExpiryHours * 3_600_000);
    const slotType = (slot.slotType || 'standard') as SlotType;

    const booking: BookingDoc = {
      id: bookingDocRef.id,
      bookingRef,
      userId: actor.uid,
      customerName: user.fullName,
      customerEmail: user.email,
      customerCommunicationEmail: user.preferredEmail || user.email,
      customerMobile: user.mobile,
      customerCode: user.customerCode ?? null,
      projectId: project.id,
      projectName: project.name,
      projectCode: project.code,
      blockId: block.id,
      blockName: block.name,
      blockCode: block.code,
      basementId: basement.id,
      basementName: basement.name,
      basementCode: basement.code,
      slotId,
      parkingNumber: slot.parkingNumber,
      slotType,
      floorOrZone: slot.floorOrZone || 'Zone A',
      dimensions: slot.dimensions || '',
      flatNumber: user.flatNumber,
      note: note || null,
      status: 'submitted',
      isActive: true,
      allocationId: null,
      allocationRef: null,
      documentId: null,
      documentRef: null,
      rejectionReason: null,
      cancellationReason: null,
      createdAt: now,
      updatedAt: now,
      submittedAt: now,
      expiresAt,
      reviewedAt: null,
      reviewedBy: null,
      reviewedByName: null,
      approvedAt: null,
      approvedBy: null,
      approvedByName: null,
      timeline: [event('submitted', 'Booking request submitted', actor, now)],
    };

    tx.set(bookingDocRef, booking);
    tx.set(counterRef, { seq, updatedAt: now }, { merge: true });
    tx.set(
      slotRef,
      {
        status: 'pending',
        lockedBy: null,
        lockedAt: null,
        lockExpiresAt: null,
        pendingUserId: actor.uid,
        pendingExpiresAt: expiresAt,
        activeBookingId: bookingDocRef.id,
        updatedAt: now,
      },
      { merge: true },
    );
    tx.set(userRef, { activeBookingCount: activeCount + 1, lastLockSlotId: null, updatedAt: now }, { merge: true });
    if (user.invitationId) {
      tx.set(
        db.collection('customerInvitations').doc(user.invitationId),
        { status: 'booking_submitted', bookingId: bookingDocRef.id, updatedAt: now },
        { merge: true },
      );
    }

    const place = `${project.name} · ${block.name} · ${basement.name}`;
    const communicationEmail = user.preferredEmail || user.email;
    const notification = buildNotification(
      {
        userId: actor.uid,
        type: 'booking_submitted',
        title: 'Booking request submitted',
        message: `Your request ${bookingRef} for parking ${slot.parkingNumber} (${place}) has been received and is pending review.`,
        bookingId: bookingDocRef.id,
        slotId,
        parkingNumber: slot.parkingNumber,
        emailTo: notifySettings.notifyOnSubmit ? communicationEmail : null,
        email: notifySettings.notifyOnSubmit
          ? {
              subject: `Booking request ${bookingRef} received — parking ${slot.parkingNumber}`,
              heading: 'We’ve received your parking request',
              lines: [
                `Dear ${user.fullName},`,
                `Your booking request ${bookingRef} for parking ${slot.parkingNumber} (${SLOT_TYPE_LABELS[slotType]}) at ${place} has been submitted successfully.`,
                `Customer ID: ${user.customerCode ?? '—'} · Block: ${block.name} · Flat: ${user.flatNumber} · Basement: ${basement.name}${user.bhkType ? ` · Apartment: ${user.bhkType}` : ''}.`,
                `Status: Selection received — pending CRM approval. Your parking is NOT finally allocated until the society office approves this request.`,
                `The slot is now held for review until ${expiresAt.toDate().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}. You will be notified as soon as a decision is made.`,
              ],
              ctaLabel: 'Track your request',
              ctaPath: `/portal/bookings/${bookingDocRef.id}`,
            }
          : null,
      },
      now,
    );
    const { id: notificationId, ...notificationData } = notification;
    tx.set(db.collection('notifications').doc(notificationId), notificationData);
    tx.set(
      newAuditRef(),
      buildAuditEntry({
        actor,
        action: 'booking.submitted',
        entityType: 'booking',
        entityId: bookingDocRef.id,
        projectId: project.id,
        summary: `${user.fullName} submitted booking ${bookingRef} for parking ${slot.parkingNumber} (${block.name} · ${basement.name})`,
        metadata: { bookingRef, parkingNumber: slot.parkingNumber, slotId, expiresAt: expiresAt.toMillis() },
        request: requestContext(request),
      }),
    );

    return {
      bookingId: bookingDocRef.id,
      bookingRef,
      message: `Booking request ${bookingRef} submitted successfully.`,
    };
  });
});

// ── startBookingReview ──────────────────────────────────────────────────────

export const startBookingReview = defineCallable<{ bookingId: string }, { status: string; message: string }>(
  { region: REGION },
  async (request) => {
    const actor = await requireReviewAccess(request);
    const payload = asRecord(request.data);
    const bookingId = requireId(payload.bookingId, 'Booking id');
    const notifySettings = await getNotificationSettings();

    return db.runTransaction(async (tx) => {
      const bookingRef = db.collection('bookings').doc(bookingId);
      const bSnap = await tx.get(bookingRef);
      if (!bSnap.exists) throw notFound('Booking request not found.');
      const booking = bSnap.data() as BookingDoc;
      if (booking.status === 'pending_review') {
        return { status: booking.status, message: 'This request is already marked as under review.' };
      }
      if (booking.status !== 'submitted') {
        throw failedPrecondition(
          `Only submitted requests can be moved to review (current status: ${booking.status.replace('_', ' ')}).`,
        );
      }
      const now = Timestamp.now();
      tx.set(
        bookingRef,
        {
          status: 'pending_review',
          reviewedAt: now,
          reviewedBy: actor.uid,
          reviewedByName: actor.name,
          updatedAt: now,
          timeline: [...booking.timeline, event('under_review', 'Request is under review', actor, now)],
        },
        { merge: true },
      );
      const notification = buildNotification(
        {
          userId: booking.userId,
          type: 'booking_under_review',
          title: 'Your booking request is under review',
          message: `Request ${booking.bookingRef} for parking ${booking.parkingNumber} is being reviewed by the society office.`,
          bookingId,
          slotId: booking.slotId,
          parkingNumber: booking.parkingNumber,
          emailTo: notifySettings.notifyOnSubmit ? communicationEmail(booking) : null,
          email: notifySettings.notifyOnSubmit
            ? {
                subject: `Booking ${booking.bookingRef} is under review`,
                heading: 'Your parking request is under review',
                lines: [
                  `Dear ${booking.customerName},`,
                  `Your request ${booking.bookingRef} for parking ${booking.parkingNumber} has been picked up by ${actor.name} for review.`,
                  'No action is needed from you. We will notify you as soon as a decision is made.',
                ],
                ctaLabel: 'View request status',
                ctaPath: `/portal/bookings/${bookingId}`,
              }
            : null,
        },
        now,
      );
      const { id: notificationId, ...notificationData } = notification;
      tx.set(db.collection('notifications').doc(notificationId), notificationData);
      tx.set(
        newAuditRef(),
        buildAuditEntry({
          actor,
          action: 'booking.review_started',
          entityType: 'booking',
          entityId: bookingId,
          projectId: booking.projectId,
          summary: `Started reviewing booking ${booking.bookingRef} (${booking.customerName})`,
          metadata: { bookingRef: booking.bookingRef, parkingNumber: booking.parkingNumber },
          request: requestContext(request),
        }),
      );
      return { status: 'pending_review', message: `Request ${booking.bookingRef} is now marked under review.` };
    });
  },
);

// ── addReviewNote ───────────────────────────────────────────────────────────

export const addReviewNote = defineCallable<{ bookingId: string; note: string }, { message: string }>(
  { region: REGION },
  async (request) => {
    const actor = await requireReviewAccess(request);
    const payload = asRecord(request.data);
    const bookingId = requireId(payload.bookingId, 'Booking id');
    const note = requireString(payload.note, 'Note', { min: 2, max: 400 });

    return db.runTransaction(async (tx) => {
      const bookingRef = db.collection('bookings').doc(bookingId);
      const bSnap = await tx.get(bookingRef);
      if (!bSnap.exists) throw notFound('Booking request not found.');
      const booking = bSnap.data() as BookingDoc;
      if (!['submitted', 'pending_review'].includes(booking.status)) {
        throw failedPrecondition('Notes can only be added while a request is awaiting a decision.');
      }
      const now = Timestamp.now();
      tx.set(
        bookingRef,
        {
          updatedAt: now,
          timeline: [...booking.timeline, event('note', 'Review note added', actor, now, note)],
        },
        { merge: true },
      );
      tx.set(
        newAuditRef(),
        buildAuditEntry({
          actor,
          action: 'booking.note_added',
          entityType: 'booking',
          entityId: bookingId,
          projectId: booking.projectId,
          summary: `Added a review note to booking ${booking.bookingRef}`,
          metadata: { bookingRef: booking.bookingRef, note },
          request: requestContext(request),
        }),
      );
      return { message: 'Review note added.' };
    });
  },
);

// ── approveBooking ──────────────────────────────────────────────────────────

export interface ApproveBookingResult {
  bookingId: string;
  allocationId: string;
  allocationRef: string;
  bookingRef: string;
  parkingNumber: string;
  status: 'approved' | 'allocated';
  letterGenerated: boolean;
  documentRef: string | null;
  warning: string | null;
  message: string;
}

export const approveBooking = defineCallable<{ bookingId: string; note?: string }, ApproveBookingResult>(
  { region: REGION, timeoutSeconds: 120, memory: '512MiB' },
  async (request) => {
    const actor = await requirePermission(request, 'booking_requests.approve');
    const payload = asRecord(request.data);
    const bookingId = requireId(payload.bookingId, 'Booking id');
    const note = optionalString(payload.note, 'Note', { max: 300 });
    const notifySettings = await getNotificationSettings();

    const approval = await db.runTransaction(async (tx) => {
      const bookingRef = db.collection('bookings').doc(bookingId);
      const bookingSnap = await tx.get(bookingRef);
      if (!bookingSnap.exists) throw notFound('Booking request not found.');
      const booking = bookingSnap.data() as BookingDoc;

      if (booking.status === 'approved' || booking.status === 'allocated') {
        throw failedPrecondition('This request has already been approved.');
      }
      if (!['submitted', 'pending_review'].includes(booking.status)) {
        throw failedPrecondition(
          `Only pending requests can be approved (current status: ${booking.status.replace('_', ' ')}).`,
        );
      }

      const slotRef = db.collection('parkingSlots').doc(booking.slotId);
      const userRef = db.collection('users').doc(booking.userId);
      const allocCounterRef = db.collection('counters').doc('allocationRef');
      const [slotSnap, userSnap, counterSnap] = await Promise.all([
        tx.get(slotRef),
        tx.get(userRef),
        tx.get(allocCounterRef),
      ]);
      const slot = slotSnap.data() as SlotDoc | undefined;
      const customer = userSnap.data() as UserDoc | undefined;
      if (!slot) throw failedPrecondition('The requested parking slot record no longer exists.');
      if (slot.status !== 'pending' || slot.activeBookingId !== bookingId) {
        throw failedPrecondition(
          `Parking ${slot.parkingNumber} is no longer held for this request (slot status: ${slot.status.replace('_', ' ')}). Refresh and review the request again.`,
        );
      }
      if (!customer) throw failedPrecondition('The customer profile for this request no longer exists.');


      // ── All reads complete → writes ──
      const now = Timestamp.now();
      const seq = ((counterSnap.exists ? (counterSnap.data()?.seq as number) : 0) || 0) + 1;
      const allocationRefStr = `ALC-${currentYear()}-${pad(seq, 6)}`;
      const allocationDocRef = db.collection('allocations').doc();
      const timeline: TimelineEvent[] = [...booking.timeline, event('approved', 'Booking approved — parking allotted', actor, now, note || null)];

      const allocation: AllocationDoc = {
        id: allocationDocRef.id,
        allocationRef: allocationRefStr,
        bookingId,
        bookingRef: booking.bookingRef,
        userId: booking.userId,
        customerName: booking.customerName,
        customerCode: booking.customerCode ?? null,
        projectId: booking.projectId,
        projectName: booking.projectName,
        blockId: booking.blockId,
        blockName: booking.blockName,
        basementId: booking.basementId,
        basementName: booking.basementName,
        slotId: booking.slotId,
        parkingNumber: booking.parkingNumber,
        slotType: booking.slotType,
        flatNumber: booking.flatNumber,
        status: 'active',
        allocatedAt: now,
        allocatedBy: actor.uid,
        allocatedByName: actor.name,
        releasedAt: null,
        releasedBy: null,
        releaseReason: null,
        replacedByAllocationId: null,
        supersedesAllocationId: null,
        documentId: null,
        createdAt: now,
        updatedAt: now,
      };

      tx.set(allocationDocRef, allocation);
      tx.set(allocCounterRef, { seq, updatedAt: now }, { merge: true });
      tx.set(
        bookingRef,
        {
          status: 'approved',
          allocationId: allocationDocRef.id,
          allocationRef: allocationRefStr,
          updatedAt: now,
          expiresAt: null,
          reviewedAt: booking.reviewedAt ?? now,
          reviewedBy: booking.reviewedBy ?? actor.uid,
          reviewedByName: booking.reviewedByName ?? actor.name,
          approvedAt: now,
          approvedBy: actor.uid,
          approvedByName: actor.name,
          timeline,
        },
        { merge: true },
      );
      tx.set(
        slotRef,
        {
          status: 'allocated',
          allocatedTo: booking.userId,
          allocatedCustomerName: booking.customerName,
          allocatedAt: now,
          allocationId: allocationDocRef.id,
          activeBookingId: bookingId,
          pendingUserId: null,
          pendingExpiresAt: null,
          lockedBy: null,
          lockedAt: null,
          lockExpiresAt: null,
          updatedAt: now,
          updatedBy: actor.uid,
        },
        { merge: true },
      );
      // The request is no longer pending: release the active-request count and
      // record the allotted bay against the customer's BHK entitlement.
      tx.set(
        userRef,
        {
          activeBookingCount: Math.max(0, (customer.activeBookingCount ?? 1) - 1),
          allocatedSlotCount: (customer.allocatedSlotCount ?? 0) + 1,
          updatedAt: now,
        },
        { merge: true },
      );

      const place = `${booking.projectName} · ${booking.blockName} · ${booking.basementName}`;
      const notification = buildNotification(
        {
          userId: booking.userId,
          type: 'booking_approved',
          title: 'Booking approved — parking allotted',
          message: `Your request ${booking.bookingRef} has been approved. Parking ${booking.parkingNumber} at ${place} is now allotted to you. Your allotment letter will be available shortly.`,
          bookingId,
          slotId: booking.slotId,
          parkingNumber: booking.parkingNumber,
          emailTo: notifySettings.notifyOnApprove ? communicationEmail(booking) : null,
          email: notifySettings.notifyOnApprove
            ? parkingApprovedEmail({
                customerName: booking.customerName,
                projectName: booking.projectName,
                blockName: booking.blockName,
                flatNumber: booking.flatNumber,
                parkingNumber: booking.parkingNumber,
                basementName: booking.basementName,
                bookingRef: booking.bookingRef,
                allocationRef: allocationRefStr,
                portalPath: `/portal/bookings/${bookingId}`,
              })
            : null,
        },
        now,
      );
      const { id: notificationId, ...notificationData } = notification;
      tx.set(db.collection('notifications').doc(notificationId), notificationData);
      tx.set(
        newAuditRef(),
        buildAuditEntry({
          actor,
          action: 'booking.approved',
          entityType: 'booking',
          entityId: bookingId,
          projectId: booking.projectId,
          summary: `Approved booking ${booking.bookingRef} — allotted parking ${booking.parkingNumber} to ${booking.customerName} (${allocationRefStr})`,
          metadata: {
            bookingRef: booking.bookingRef,
            allocationRef: allocationRefStr,
            parkingNumber: booking.parkingNumber,
            customerId: booking.userId,
            note: note || null,
          },
          request: requestContext(request),
        }),
      );

      return { allocationId: allocationDocRef.id, allocationRef: allocationRefStr, bookingRef: booking.bookingRef, parkingNumber: booking.parkingNumber };
    });

    // Step 2: generate the allotment letter outside the approval transaction so a
    // PDF/storage hiccup can never roll back a committed approval.
    let letterGenerated = false;
    let documentRef: string | null = null;
    let warning: string | null = null;
    try {
      const letter = await generateLetterForBooking(bookingId, actor);
      letterGenerated = true;
      documentRef = letter.docRef;
    } catch (error) {
      console.error('[bmp] automatic letter generation failed', { bookingId, error });
      warning = 'Booking approved, but the allotment letter could not be generated automatically. Use "Generate letter" in the booking panel to retry.';
      await newAuditRef()
        .set(
          buildAuditEntry({
            actor: { uid: 'system', name: 'BMP Automation', role: 'system' },
            action: 'document.generation_failed',
            entityType: 'booking',
            entityId: bookingId,
            summary: `Automatic allotment letter generation failed for booking ${bookingId}`,
            metadata: { error: error instanceof Error ? error.message : String(error) },
          }),
        )
        .catch(() => undefined);
    }

    return {
      bookingId,
      allocationId: approval.allocationId,
      allocationRef: approval.allocationRef,
      bookingRef: approval.bookingRef,
      parkingNumber: approval.parkingNumber,
      status: letterGenerated ? 'allocated' : 'approved',
      letterGenerated,
      documentRef,
      warning,
      message: letterGenerated
        ? 'Booking approved and allotment letter generated.'
        : 'Booking approved. The allotment letter will need to be generated manually.',
    };
  },
);

// ── rejectBooking ───────────────────────────────────────────────────────────

export const rejectBooking = defineCallable<
  { bookingId: string; reason: string },
  { status: string; message: string }
>({ region: REGION }, async (request) => {
  const actor = await requirePermission(request, 'booking_requests.reject');
  const payload = asRecord(request.data);
  const bookingId = requireId(payload.bookingId, 'Booking id');
  const reason = requireString(payload.reason, 'Rejection reason', { min: 3, max: 500 });
  const notifySettings = await getNotificationSettings();

  return db.runTransaction(async (tx) => {
    const bookingRef = db.collection('bookings').doc(bookingId);
    const bSnap = await tx.get(bookingRef);
    if (!bSnap.exists) throw notFound('Booking request not found.');
    const booking = bSnap.data() as BookingDoc;
    if (!['submitted', 'pending_review'].includes(booking.status)) {
      throw failedPrecondition(
        `Only pending requests can be rejected (current status: ${booking.status.replace('_', ' ')}).`,
      );
    }
    const slotRef = db.collection('parkingSlots').doc(booking.slotId);
    const userRef = db.collection('users').doc(booking.userId);
    const [slotSnap, userSnap] = await Promise.all([tx.get(slotRef), tx.get(userRef)]);
    const slot = slotSnap.data() as SlotDoc | undefined;
    const customer = userSnap.data() as UserDoc | undefined;

    // ── All reads complete → writes ──
    const now = Timestamp.now();
    const releaseSlot = slot && slot.status === 'pending' && slot.activeBookingId === bookingId;

    tx.set(
      bookingRef,
      {
        status: 'rejected',
        isActive: false,
        rejectionReason: reason,
        expiresAt: null,
        reviewedAt: booking.reviewedAt ?? now,
        reviewedBy: booking.reviewedBy ?? actor.uid,
        reviewedByName: booking.reviewedByName ?? actor.name,
        updatedAt: now,
        timeline: [...booking.timeline, event('rejected', 'Booking request rejected', actor, now, reason)],
      },
      { merge: true },
    );
    if (releaseSlot && slot) {
      tx.set(
        slotRef,
        {
          status: slot.isActive ? 'available' : 'unavailable',
          activeBookingId: null,
          pendingUserId: null,
          pendingExpiresAt: null,
          lockedBy: null,
          lockedAt: null,
          lockExpiresAt: null,
          updatedAt: now,
          updatedBy: actor.uid,
        },
        { merge: true },
      );
    }
    if (customer && booking.isActive) {
      tx.set(userRef, { activeBookingCount: Math.max(0, (customer.activeBookingCount ?? 1) - 1), updatedAt: now }, { merge: true });
    }

    const notification = buildNotification(
      {
        userId: booking.userId,
        type: 'booking_rejected',
        title: 'Booking request declined',
        message: `Your request ${booking.bookingRef} for parking ${booking.parkingNumber} was not approved. Reason: ${reason}. The slot has been released and you may request another available parking space.`,
        bookingId,
        slotId: booking.slotId,
        parkingNumber: booking.parkingNumber,
        emailTo: notifySettings.notifyOnReject ? communicationEmail(booking) : null,
        email: notifySettings.notifyOnReject
          ? parkingRejectedEmail({
              customerName: booking.customerName,
              projectName: booking.projectName,
              blockName: booking.blockName,
              flatNumber: booking.flatNumber,
              parkingNumber: booking.parkingNumber,
              bookingRef: booking.bookingRef,
              reason,
              portalPath: `/portal/bookings/${bookingId}`,
            })
          : null,
      },
      now,
    );
    const { id: notificationId, ...notificationData } = notification;
    tx.set(db.collection('notifications').doc(notificationId), notificationData);
    tx.set(
      newAuditRef(),
      buildAuditEntry({
        actor,
        action: 'booking.rejected',
        entityType: 'booking',
        entityId: bookingId,
        projectId: booking.projectId,
        summary: `Rejected booking ${booking.bookingRef} for ${booking.customerName} — ${reason}`,
        metadata: { bookingRef: booking.bookingRef, parkingNumber: booking.parkingNumber, reason, slotReleased: Boolean(releaseSlot) },
        request: requestContext(request),
      }),
    );

    return { status: 'rejected', message: `Request ${booking.bookingRef} rejected and the slot was released.` };
  });
});

// ── cancelBooking (customer cancels own pending request / admin cancels pending) ──

export const cancelBooking = defineCallable<{ bookingId: string; reason?: string }, { status: string; message: string }>(
  { region: REGION },
  async (request) => {
    const actor = await getActor(request);
    const payload = asRecord(request.data);
    const bookingId = requireId(payload.bookingId, 'Booking id');
    const reason = optionalString(payload.reason, 'Reason', { max: 300 });
    const bookingSettings = await getBookingSettings();
    const notifySettings = await getNotificationSettings();
    const isDecider = ['admin', 'developer'].includes(actor.role);

    return db.runTransaction(async (tx) => {
      const bookingRef = db.collection('bookings').doc(bookingId);
      const bSnap = await tx.get(bookingRef);
      if (!bSnap.exists) throw notFound('Booking request not found.');
      const booking = bSnap.data() as BookingDoc;
      const isOwner = actor.role === 'viewer' && booking.userId === actor.uid;
      if (!isOwner && !isDecider) {
        throw permissionDenied('You do not have permission to cancel this booking request.');
      }
      if (!['submitted', 'pending_review'].includes(booking.status)) {
        throw failedPrecondition(
          isOwner && ['approved', 'allocated', 'occupied'].includes(booking.status)
            ? 'This request has already been approved. Please contact the society office to cancel an approved allotment.'
            : `Only requests awaiting a decision can be cancelled here (current status: ${booking.status.replace('_', ' ')}).${isDecider ? ' Use "Revoke allocation" for approved allotments.' : ''}`,
        );
      }
      if (isOwner && !bookingSettings.allowCustomerCancelPending) {
        throw failedPrecondition(
          'Cancelling a submitted request online is currently disabled. Please contact the society office for assistance.',
        );
      }

      const slotRef = db.collection('parkingSlots').doc(booking.slotId);
      const userRef = db.collection('users').doc(booking.userId);
      const [slotSnap, userSnap] = await Promise.all([tx.get(slotRef), tx.get(userRef)]);
      const slot = slotSnap.data() as SlotDoc | undefined;
      const customer = userSnap.data() as UserDoc | undefined;

      // ── All reads complete → writes ──
      const now = Timestamp.now();
      const cancelReason = isOwner ? reason || 'Cancelled by customer' : reason || 'Cancelled by society office';
      const releaseSlot = slot && slot.status === 'pending' && slot.activeBookingId === bookingId;

      tx.set(
        bookingRef,
        {
          status: 'cancelled',
          isActive: false,
          cancellationReason: cancelReason,
          expiresAt: null,
          updatedAt: now,
          timeline: [
            ...booking.timeline,
            event('cancelled', isOwner ? 'Request cancelled by customer' : 'Request cancelled by society office', actor, now, reason || null),
          ],
        },
        { merge: true },
      );
      if (releaseSlot && slot) {
        tx.set(
          slotRef,
          {
            status: slot.isActive ? 'available' : 'unavailable',
            activeBookingId: null,
            pendingUserId: null,
            pendingExpiresAt: null,
            updatedAt: now,
            updatedBy: actor.uid,
          },
          { merge: true },
        );
      }
      if (customer && booking.isActive) {
        tx.set(userRef, { activeBookingCount: Math.max(0, (customer.activeBookingCount ?? 1) - 1), updatedAt: now }, { merge: true });
      }

      const notifyCustomer = !isOwner;
      const notification = buildNotification(
        {
          userId: booking.userId,
          type: 'booking_cancelled',
          title: isOwner ? 'Booking request cancelled' : 'Booking request cancelled by the society office',
          message: isOwner
            ? `Your request ${booking.bookingRef} for parking ${booking.parkingNumber} was cancelled and the slot has been released.`
            : `Your request ${booking.bookingRef} for parking ${booking.parkingNumber} was cancelled by the society office. Reason: ${cancelReason}. You may submit a new request for another available slot.`,
          bookingId,
          slotId: booking.slotId,
          parkingNumber: booking.parkingNumber,
          emailTo: notifyCustomer && notifySettings.notifyOnReject ? communicationEmail(booking) : null,
          email:
            notifyCustomer && notifySettings.notifyOnReject
              ? {
                  subject: `Booking ${booking.bookingRef} cancelled by the society office`,
                  heading: 'Your parking request was cancelled',
                  lines: [
                    `Dear ${booking.customerName},`,
                    `Your request ${booking.bookingRef} for parking ${booking.parkingNumber} has been cancelled by the society office.`,
                    `Reason: ${cancelReason}`,
                    'The slot has been released. You may submit a new request for another available parking space from your portal.',
                  ],
                  ctaLabel: 'Open portal',
                  ctaPath: '/portal/find',
                }
              : null,
        },
        now,
      );
      if (notifyCustomer) {
        const { id: notificationId, ...notificationData } = notification;
        tx.set(db.collection('notifications').doc(notificationId), notificationData);
      }
      tx.set(
        newAuditRef(),
        buildAuditEntry({
          actor,
          action: 'booking.cancelled',
          entityType: 'booking',
          entityId: bookingId,
          projectId: booking.projectId,
          summary: `${isOwner ? 'Customer' : 'Staff'} cancelled booking ${booking.bookingRef} for ${booking.customerName}${reason ? ` — ${reason}` : ''}`,
          metadata: { bookingRef: booking.bookingRef, parkingNumber: booking.parkingNumber, reason: cancelReason, slotReleased: Boolean(releaseSlot) },
          request: requestContext(request),
        }),
      );

      return {
        status: 'cancelled',
        message: isOwner ? `Request ${booking.bookingRef} cancelled and the slot was released.` : `Request ${booking.bookingRef} cancelled.`,
      };
    });
  },
);

// ── reassignBooking (pending request OR approved/allocated allotment) ─────────

export interface ReassignResult {
  bookingId: string;
  status: string;
  allocationRef: string | null;
  documentRef: string | null;
  letterGenerated: boolean;
  warning: string | null;
  message: string;
}

export const reassignBooking = defineCallable<
  { bookingId: string; newSlotId: string; note?: string },
  ReassignResult
>({ region: REGION, timeoutSeconds: 120, memory: '512MiB' }, async (request) => {
  const actor = await requirePermission(request, 'booking_requests.reassign');
  const payload = asRecord(request.data);
  const bookingId = requireId(payload.bookingId, 'Booking id');
  const newSlotId = requireId(payload.newSlotId, 'New slot id');
  const note = optionalString(payload.note, 'Note', { max: 300 });
  const notifySettings = await getNotificationSettings();

  const outcome = await db.runTransaction(async (tx) => {
    const bookingRef = db.collection('bookings').doc(bookingId);
    const bookingSnap = await tx.get(bookingRef);
    if (!bookingSnap.exists) throw notFound('Booking request not found.');
    const booking = bookingSnap.data() as BookingDoc;
    const isPending = ['submitted', 'pending_review'].includes(booking.status);
    const isAllocated = ['approved', 'allocated', 'occupied'].includes(booking.status);
    if (!isPending && !isAllocated) {
      throw failedPrecondition(`Bookings with status "${booking.status.replace('_', ' ')}" cannot be reassigned.`);
    }
    if (booking.slotId === newSlotId) throw badRequest('The new parking slot is the same as the current slot.');
    if (booking.status === 'occupied' && note.trim().length < 3) {
      throw badRequest('Please add a note explaining why an occupied parking space is being reassigned.');
    }

    const oldSlotRef = db.collection('parkingSlots').doc(booking.slotId);
    const newSlotRef = db.collection('parkingSlots').doc(newSlotId);
    const [oldSnap, newSnap] = await Promise.all([tx.get(oldSlotRef), tx.get(newSlotRef)]);
    if (!oldSnap.exists) throw failedPrecondition('The current parking slot record is missing.');
    if (!newSnap.exists) throw notFound('The selected replacement slot no longer exists.');
    const oldSlot = oldSnap.data() as SlotDoc;
    const newSlot = newSnap.data() as SlotDoc;
    const now = Timestamp.now();

    if (!newSlot.isActive) throw failedPrecondition(`Parking ${newSlot.parkingNumber} is deactivated and cannot be assigned.`);
    if (newSlot.projectId !== booking.projectId || newSlot.blockId !== booking.blockId) {
      throw failedPrecondition(
        `Parking ${newSlot.parkingNumber} belongs to a different block. A customer's parking can only be reassigned within their registered block (${booking.blockName}).`,
      );
    }
    const newLockExpired = newSlot.status === 'locked' && (!newSlot.lockExpiresAt || newSlot.lockExpiresAt.toMillis() <= now.toMillis());
    const newAvailable = newSlot.status === 'available' || newLockExpired;
    const newBasementSnap = await tx.get(db.collection('basements').doc(newSlot.basementId));
    if (!newBasementSnap.exists) throw failedPrecondition('The basement record for the replacement slot is missing.');
    const newBasement = newBasementSnap.data() as BasementDoc;

    const slotSnapshot = {
      basementId: newSlot.basementId,
      basementName: newBasement.name,
      basementCode: newBasement.code,
      slotId: newSlotId,
      parkingNumber: newSlot.parkingNumber,
      slotType: newSlot.slotType,
      floorOrZone: newSlot.floorOrZone || 'Zone A',
      dimensions: newSlot.dimensions || '',
    };

    if (isPending) {
      const heldByCustomer = newSlot.status === 'locked' && newSlot.lockedBy === booking.userId;
      if (!newAvailable && !heldByCustomer) {
        throw failedPrecondition(
          `${unavailableMessage(newSlot.status, newSlot.parkingNumber)}${newSlot.status === 'locked' ? ' The slot must be available or temporarily held by this customer.' : ''}`,
        );
      }
      if (oldSlot.status !== 'pending' || oldSlot.activeBookingId !== bookingId) {
        throw failedPrecondition('The current parking slot is no longer held for this request. Refresh and try again.');
      }

      // ── writes (pending branch) ──
      tx.set(
        oldSlotRef,
        {
          status: oldSlot.isActive ? 'available' : 'unavailable',
          activeBookingId: null,
          pendingUserId: null,
          pendingExpiresAt: null,
          lockedBy: null,
          lockedAt: null,
          lockExpiresAt: null,
          updatedAt: now,
          updatedBy: actor.uid,
        },
        { merge: true },
      );
      tx.set(
        newSlotRef,
        {
          status: 'pending',
          activeBookingId: bookingId,
          pendingUserId: booking.userId,
          pendingExpiresAt: booking.expiresAt,
          lockedBy: null,
          lockedAt: null,
          lockExpiresAt: null,
          updatedAt: now,
          updatedBy: actor.uid,
        },
        { merge: true },
      );
      tx.set(
        bookingRef,
        {
          ...slotSnapshot,
          updatedAt: now,
          timeline: [
            ...booking.timeline,
            event('reassigned', `Parking changed from ${oldSlot.parkingNumber} to ${newSlot.parkingNumber}`, actor, now, note || null),
          ],
        },
        { merge: true },
      );
      const notification = buildNotification(
        {
          userId: booking.userId,
          type: 'allocation_updated',
          title: 'Requested parking space updated',
          message: `Your request ${booking.bookingRef} is now for parking ${newSlot.parkingNumber} (${newBasement.name}) instead of ${oldSlot.parkingNumber}.`,
          bookingId,
          slotId: newSlotId,
          parkingNumber: newSlot.parkingNumber,
          emailTo: notifySettings.notifyOnApprove ? communicationEmail(booking) : null,
          email: notifySettings.notifyOnApprove
            ? {
                subject: `Parking updated for request ${booking.bookingRef}`,
                heading: 'Your requested parking space was updated',
                lines: [
                  `Dear ${booking.customerName},`,
                  `The society office has changed the parking space on your request ${booking.bookingRef} from ${oldSlot.parkingNumber} to ${newSlot.parkingNumber} (${newBasement.name}).`,
                  note ? `Note from the society office: ${note}` : 'No action is needed from you. Your request is still under review.',
                ],
                ctaLabel: 'View request',
                ctaPath: `/portal/bookings/${bookingId}`,
              }
            : null,
        },
        now,
      );
      const { id: notificationId, ...notificationData } = notification;
      tx.set(db.collection('notifications').doc(notificationId), notificationData);
      tx.set(
        newAuditRef(),
        buildAuditEntry({
          actor,
          action: 'booking.reassigned',
          entityType: 'booking',
          entityId: bookingId,
          projectId: booking.projectId,
          summary: `Reassigned pending request ${booking.bookingRef} from parking ${oldSlot.parkingNumber} to ${newSlot.parkingNumber}`,
          metadata: { bookingRef: booking.bookingRef, fromSlot: oldSlot.parkingNumber, toSlot: newSlot.parkingNumber, note: note || null },
          request: requestContext(request),
        }),
      );
      return { kind: 'pending' as const, allocationRef: null as string | null };
    }

    // ── allocated branch ──
    if (!newAvailable) throw failedPrecondition(unavailableMessage(newSlot.status, newSlot.parkingNumber));
    if (oldSlot.allocatedTo !== booking.userId || oldSlot.activeBookingId !== bookingId) {
      throw failedPrecondition('The current parking slot is no longer allocated to this customer. Refresh and try again.');
    }

    const oldAllocationRef = booking.allocationId ? db.collection('allocations').doc(booking.allocationId) : null;
    const prevDocRef = booking.documentId ? db.collection('documents').doc(booking.documentId) : null;
    const allocCounterRef = db.collection('counters').doc('allocationRef');
    const [oldAllocSnap, prevDocSnap, counterSnap] = await Promise.all([
      oldAllocationRef ? tx.get(oldAllocationRef) : Promise.resolve(null),
      prevDocRef ? tx.get(prevDocRef) : Promise.resolve(null),
      tx.get(allocCounterRef),
    ]);

    const seq = ((counterSnap.exists ? (counterSnap.data()?.seq as number) : 0) || 0) + 1;
    const newAllocationRefStr = `ALC-${currentYear()}-${pad(seq, 6)}`;
    const newAllocationDocRef = db.collection('allocations').doc();
    const reasonText = note || 'Reassigned to another parking space';

    if (oldAllocationRef && oldAllocSnap?.exists) {
      tx.set(
        oldAllocationRef,
        {
          status: 'transferred',
          releasedAt: now,
          releasedBy: actor.uid,
          releaseReason: reasonText,
          replacedByAllocationId: newAllocationDocRef.id,
          updatedAt: now,
        },
        { merge: true },
      );
    }
    if (prevDocRef && prevDocSnap?.exists) {
      tx.set(prevDocRef, { status: 'superseded', supersededAt: now, supersededBy: `reassign:${newAllocationDocRef.id}` }, { merge: true });
      const prevVerificationId = (prevDocSnap.data() as DocumentDoc).verificationId;
      if (prevVerificationId) {
        tx.set(
          db.collection(VERIFICATION_COLLECTION).doc(prevVerificationId),
          { status: 'superseded', supersededAt: now, supersededByDocumentId: `reassign:${newAllocationDocRef.id}` },
          { merge: true },
        );
      }
    }

    const newAllocation: AllocationDoc = {
      id: newAllocationDocRef.id,
      allocationRef: newAllocationRefStr,
      bookingId,
      bookingRef: booking.bookingRef,
      userId: booking.userId,
      customerName: booking.customerName,
      customerCode: booking.customerCode ?? null,
      projectId: booking.projectId,
      projectName: booking.projectName,
      blockId: booking.blockId,
      blockName: booking.blockName,
      basementId: newSlot.basementId,
      basementName: newBasement.name,
      slotId: newSlotId,
      parkingNumber: newSlot.parkingNumber,
      slotType: newSlot.slotType,
      flatNumber: booking.flatNumber,
      status: 'active',
      allocatedAt: now,
      allocatedBy: actor.uid,
      allocatedByName: actor.name,
      releasedAt: null,
      releasedBy: null,
      releaseReason: null,
      replacedByAllocationId: null,
      supersedesAllocationId: booking.allocationId ?? null,
      documentId: null,
      createdAt: now,
      updatedAt: now,
    };

    tx.set(newAllocationDocRef, newAllocation);
    tx.set(allocCounterRef, { seq, updatedAt: now }, { merge: true });
    tx.set(
      oldSlotRef,
      {
        status: oldSlot.isActive ? 'available' : 'unavailable',
        allocatedTo: null,
        allocatedCustomerName: null,
        allocatedAt: null,
        allocationId: null,
        activeBookingId: null,
        pendingUserId: null,
        pendingExpiresAt: null,
        lockedBy: null,
        lockedAt: null,
        lockExpiresAt: null,
        updatedAt: now,
        updatedBy: actor.uid,
      },
      { merge: true },
    );
    tx.set(
      newSlotRef,
      {
        status: 'allocated',
        isActive: true,
        allocatedTo: booking.userId,
        allocatedCustomerName: booking.customerName,
        allocatedAt: now,
        allocationId: newAllocationDocRef.id,
        activeBookingId: bookingId,
        pendingUserId: null,
        pendingExpiresAt: null,
        lockedBy: null,
        lockedAt: null,
        lockExpiresAt: null,
        statusNote: null,
        updatedAt: now,
        updatedBy: actor.uid,
      },
      { merge: true },
    );
    tx.set(
      bookingRef,
      {
        ...slotSnapshot,
        allocationId: newAllocationDocRef.id,
        allocationRef: newAllocationRefStr,
        documentId: null,
        documentRef: null,
        status: 'approved',
        updatedAt: now,
        timeline: [
          ...booking.timeline,
          event(
            'reassigned',
            `Parking reassigned from ${oldSlot.parkingNumber} to ${newSlot.parkingNumber}`,
            actor,
            now,
            note || null,
          ),
        ],
      },
      { merge: true },
    );

    const notification = buildNotification(
      {
        userId: booking.userId,
        type: 'allocation_updated',
        title: 'Parking reassigned — new allotment letter pending',
        message: `Your parking has been changed from ${oldSlot.parkingNumber} to ${newSlot.parkingNumber} (${newBasement.name}). New allocation reference: ${newAllocationRefStr}. A revised allotment letter is being generated.`,
        bookingId,
        slotId: newSlotId,
        parkingNumber: newSlot.parkingNumber,
        emailTo: notifySettings.notifyOnApprove ? communicationEmail(booking) : null,
        email: notifySettings.notifyOnApprove
          ? {
              subject: `Parking reassigned: ${oldSlot.parkingNumber} → ${newSlot.parkingNumber}`,
              heading: 'Your parking space has been reassigned',
              lines: [
                `Dear ${booking.customerName},`,
                `The society office has reassigned your parking from ${oldSlot.parkingNumber} to ${newSlot.parkingNumber} (${newBasement.name} · ${booking.blockName}).`,
                `Reason: ${reasonText}`,
                `New allocation reference: ${newAllocationRefStr}. A revised allotment letter is being generated and will replace your earlier letter in the document vault.`,
              ],
              ctaLabel: 'View your allotment',
              ctaPath: `/portal/bookings/${bookingId}`,
            }
          : null,
      },
      now,
    );
    const { id: notificationId, ...notificationData } = notification;
    tx.set(db.collection('notifications').doc(notificationId), notificationData);
    tx.set(
      newAuditRef(),
      buildAuditEntry({
        actor,
        action: 'allocation.reassigned',
        entityType: 'booking',
        entityId: bookingId,
        projectId: booking.projectId,
        summary: `Reassigned parking for ${booking.customerName} (${booking.bookingRef}) from ${oldSlot.parkingNumber} to ${newSlot.parkingNumber} (${newAllocationRefStr})`,
        metadata: {
          bookingRef: booking.bookingRef,
          fromSlot: oldSlot.parkingNumber,
          toSlot: newSlot.parkingNumber,
          fromAllocationId: booking.allocationId,
          toAllocationId: newAllocationDocRef.id,
          newAllocationRef: newAllocationRefStr,
          reason: reasonText,
        },
        request: requestContext(request),
      }),
    );

    return { kind: 'allocated' as const, allocationRef: newAllocationRefStr };
  });

  if (outcome.kind === 'pending') {
    return {
      bookingId,
      status: 'pending',
      allocationRef: null,
      documentRef: null,
      letterGenerated: false,
      warning: null,
      message: 'Parking updated for the pending request. The customer has been notified.',
    };
  }

  // Generate the revised allotment letter (new version) outside the transaction.
  let letterGenerated = false;
  let documentRef: string | null = null;
  let warning: string | null = null;
  try {
    const letter = await generateLetterForBooking(bookingId, actor, {
      reissueNote: note
        ? `Parking reassigned by ${actor.name}: ${note}`
        : `Parking reassigned by ${actor.name}. This version supersedes all earlier letters.`,
    });
    letterGenerated = true;
    documentRef = letter.docRef;
  } catch (error) {
    console.error('[bmp] letter generation after reassignment failed', { bookingId, error });
    warning = 'Parking reassigned, but the revised allotment letter could not be generated automatically. Use "Generate letter" to retry.';
    await newAuditRef()
      .set(
        buildAuditEntry({
          actor: { uid: 'system', name: 'BMP Automation', role: 'system' },
          action: 'document.generation_failed',
          entityType: 'booking',
          entityId: bookingId,
          summary: `Revised allotment letter generation failed after reassignment (${bookingId})`,
          metadata: { error: error instanceof Error ? error.message : String(error) },
        }),
      )
      .catch(() => undefined);
  }

  return {
    bookingId,
    status: letterGenerated ? 'allocated' : 'approved',
    allocationRef: outcome.allocationRef,
    documentRef,
    letterGenerated,
    warning,
    message: letterGenerated
      ? 'Parking reassigned and a revised allotment letter was generated.'
      : 'Parking reassigned. The revised allotment letter will need to be generated manually.',
  };
});

// ── revokeAllocation ────────────────────────────────────────────────────────

export const revokeAllocation = defineCallable<
  { bookingId: string; reason: string },
  { status: string; message: string }
>({ region: REGION }, async (request) => {
  const actor = await requirePermission(request, 'allocations.revoke');
  const payload = asRecord(request.data);
  const bookingId = requireId(payload.bookingId, 'Booking id');
  const reason = requireString(payload.reason, 'Revocation reason', { min: 3, max: 500 });
  const notifySettings = await getNotificationSettings();

  return db.runTransaction(async (tx) => {
    const bookingRef = db.collection('bookings').doc(bookingId);
    const bSnap = await tx.get(bookingRef);
    if (!bSnap.exists) throw notFound('Booking not found.');
    const booking = bSnap.data() as BookingDoc;
    if (!['approved', 'allocated', 'occupied'].includes(booking.status)) {
      throw failedPrecondition(
        `Only approved, allocated or occupied bookings can be revoked (current status: ${booking.status.replace('_', ' ')}). Pending requests should be rejected or cancelled instead.`,
      );
    }
    if (!booking.isActive || !booking.allocationId) {
      throw failedPrecondition('This booking has no active allocation to revoke.');
    }

    const slotRef = db.collection('parkingSlots').doc(booking.slotId);
    const userRef = db.collection('users').doc(booking.userId);
    const allocationRef = db.collection('allocations').doc(booking.allocationId);
    const docRef = booking.documentId ? db.collection('documents').doc(booking.documentId) : null;
    const [slotSnap, userSnap, allocSnap, docSnap] = await Promise.all([
      tx.get(slotRef),
      tx.get(userRef),
      tx.get(allocationRef),
      docRef ? tx.get(docRef) : Promise.resolve(null),
    ]);
    const slot = slotSnap.data() as SlotDoc | undefined;
    const customer = userSnap.data() as UserDoc | undefined;
    if (!slot) throw failedPrecondition('The allotted parking slot record is missing.');

    // ── All reads complete → writes ──
    const now = Timestamp.now();

    tx.set(
      bookingRef,
      {
        status: 'cancelled',
        isActive: false,
        cancellationReason: `Allocation revoked: ${reason}`,
        updatedAt: now,
        timeline: [...booking.timeline, event('revoked', 'Parking allocation revoked', actor, now, reason)],
      },
      { merge: true },
    );
    if (allocSnap.exists) {
      tx.set(
        allocationRef,
        {
          status: 'revoked',
          releasedAt: now,
          releasedBy: actor.uid,
          releaseReason: reason,
          updatedAt: now,
        },
        { merge: true },
      );
    }
    if (slot.activeBookingId === bookingId || slot.allocatedTo === booking.userId) {
      tx.set(
        slotRef,
        {
          status: slot.isActive ? 'available' : 'unavailable',
          allocatedTo: null,
          allocatedCustomerName: null,
          allocatedAt: null,
          allocationId: null,
          activeBookingId: null,
          pendingUserId: null,
          pendingExpiresAt: null,
          lockedBy: null,
          lockedAt: null,
          lockExpiresAt: null,
          updatedAt: now,
          updatedBy: actor.uid,
        },
        { merge: true },
      );
    }
    if (customer) {
      tx.set(
        userRef,
        {
          activeBookingCount: Math.max(0, (customer.activeBookingCount ?? 1) - 1),
          allocatedSlotCount: Math.max(0, (customer.allocatedSlotCount ?? 1) - 1),
          updatedAt: now,
        },
        { merge: true },
      );
    }
    if (docRef && docSnap?.exists && (docSnap.data() as DocumentDoc).status === 'active') {
      tx.set(docRef, { status: 'revoked', revokedAt: now, revokedReason: reason }, { merge: true });
      // The public QR verification for this letter must stop reporting valid.
      const revokedVerificationId = (docSnap.data() as DocumentDoc).verificationId;
      if (revokedVerificationId) {
        tx.set(
          db.collection(VERIFICATION_COLLECTION).doc(revokedVerificationId),
          { status: 'revoked', revokedAt: now, revokedReason: reason },
          { merge: true },
        );
      }
    }

    const notification = buildNotification(
      {
        userId: booking.userId,
        type: 'allocation_revoked',
        title: 'Parking allocation revoked',
        message: `Your parking allocation ${booking.allocationRef ?? ''} for parking ${booking.parkingNumber} has been revoked by the society office. Reason: ${reason}. The parking space has been released and your allotment letter is no longer valid.`,
        bookingId,
        slotId: booking.slotId,
        parkingNumber: booking.parkingNumber,
        emailTo: notifySettings.notifyOnReject ? communicationEmail(booking) : null,
        email: notifySettings.notifyOnReject
          ? {
              subject: `Parking allocation revoked — ${booking.parkingNumber} (${booking.bookingRef})`,
              heading: 'Your parking allocation has been revoked',
              lines: [
                `Dear ${booking.customerName},`,
                `Your parking allocation for parking ${booking.parkingNumber} (${booking.projectName} · ${booking.blockName} · ${booking.basementName}) has been revoked by the society office.`,
                `Reason: ${reason}`,
                'The allotment letter issued earlier is no longer valid. Please contact the society office for further assistance.',
              ],
              ctaLabel: 'Open portal',
              ctaPath: '/portal/bookings',
            }
          : null,
      },
      now,
    );
    const { id: notificationId, ...notificationData } = notification;
    tx.set(db.collection('notifications').doc(notificationId), notificationData);
    tx.set(
      newAuditRef(),
      buildAuditEntry({
        actor,
        action: 'allocation.revoked',
        entityType: 'booking',
        entityId: bookingId,
        projectId: booking.projectId,
        summary: `Revoked parking allocation for ${booking.customerName} (parking ${booking.parkingNumber}, booking ${booking.bookingRef}) — ${reason}`,
        metadata: {
          bookingRef: booking.bookingRef,
          allocationRef: booking.allocationRef,
          parkingNumber: booking.parkingNumber,
          reason,
          slotReleased: true,
          documentRevoked: Boolean(docRef && docSnap?.exists),
        },
        request: requestContext(request),
      }),
    );

    return {
      status: 'cancelled',
      message: `Allocation for parking ${booking.parkingNumber} revoked. The slot is now available and the allotment letter is no longer accessible to the customer.`,
    };
  });
});
