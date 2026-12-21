import { onSchedule } from 'firebase-functions/v2/scheduler';
import { logger } from 'firebase-functions';
import { REGION } from './config';
import { db, Timestamp } from './firebase';
import { defineCallable } from './https';
import { requirePermission } from './guards';
import { buildAuditEntry, newAuditRef } from './audit';
import { getNotificationSettings } from './settings';
import { buildNotification } from './notifications';
import { generateLetterForBooking } from './documents';
import { asRecord } from './validate';
import type { BookingDoc, SlotDoc, TimelineEvent, UserDoc } from './types';

const SYSTEM_ACTOR = { uid: 'system', name: 'BMP Automation', role: 'system' as const };

export interface SweepResult {
  expiredLocks: number;
  expiredBookings: number;
  lettersAttempted: number;
  lettersRecovered: number;
  errors: number;
  ranAt: number;
}

function timelineEvent(
  type: string,
  label: string,
  at: Timestamp,
  note?: string | null,
): TimelineEvent {
  return {
    type,
    label,
    note: note || null,
    at,
    byUid: 'system',
    byName: 'BMP Automation',
    byRole: 'system',
  };
}

/** Releases locks whose hold window has elapsed. */
async function sweepExpiredLocks(now: Timestamp): Promise<{ expired: number; errors: number }> {
  let expired = 0;
  let errors = 0;
  const snap = await db
    .collection('parkingSlots')
    .where('status', '==', 'locked')
    .where('lockExpiresAt', '<=', now)
    .limit(100)
    .get();

  if (snap.empty) return { expired, errors };
  const notifySettings = await getNotificationSettings();
  const nowMs = now.toMillis();

  for (const doc of snap.docs) {
    try {
      const released = await db.runTransaction(async (tx) => {
        const ref = doc.ref;
        const fresh = await tx.get(ref);
        if (!fresh.exists) return false;
        const slot = fresh.data() as SlotDoc;
        if (slot.status !== 'locked') return false;
        const expiresMs = slot.lockExpiresAt ? slot.lockExpiresAt.toMillis() : 0;
        if (expiresMs > nowMs) return false;

        const holderRef = slot.lockedBy ? db.collection('users').doc(slot.lockedBy) : null;
        const holderSnap = holderRef ? await tx.get(holderRef) : null;
        const holder = holderSnap?.exists ? (holderSnap.data() as UserDoc) : null;

        // ── writes ──
        const at = Timestamp.fromMillis(nowMs);
        tx.set(
          ref,
          {
            status: slot.isActive ? 'available' : 'unavailable',
            lockedBy: null,
            lockedAt: null,
            lockExpiresAt: null,
            updatedAt: at,
          },
          { merge: true },
        );
        if (holderRef && holder && holder.lastLockSlotId === slot.id) {
          tx.set(holderRef, { lastLockSlotId: null, updatedAt: at }, { merge: true });
        }
        if (holder) {
          const notification = buildNotification(
            {
              userId: holder.uid,
              type: 'slot_lock_expired',
              title: 'Your parking hold has expired',
              message: `Your temporary hold on parking ${slot.parkingNumber} (${slot.floorOrZone || 'Zone A'}) expired before a request was submitted, so the space has been released back to the available pool.`,
              slotId: slot.id,
              parkingNumber: slot.parkingNumber,
              emailTo: notifySettings.notifyOnExpiry ? holder.preferredEmail || holder.email : null,
              email: notifySettings.notifyOnExpiry
                ? {
                    subject: `Your hold on parking ${slot.parkingNumber} has expired`,
                    heading: 'Your parking hold expired',
                    lines: [
                      `Dear ${holder.fullName},`,
                      `The temporary hold you placed on parking ${slot.parkingNumber} expired before you submitted a booking request. The parking space has been released and may now be selected by other residents.`,
                      'If you still need this parking space, open the portal and submit a new request before the hold expires.',
                    ],
                    ctaLabel: 'Find parking spaces',
                    ctaPath: '/portal/find',
                  }
                : null,
            },
            at,
          );
          const { id: notificationId, ...notificationData } = notification;
          tx.set(db.collection('notifications').doc(notificationId), notificationData);
        }
        tx.set(
          newAuditRef(),
          buildAuditEntry({
            actor: SYSTEM_ACTOR,
            action: 'slot.lock_expired',
            entityType: 'parkingSlot',
            entityId: slot.id,
            projectId: slot.projectId,
            summary: `Hold on parking ${slot.parkingNumber} expired and the slot was released`,
            metadata: {
              parkingNumber: slot.parkingNumber,
              previousHolder: slot.lockedBy,
              expiredAt: expiresMs,
            },
          }),
        );
        return true;
      });
      if (released) expired += 1;
    } catch (error) {
      errors += 1;
      logger.error('[sweep] failed to expire slot lock', { slotId: doc.id, error });
    }
  }
  return { expired, errors };
}

