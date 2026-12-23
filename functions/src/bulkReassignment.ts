import { REGION } from './config';
import { db, Timestamp } from './firebase';
import { defineCallable } from './https';
import { requestContext, requirePermission } from './guards';
import { buildAuditEntry, newAuditRef } from './audit';
import { asRecord, optionalString, requireId } from './validate';
import { badRequest, failedPrecondition, notFound } from './errors';
import { getNotificationSettings } from './settings';
import { buildNotification } from './notifications';
import { generateLetterForBooking } from './documents';
import { VERIFICATION_COLLECTION } from './documentVerification';
import { planReassignment, type PlanAllocation, type PlanSlot } from './reassignmentPlan';
import type { AllocationDoc, BasementDoc, BookingDoc, DocumentDoc, SlotDoc, TimelineEvent } from './types';

/**
 * Bulk reassignment & swap, applied atomically.
 *
 * The same pure planner used by the admin preview is re-run *inside* the
 * Firestore transaction against fresh documents, so a stale preview can never
 * write a conflicting plan. Every affected slot is written once (a swap is a
 * permutation: each source is also a target), documents and QR verification
 * records are superseded, residents are notified, and each move is audited.
 * Allotment letters are regenerated after the transaction commits - a PDF
 * failure never rolls back the parking change.
 */

export interface BulkReassignResult {
  batchId: string;
  moved: number;
  lettersRegenerated: number;
  warnings: { bookingId: string; message: string }[];
  moves: {
    bookingId: string;
    bookingRef: string;
    customerName: string;
    fromParkingNumber: string;
    toParkingNumber: string;
    letterPending: boolean;
  }[];
  message: string;
}

const MAX_MOVES = 30;
const PENDING_STATUSES = ['submitted', 'pending_review'];
const ALLOCATED_STATUSES = ['approved', 'allocated', 'occupied'];

function slotToPlanSlot(slot: SlotDoc): PlanSlot {
  return {
    id: slot.id,
    parkingNumber: slot.parkingNumber,
    projectId: slot.projectId,
    blockId: slot.blockId,
    basementId: slot.basementId,
    isActive: slot.isActive,
    status: slot.status,
    allocatedTo: slot.allocatedTo,
    activeBookingId: slot.activeBookingId,
    pendingUserId: slot.pendingUserId,
    lockedBy: slot.lockedBy,
  };
}

export const bulkReassignParking = defineCallable<
  { projectId: string; blockId?: string | null; moves: { bookingId: string; toSlotId: string }[]; note?: string },
  BulkReassignResult
