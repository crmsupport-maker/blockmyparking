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
import type { BasementDoc, BookingDoc, SlotDoc, TimelineEvent } from './types';

/**
 * Swap centre backend: exchanges the parking bays of two active allotments in
 * one Firestore transaction, then regenerates both allotment letters.
 *
 * Both residents keep their existing allocation documents (the allocation is
 * theirs, not the bay's) - only the bay reference on the allocation, booking
 * and slot records moves. Letters are superseded by the regeneration that
 * follows; a failed regeneration never rolls back the committed swap.
 */

export interface SwapResult {
  bookingAId: string;
  bookingBId: string;
  parkingANumber: string;
  parkingBNumber: string;
  lettersRegenerated: number;
  warnings: string[];
  message: string;
}

const SWAPPABLE_STATUSES = ['approved', 'allocated', 'occupied'];

function slotStatusFor(booking: BookingDoc): 'allocated' | 'occupied' {
  return booking.status === 'occupied' ? 'occupied' : 'allocated';
}

function snapshotFor(slot: SlotDoc, basement: BasementDoc | undefined) {
  return {
    basementId: slot.basementId,
    basementName: basement?.name ?? 'Basement',
    basementCode: basement?.code ?? '',
    slotId: slot.id,
    parkingNumber: slot.parkingNumber,
    slotType: slot.slotType,
    floorOrZone: slot.floorOrZone || 'Zone A',
    dimensions: slot.dimensions || '',
  };
}

export const swapBookingSlots = defineCallable<
  { bookingAId: string; bookingBId: string; note?: string },
  SwapResult