/** Expires booking requests that were not reviewed before their deadline. */
async function sweepExpiredBookings(now: Timestamp): Promise<{ expired: number; errors: number }> {
  let expired = 0;
  let errors = 0;
  const nowMs = now.toMillis();
  const notifySettings = await getNotificationSettings();

  const snaps = await Promise.all(
    (['submitted', 'pending_review'] as const).map((status) =>
      db.collection('bookings').where('status', '==', status).where('expiresAt', '<=', now).limit(100).get(),
    ),
  );

  for (const snap of snaps) {
    for (const doc of snap.docs) {
      try {
        const didExpire = await db.runTransaction(async (tx) => {
          const bookingRef = doc.ref;
          const bSnap = await tx.get(bookingRef);
          if (!bSnap.exists) return false;
          const booking = bSnap.data() as BookingDoc;
          if (!['submitted', 'pending_review'].includes(booking.status)) return false;
          if (!booking.expiresAt || booking.expiresAt.toMillis() > nowMs) return false;

          const slotRef = db.collection('parkingSlots').doc(booking.slotId);
          const userRef = db.collection('users').doc(booking.userId);
          const [slotSnap, userSnap] = await Promise.all([tx.get(slotRef), tx.get(userRef)]);
          const slot = slotSnap.data() as SlotDoc | undefined;
          const customer = userSnap.data() as UserDoc | undefined;

          // ── writes ──
          const at = Timestamp.fromMillis(nowMs);
          const releaseSlot = Boolean(slot && slot.status === 'pending' && slot.activeBookingId === booking.id);

          tx.set(
            bookingRef,
            {
              status: 'expired',
              isActive: false,
              expiresAt: null,
              cancellationReason: 'Request expired before review',
              updatedAt: at,
              timeline: [
                ...(booking.timeline ?? []),
                timelineEvent(
                  'expired',
                  'Request expired — deadline passed before review',
                  at,
                  `Deadline was ${booking.expiresAt.toDate().toISOString()}`,
                ),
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
                updatedAt: at,
              },
              { merge: true },
            );
          }
          if (customer) {
            tx.set(
              userRef,
              {
                activeBookingCount: Math.max(0, (customer.activeBookingCount ?? 1) - 1),
                updatedAt: at,
              },
              { merge: true },
            );
          }

          const place = `${booking.projectName} · ${booking.blockName} · ${booking.basementName}`;
          const notification = buildNotification(
            {
              userId: booking.userId,
              type: 'booking_expired',
              title: 'Booking request expired',
              message: `Your request ${booking.bookingRef} for parking ${booking.parkingNumber} (${place}) expired because it was not reviewed before the deadline. The slot has been released back to the available pool.`,
              bookingId: booking.id,
              slotId: booking.slotId,
              parkingNumber: booking.parkingNumber,
              emailTo: notifySettings.notifyOnExpiry ? booking.customerCommunicationEmail || booking.customerEmail : null,
              email: notifySettings.notifyOnExpiry
                ? {
                    subject: `Booking request ${booking.bookingRef} expired`,
                    heading: 'Your parking request expired',
                    lines: [
                      `Dear ${booking.customerName},`,
                      `Your booking request ${booking.bookingRef} for parking ${booking.parkingNumber} at ${place} was not reviewed before its deadline and has therefore expired.`,
                      'The parking space has been released back to the available pool. If you still need a parking space, please submit a fresh request from your portal.',
                    ],
                    ctaLabel: 'Find parking spaces',
                    ctaPath: '/portal/find',
                  }
                : null,
            },
            at,
          );
          const { id: notificationId, ...notificationData } = notification;
          tx.set(db.collection('notifications').doc(notificationId), notificationData);
          tx.set(
            newAuditRef(),
            buildAuditEntry({
              actor: SYSTEM_ACTOR,
              action: 'booking.expired',
              entityType: 'booking',
              entityId: booking.id,
              projectId: booking.projectId,
              summary: `Booking ${booking.bookingRef} expired before review — parking ${booking.parkingNumber} released`,
              metadata: {
                bookingRef: booking.bookingRef,
                parkingNumber: booking.parkingNumber,
                previousStatus: booking.status,
                slotReleased: releaseSlot,
                expiresAt: booking.expiresAt.toMillis(),
              },
            }),
          );
          return true;
        });
        if (didExpire) expired += 1;
      } catch (error) {
        errors += 1;
        logger.error('[sweep] failed to expire booking', { bookingId: doc.id, error });
      }
    }
  }
  return { expired, errors };
}