>({ region: REGION, timeoutSeconds: 300, memory: '1GiB' }, async (request) => {
  const actor = await requirePermission(request, 'booking_requests.reassign');
  const payload = asRecord(request.data);
  const projectId = requireId(payload.projectId, 'Project id');
  const blockId = payload.blockId ? requireId(payload.blockId, 'Block id') : null;
  const note = optionalString(payload.note, 'Note', { max: 300 });
  if (!Array.isArray(payload.moves) || payload.moves.length === 0) throw badRequest('Choose at least one parking move.');
  if (payload.moves.length > MAX_MOVES) throw badRequest(`Move at most ${MAX_MOVES} allocations in one batch.`);
  const moves = payload.moves.map((entry, index) => {
    const record = asRecord(entry, `Move ${index + 1}`);
    return {
      bookingId: requireId(record.bookingId, 'Booking id'),
      toSlotId: requireId(record.toSlotId, 'Target bay id'),
    };
  });
  if (new Set(moves.map((move) => move.bookingId)).size !== moves.length) throw badRequest('Each booking may appear only once in a batch.');
  if (new Set(moves.map((move) => move.toSlotId)).size !== moves.length) throw badRequest('Two allocations cannot target the same bay.');

  const notifySettings = await getNotificationSettings();
  const batchId = db.collection('auditLogs').doc().id;

  const outcome = await db.runTransaction(async (tx) => {
    // ── reads (all reads happen before any write) ──
    const bookingRefs = moves.map((move) => db.collection('bookings').doc(move.bookingId));
    const bookingSnaps = await Promise.all(bookingRefs.map((ref) => tx.get(ref)));
    const bookingById = new Map<string, BookingDoc>();
    bookingSnaps.forEach((snap, index) => {
      if (!snap.exists) throw notFound(`Booking ${moves[index].bookingId} was not found.`);
      bookingById.set(moves[index].bookingId, { ...(snap.data() as BookingDoc), id: moves[index].bookingId });
    });
    const bookings = moves.map((move) => bookingById.get(move.bookingId)!);

    for (const booking of bookings) {
      if (booking.projectId !== projectId) throw failedPrecondition(`Booking ${booking.bookingRef} belongs to another project.`);
      if (blockId && booking.blockId !== blockId) throw failedPrecondition(`Booking ${booking.bookingRef} belongs to another block.`);
      if (![...PENDING_STATUSES, ...ALLOCATED_STATUSES].includes(booking.status)) {
        throw failedPrecondition(`Booking ${booking.bookingRef} is "${booking.status.replaceAll('_', ' ')}" and cannot be moved.`);
      }
    }

    const slotIds = [...new Set([...bookings.map((booking) => booking.slotId), ...moves.map((move) => move.toSlotId)])];
    const slotRefs = new Map(slotIds.map((id) => [id, db.collection('parkingSlots').doc(id)]));
    const slotSnaps = await Promise.all(slotIds.map((id) => tx.get(slotRefs.get(id)!)));
    const slotById = new Map<string, SlotDoc>();
    slotSnaps.forEach((snap, index) => {
      if (!snap.exists) throw failedPrecondition(`Parking record ${slotIds[index]} is missing.`);
      slotById.set(slotIds[index], { ...(snap.data() as SlotDoc), id: slotIds[index] });
    });

    // Each booking must still hold its current bay.
    for (const booking of bookings) {
      const slot = slotById.get(booking.slotId)!;
      if (PENDING_STATUSES.includes(booking.status)) {
        if (slot.status !== 'pending' || slot.activeBookingId !== booking.id) {
          throw failedPrecondition(`Parking ${slot.parkingNumber} is no longer held for ${booking.bookingRef}. Refresh and try again.`);
        }
      } else if (slot.allocatedTo !== booking.userId || slot.activeBookingId !== booking.id) {
        throw failedPrecondition(`Parking ${slot.parkingNumber} is no longer allotted to ${booking.customerName}. Refresh and try again.`);
      }
    }

    const allocationIds = [...new Set(bookings.map((booking) => booking.allocationId).filter((id): id is string => Boolean(id)))];
    const allocationRefs = new Map(allocationIds.map((id) => [id, db.collection('allocations').doc(id)]));
    const allocationSnaps = await Promise.all(allocationIds.map((id) => tx.get(allocationRefs.get(id)!)));
    const allocationById = new Map<string, AllocationDoc>();
    allocationSnaps.forEach((snap, index) => {
      if (!snap.exists) throw failedPrecondition('An allocation record is missing. Refresh and try again.');
      allocationById.set(allocationIds[index], snap.data() as AllocationDoc);
    });

    const targetSlots = [...new Set(moves.map((move) => move.toSlotId))].map((id) => slotById.get(id)!);
    const basementIds = [...new Set(targetSlots.map((slot) => slot.basementId))];
    const basementSnaps = await Promise.all(basementIds.map((id) => tx.get(db.collection('basements').doc(id))));
    const basementById = new Map<string, BasementDoc>();
    basementSnaps.forEach((snap) => {
      if (snap.exists) basementById.set(snap.id, snap.data() as BasementDoc);
    });
    for (const slot of targetSlots) {
      if (!basementById.has(slot.basementId)) throw failedPrecondition(`Basement record for parking ${slot.parkingNumber} is missing.`);
    }

    const documentIds = [...new Set(bookings.map((booking) => booking.documentId).filter((id): id is string => Boolean(id)))];
    const documentSnaps = await Promise.all(documentIds.map((id) => tx.get(db.collection('documents').doc(id))));

    // ── plan on fresh data ──
    const plan = planReassignment({
      allocations: bookings.map<PlanAllocation>((booking) => ({
        id: booking.id,
        bookingId: booking.id,
        userId: booking.userId,
        slotId: booking.slotId,
        parkingNumber: booking.parkingNumber,
        status: 'active',
      })),
      slots: [...slotById.values()].map(slotToPlanSlot),
      targets: Object.fromEntries(moves.map((move) => [move.bookingId, move.toSlotId])),
      projectId,
      blockId,
    });
    if (!plan.ok) {
      throw failedPrecondition(
        `This plan cannot be applied: ${plan.issues.map((issue) => issue.message).join(' ') || 'no valid moves were selected.'}`,
      );
    }

    // ── writes ──
    const now = Timestamp.now();
    const incoming = new Map<string, BookingDoc>();
    for (const move of moves) {
      const booking = bookingById.get(move.bookingId)!;
      incoming.set(move.toSlotId, booking);
    }

    // Every affected slot is written exactly once with its final occupant.
    for (const slotId of slotIds) {
      const slot = slotById.get(slotId)!;
      const next = incoming.get(slotId);
      if (!next) {
        tx.set(
          slotRefs.get(slotId)!,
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
        continue;
      }
      if (PENDING_STATUSES.includes(next.status)) {
        tx.set(
          slotRefs.get(slotId)!,
          {
            status: 'pending',
            activeBookingId: next.id,
            pendingUserId: next.userId,
            pendingExpiresAt: next.expiresAt,
            lockedBy: null,
            lockedAt: null,
            lockExpiresAt: null,
            updatedAt: now,
            updatedBy: actor.uid,
          },
          { merge: true },
        );
      } else {
        tx.set(
          slotRefs.get(slotId)!,
          {
            status: next.status === 'occupied' ? 'occupied' : 'allocated',
            allocatedTo: next.userId,
            allocatedCustomerName: next.customerName,
            allocatedAt: now,
            allocationId: next.allocationId,
            activeBookingId: next.id,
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
    }

    const letterTargets: string[] = [];
    const summary: BulkReassignResult['moves'] = [];
    for (const [index, move] of moves.entries()) {
      const booking = bookingById.get(move.bookingId)!;
      const fromSlot = slotById.get(booking.slotId)!;
      const toSlot = slotById.get(move.toSlotId)!;
      const toBasement = basementById.get(toSlot.basementId)!;
      const isPending = PENDING_STATUSES.includes(booking.status);
      const event: TimelineEvent = {
        type: 'reassigned',
        label: `Parking changed from ${fromSlot.parkingNumber} to ${toSlot.parkingNumber}`,
        note: note || null,
        at: now,
        byUid: actor.uid,
        byName: actor.name,
        byRole: actor.role,
      };

      const snapshot = {
        basementId: toSlot.basementId,
        basementName: toBasement.name,
        basementCode: toBasement.code,
        slotId: toSlot.id,
        parkingNumber: toSlot.parkingNumber,
        slotType: toSlot.slotType,
        floorOrZone: toSlot.floorOrZone || 'Zone A',
        dimensions: toSlot.dimensions || '',
      };
      tx.set(
        bookingRefs[index],
        {
          ...snapshot,
          updatedAt: now,
          timeline: [...booking.timeline, event],
          // The old letter described the old bay; it is superseded above, so
          // clear the pointer until the replacement is generated.
          ...(isPending ? {} : { documentId: null, documentRef: null }),
        },
        { merge: true },
      );

      if (!isPending) {
        letterTargets.push(booking.id);
        if (booking.allocationId) {
          tx.set(
            allocationRefs.get(booking.allocationId)!,
            {
              slotId: toSlot.id,
              parkingNumber: toSlot.parkingNumber,
              basementId: toSlot.basementId,
              basementName: toBasement.name,
              slotType: toSlot.slotType,
              updatedAt: now,
            },
            { merge: true },
          );
        }
        // The old letter no longer describes the allotted bay: supersede it
        // (and its QR verification) before the replacement is generated.
        if (booking.documentId) {
          const documentSnap = documentSnaps[documentIds.indexOf(booking.documentId)];
          tx.set(
            db.collection('documents').doc(booking.documentId),
            { status: 'superseded', supersededAt: now, supersededBy: `bulk:${batchId}` },
            { merge: true },
          );
          const verificationId = documentSnap?.exists ? (documentSnap.data() as DocumentDoc).verificationId : undefined;
          if (verificationId) {
            tx.set(
              db.collection(VERIFICATION_COLLECTION).doc(verificationId),
              { status: 'superseded', supersededAt: now, supersededByDocumentId: `bulk:${batchId}` },
              { merge: true },
            );
          }
        }
      }

      const notification = buildNotification(
        {
          userId: booking.userId,
          type: 'allocation_updated',
          title: isPending ? 'Requested parking space updated' : 'Parking reassigned — new letter pending',
          message: `Your request ${booking.bookingRef} is now for parking ${toSlot.parkingNumber} (${toBasement.name}) instead of ${fromSlot.parkingNumber}. A revised allotment letter is being generated.`,
          bookingId: booking.id,
          slotId: toSlot.id,
          parkingNumber: toSlot.parkingNumber,
          emailTo: notifySettings.notifyOnApprove ? booking.customerCommunicationEmail || booking.customerEmail : null,
          email: notifySettings.notifyOnApprove
            ? {
                subject: `Parking updated: ${fromSlot.parkingNumber} → ${toSlot.parkingNumber}`,
                heading: 'Your parking space was updated',
                lines: [
                  `Dear ${booking.customerName},`,
                  `The society office has changed your parking from ${fromSlot.parkingNumber} to ${toSlot.parkingNumber} (${toBasement.name}).`,
                  note ? `Note from the society office: ${note}` : 'No action is needed from you.',
                  isPending
                    ? 'Your request is still under review with the new bay.'
                    : 'A revised allotment letter is being generated and will replace your earlier letter in the document vault.',
                ],
                ctaLabel: 'View request',
                ctaPath: `/portal/bookings/${booking.id}`,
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
          action: isPending ? 'booking.reassigned' : 'allocation.reassigned',
          entityType: 'booking',
          entityId: booking.id,
          projectId: booking.projectId,
          summary: `Bulk move ${booking.bookingRef}: ${fromSlot.parkingNumber} → ${toSlot.parkingNumber} (batch ${batchId})`,
          metadata: { batchId, bookingRef: booking.bookingRef, fromSlot: fromSlot.parkingNumber, toSlot: toSlot.parkingNumber, note: note || null },
          request: requestContext(request),
        }),
      );

      summary.push({
        bookingId: booking.id,
        bookingRef: booking.bookingRef,
        customerName: booking.customerName,
        fromParkingNumber: fromSlot.parkingNumber,
        toParkingNumber: toSlot.parkingNumber,
        letterPending: !isPending,
      });
    }

    return { letterTargets, summary };
  });

  // ── letters after commit ──
  let lettersRegenerated = 0;
  const warnings: BulkReassignResult['warnings'] = [];
  for (const bookingId of outcome.letterTargets) {
    try {
      await generateLetterForBooking(bookingId, actor, {
        reissueNote: note
          ? `Parking reassigned by ${actor.name}: ${note}`
          : `Parking reassigned by ${actor.name}. This version supersedes all earlier letters.`,
      });
      lettersRegenerated += 1;
    } catch (error) {
      console.error('[bmp] letter generation after bulk reassignment failed', { bookingId, error });
      warnings.push({
        bookingId,
        message: 'The revised allotment letter could not be generated. Retry from the booking panel.',
      });
    }
  }

  const failedLetters = new Set(warnings.map((warning) => warning.bookingId));
  return {
    batchId,
    moved: moves.length,
    lettersRegenerated,
    warnings,
    moves: outcome.summary.map((move) => ({ ...move, letterPending: move.letterPending && failedLetters.has(move.bookingId) })),
    message:
      warnings.length === 0
        ? `${moves.length} parking allocation${moves.length === 1 ? '' : 's'} moved and all letters regenerated.`
        : `${moves.length} allocation${moves.length === 1 ? '' : 's'} moved; ${warnings.length} letter${warnings.length === 1 ? '' : 's'} need regeneration.`,
  };
});