>({ region: REGION, timeoutSeconds: 120, memory: '512MiB' }, async (request) => {
  const actor = await requirePermission(request, 'booking_requests.reassign');
  const payload = asRecord(request.data);
  const bookingAId = requireId(payload.bookingAId, 'First booking id');
  const bookingBId = requireId(payload.bookingBId, 'Second booking id');
  if (bookingAId === bookingBId) throw badRequest('Choose two different bookings to swap.');
  const note = optionalString(payload.note, 'Note', { max: 300 });
  const notifySettings = await getNotificationSettings();

  const outcome = await db.runTransaction(async (tx) => {
    // ── reads ──
    const aRef = db.collection('bookings').doc(bookingAId);
    const bRef = db.collection('bookings').doc(bookingBId);
    const [aSnap, bSnap] = await Promise.all([tx.get(aRef), tx.get(bRef)]);
    if (!aSnap.exists) throw notFound('The first booking was not found.');
    if (!bSnap.exists) throw notFound('The second booking was not found.');
    const a = { ...(aSnap.data() as BookingDoc), id: bookingAId };
    const b = { ...(bSnap.data() as BookingDoc), id: bookingBId };

    for (const booking of [a, b]) {
      if (!SWAPPABLE_STATUSES.includes(booking.status)) {
        throw failedPrecondition(
          `Booking ${booking.bookingRef} is "${booking.status.replaceAll('_', ' ')}" and has no active allotment to swap.`,
        );
      }
    }
    if (a.projectId !== b.projectId || a.blockId !== b.blockId) {
      throw failedPrecondition('Both allotments must belong to the same project and block to swap.');
    }
    if (a.slotId === b.slotId) throw failedPrecondition('Both bookings already point at the same parking space.');
    if (a.userId === b.userId) throw badRequest('Choose two different households to swap.');
    if (!a.allocationId || !b.allocationId) {
      throw failedPrecondition('Both bookings need an active allocation reference before they can be swapped.');
    }

    const aSlotRef = db.collection('parkingSlots').doc(a.slotId);
    const bSlotRef = db.collection('parkingSlots').doc(b.slotId);
    const aAllocRef = db.collection('allocations').doc(a.allocationId);
    const bAllocRef = db.collection('allocations').doc(b.allocationId);
    const [aSlotSnap, bSlotSnap, aAllocSnap, bAllocSnap] = await Promise.all([
      tx.get(aSlotRef),
      tx.get(bSlotRef),
      tx.get(aAllocRef),
      tx.get(bAllocRef),
    ]);
    if (!aSlotSnap.exists) throw failedPrecondition('The parking record for the first allotment is missing.');
    if (!bSlotSnap.exists) throw failedPrecondition('The parking record for the second allotment is missing.');
    if (!aAllocSnap.exists || !bAllocSnap.exists) throw failedPrecondition('An allocation record is missing. Refresh and try again.');
    const aSlot = { ...(aSlotSnap.data() as SlotDoc), id: a.slotId };
    const bSlot = { ...(bSlotSnap.data() as SlotDoc), id: b.slotId };

    if (aSlot.allocatedTo !== a.userId || aSlot.activeBookingId !== a.id) {
      throw failedPrecondition(`Parking ${aSlot.parkingNumber} is no longer allotted to ${a.customerName}. Refresh and try again.`);
    }
    if (bSlot.allocatedTo !== b.userId || bSlot.activeBookingId !== b.id) {
      throw failedPrecondition(`Parking ${bSlot.parkingNumber} is no longer allotted to ${b.customerName}. Refresh and try again.`);
    }

    const basementIds = [...new Set([aSlot.basementId, bSlot.basementId])];
    const basementSnaps = await Promise.all(basementIds.map((id) => tx.get(db.collection('basements').doc(id))));
    const basementById = new Map<string, BasementDoc>();
    basementSnaps.forEach((snap) => {
      if (snap.exists) basementById.set(snap.id, snap.data() as BasementDoc);
    });

    // ── writes ──
    const now = Timestamp.now();
    const aSnapshot = snapshotFor(bSlot, basementById.get(bSlot.basementId));
    const bSnapshot = snapshotFor(aSlot, basementById.get(aSlot.basementId));

    tx.set(
      aSlotRef,
      {
        status: slotStatusFor(b),
        allocatedTo: b.userId,
        allocatedCustomerName: b.customerName,
        allocatedAt: now,
        allocationId: b.allocationId,
        activeBookingId: b.id,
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
      bSlotRef,
      {
        status: slotStatusFor(a),
        allocatedTo: a.userId,
        allocatedCustomerName: a.customerName,
        allocatedAt: now,
        allocationId: a.allocationId,
        activeBookingId: a.id,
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

    // Allocation documents follow their resident to the new bay.
    tx.set(
      aAllocRef,
      {
        slotId: bSlot.id,
        parkingNumber: bSlot.parkingNumber,
        basementId: bSlot.basementId,
        basementName: aSnapshot.basementName,
        slotType: bSlot.slotType,
        updatedAt: now,
      },
      { merge: true },
    );
    tx.set(
      bAllocRef,
      {
        slotId: aSlot.id,
        parkingNumber: aSlot.parkingNumber,
        basementId: aSlot.basementId,
        basementName: bSnapshot.basementName,
        slotType: aSlot.slotType,
        updatedAt: now,
      },
      { merge: true },
    );

    const timelineFor = (from: SlotDoc, to: SlotDoc): TimelineEvent => ({
      type: 'reassigned',
      label: `Parking swapped from ${from.parkingNumber} to ${to.parkingNumber}`,
      note: note || null,
      at: now,
      byUid: actor.uid,
      byName: actor.name,
      byRole: actor.role,
    });

    tx.set(aRef, { ...aSnapshot, updatedAt: now, timeline: [...a.timeline, timelineFor(aSlot, bSlot)] }, { merge: true });
    tx.set(bRef, { ...bSnapshot, updatedAt: now, timeline: [...b.timeline, timelineFor(bSlot, aSlot)] }, { merge: true });

    const notify = (booking: BookingDoc, from: SlotDoc, to: SlotDoc) => {
      const notification = buildNotification(
        {
          userId: booking.userId,
          type: 'allocation_updated',
          title: 'Parking space swapped',
          message: `Your parking has been swapped from ${from.parkingNumber} to ${to.parkingNumber}. A revised allotment letter is being generated.`,
          bookingId: booking.id,
          slotId: to.id,
          parkingNumber: to.parkingNumber,
          emailTo: notifySettings.notifyOnApprove ? booking.customerCommunicationEmail || booking.customerEmail : null,
          email: notifySettings.notifyOnApprove
            ? {
                subject: `Parking swapped: ${from.parkingNumber} → ${to.parkingNumber}`,
                heading: 'Your parking space has been swapped',
                lines: [
                  `Dear ${booking.customerName},`,
                  `The society office has swapped your parking from ${from.parkingNumber} to ${to.parkingNumber}.`,
                  note ? `Note from the society office: ${note}` : 'No action is needed from you.',
                  'A revised allotment letter is being generated and will replace your earlier letter in the document vault.',
                ],
                ctaLabel: 'View your allotment',
                ctaPath: `/portal/bookings/${booking.id}`,
              }
            : null,
        },
        now,
      );
      const { id: notificationId, ...notificationData } = notification;
      tx.set(db.collection('notifications').doc(notificationId), notificationData);
    };
    notify(a, aSlot, bSlot);
    notify(b, bSlot, aSlot);

    tx.set(
      newAuditRef(),
      buildAuditEntry({
        actor,
        action: 'allocation.swapped',
        entityType: 'booking',
        entityId: bookingAId,
        projectId: a.projectId,
        summary: `Swapped parking for ${a.customerName} (${a.bookingRef}) and ${b.customerName} (${b.bookingRef}): ${aSlot.parkingNumber} ⇄ ${bSlot.parkingNumber}`,
        metadata: {
          bookingA: { id: bookingAId, ref: a.bookingRef, from: aSlot.parkingNumber, to: bSlot.parkingNumber },
          bookingB: { id: bookingBId, ref: b.bookingRef, from: bSlot.parkingNumber, to: aSlot.parkingNumber },
          note: note || null,
        },
        request: requestContext(request),
      }),
    );

    return { aNumber: aSlot.parkingNumber, bNumber: bSlot.parkingNumber };
  });

  // ── letters (outside the transaction: a PDF failure must not undo the swap) ──
  let lettersRegenerated = 0;
  const warnings: string[] = [];
  for (const bookingId of [bookingAId, bookingBId]) {
    try {
      await generateLetterForBooking(bookingId, actor, {
        reissueNote: note
          ? `Parking swapped by ${actor.name}: ${note}`
          : `Parking swapped by ${actor.name}. This version supersedes all earlier letters.`,
      });
      lettersRegenerated += 1;
    } catch (error) {
      console.error('[bmp] letter generation after swap failed', { bookingId, error });
      warnings.push(`The revised allotment letter for booking ${bookingId} could not be generated. Use "Generate letter" to retry.`);
    }
  }

  return {
    bookingAId,
    bookingBId,
    parkingANumber: outcome.aNumber,
    parkingBNumber: outcome.bNumber,
    lettersRegenerated,
    warnings,
    message:
      warnings.length === 0
        ? `Parking swapped (${outcome.aNumber} ⇄ ${outcome.bNumber}) and both allotment letters regenerated.`
        : `Parking swapped (${outcome.aNumber} ⇄ ${outcome.bNumber}); ${2 - lettersRegenerated} letter(s) still need regeneration.`,
  };
});