/**
 * Safety net: if an approved booking (letter generation failed after the
 * approval committed) still has no letter after a short grace period, retry.
 */
async function retryMissingLetters(now: Timestamp): Promise<{
  attempted: number;
  recovered: number;
  errors: number;
}> {
  let attempted = 0;
  let recovered = 0;
  let errors = 0;
  const cutoffMs = now.toMillis() - 2 * 60 * 1000;

  // Only the booking's status moves to `allocated` once its letter exists, so
  // rows still in `approved` are precisely those awaiting a letter.
  const snap = await db.collection('bookings').where('status', '==', 'approved').limit(25).get();
  const stale = snap.docs
    .map((doc) => ({ id: doc.id, booking: doc.data() as BookingDoc }))
    .filter(({ booking }) => booking.allocationId && (booking.approvedAt?.toMillis() ?? 0) <= cutoffMs)
    .slice(0, 5);

  for (const { id } of stale) {
    attempted += 1;
    try {
      await generateLetterForBooking(id, 'system');
      recovered += 1;
    } catch (error) {
      errors += 1;
      logger.warn('[sweep] allotment letter retry failed', {
        bookingId: id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return { attempted, recovered, errors };
}

export async function runSweep(): Promise<SweepResult> {
  const now = Timestamp.now();
  const [locks, bookings, letters] = await Promise.all([
    sweepExpiredLocks(now),
    sweepExpiredBookings(now),
    retryMissingLetters(now),
  ]);
  return {
    expiredLocks: locks.expired,
    expiredBookings: bookings.expired,
    lettersAttempted: letters.attempted,
    lettersRecovered: letters.recovered,
    errors: locks.errors + bookings.errors + letters.errors,
    ranAt: now.toMillis(),
  };
}

/**
 * Scheduled maintenance — every 5 minutes in production. On the emulator the
 * schedule is not fired automatically; use the `runExpirySweep` callable (or
 * the Admin "Run expiry sweep" action) to exercise the same logic on demand.
 */
export const expireStaleHolds = onSchedule(
  {
    schedule: 'every 5 minutes',
    region: REGION,
    timeZone: 'Asia/Kolkata',
    retryCount: 0,
  },
  async () => {
    const result = await runSweep();
    logger.info('[sweep] expiry sweep completed', result);
  },
);

export const runExpirySweep = defineCallable<Record<string, unknown> | undefined, SweepResult & { message: string }>(
  { region: REGION, timeoutSeconds: 120 },
  async (request) => {
    const actor = await requirePermission(request, 'maintenance.run');
    asRecord(request.data ?? {});
    const result = await runSweep();
    await newAuditRef()
      .set(
        buildAuditEntry({
          actor,
          action: 'maintenance.expiry_sweep',
          entityType: 'system',
          entityId: 'expirySweep',
          summary: `Ran expiry sweep: ${result.expiredLocks} lock(s) expired, ${result.expiredBookings} request(s) expired, ${result.lettersRecovered} letter(s) recovered`,
          metadata: { ...result },
        }),
      )
      .catch(() => undefined);
    return {
      ...result,
      message:
        `Sweep finished: ${result.expiredLocks} expired hold(s), ${result.expiredBookings} expired request(s)` +
        `${result.lettersRecovered ? `, ${result.lettersRecovered} letter(s) recovered` : ''}` +
        `${result.errors ? `, ${result.errors} error(s)` : ''}.`,
    };
  },
);
