import { REGION } from './config';
import { db, Timestamp } from './firebase';
import { defineCallable } from './https';
import { getActor, requestContext, requirePermission } from './guards';
import { buildAuditEntry, newAuditRef } from './audit';
import { asRecord, requireId } from './validate';
import { badRequest, failedPrecondition, notFound } from './errors';
import {
  assessSla,
  averageProcessingMinutes,
  computeQueuePosition,
  DEFAULT_SLA_POLICY,
  isComparableStatus,
  validateSlaPolicy,
  type SlaPolicy,
} from './sla';
import type { BookingDoc } from './types';

/**
 * SLA visibility callables. The pure calculations live in `sla.ts`; this
 * module only loads/saves data and enforces permissions. Manual priority is an
 * administrative override and is always audit-logged.
 */

const SLA_SETTINGS_DOC = 'sla';
const ACTIVE_STATUSES = ['submitted', 'pending_review', 'approved', 'allocated', 'occupied'] as const;
const MAX_QUEUE_DOCS = 1000;

async function loadSlaPolicy(): Promise<SlaPolicy> {
  const snap = await db.collection('systemSettings').doc(SLA_SETTINGS_DOC).get();
  if (!snap.exists) return DEFAULT_SLA_POLICY;
  try {
    return validateSlaPolicy(snap.data()?.policy);
  } catch {
    return DEFAULT_SLA_POLICY;
  }
}

function submittedMs(b: BookingDoc): number {
  return b.submittedAt?.toMillis?.() ?? b.createdAt?.toMillis?.() ?? 0;
}

function decidedMs(b: BookingDoc): number | null {
  if (b.status === 'allocated' || b.status === 'occupied') return b.approvedAt?.toMillis?.() ?? null;
  return null;
}

async function loadQueueBookings(projectId?: string): Promise<BookingDoc[]> {
  let query = db.collection('bookings').where('isActive', '==', true).limit(MAX_QUEUE_DOCS);
  if (projectId) query = db.collection('bookings').where('projectId', '==', projectId).where('isActive', '==', true).limit(MAX_QUEUE_DOCS);
  const snap = await query.get();
  return snap.docs.map((doc) => ({ ...(doc.data() as BookingDoc), id: doc.id }));
}

export const saveSlaPolicy = defineCallable<{ policy: unknown }, { policy: SlaPolicy; message: string }>(
  { region: REGION },
  async (request) => {
    const actor = await requirePermission(request, 'settings.update');
    const payload = asRecord(request.data);
    let policy: SlaPolicy;
    try {
      policy = validateSlaPolicy(payload.policy);
    } catch (error) {
      throw badRequest(error instanceof Error ? error.message : 'Invalid SLA settings.');
    }
    const ref = db.collection('systemSettings').doc(SLA_SETTINGS_DOC);
    const now = Timestamp.now();
    const auditRef = newAuditRef();
    const batch = db.batch();
    batch.set(ref, { policy, updatedAt: now, updatedBy: actor.uid, updatedByName: actor.name }, { merge: true });
    batch.set(
      auditRef,
      buildAuditEntry({
        actor,
        action: 'sla.policy_updated',
        entityType: 'systemSettings',
        entityId: SLA_SETTINGS_DOC,
        summary: 'Updated SLA targets',
        metadata: { policy },
        request: requestContext(request),
      }),
    );
    await batch.commit();
    return { policy, message: 'SLA settings saved.' };
  },
);

export const getSlaPolicy = defineCallable<Record<string, never>, { policy: SlaPolicy; configured: boolean }>(
  { region: REGION },
  async (request) => {
    await getActor(request);
    const snap = await db.collection('systemSettings').doc(SLA_SETTINGS_DOC).get();
    return { policy: await loadSlaPolicy(), configured: snap.exists };
  },
);

export interface SlaBucket {
  within: number;
  approaching: number;
  overdue: number;
}

export interface SlaOverview {
  policy: SlaPolicy;
  generatedAt: number;
  totals: SlaBucket & { open: number; averageProcessingMinutes: number | null };
  byProject: ({ projectId: string; projectName: string } & SlaBucket & { open: number })[];
  oldestOverdue: { bookingId: string; bookingRef: string; parkingNumber: string; projectName: string; overdueByMs: number }[];
}

/** Admin SLA dashboard data (aggregates only, no resident identities). */
export const getSlaOverview = defineCallable<Record<string, never>, SlaOverview>(
  { region: REGION, timeoutSeconds: 60 },
  async (request) => {
    await requirePermission(request, 'booking_requests.read');
    const [policy, bookings] = await Promise.all([loadSlaPolicy(), loadQueueBookings()]);
    const now = Date.now();
    const totals = { within: 0, approaching: 0, overdue: 0, open: 0 };
    const projects = new Map<string, { projectId: string; projectName: string; within: number; approaching: number; overdue: number; open: number }>();
    const overdueList: SlaOverview['oldestOverdue'] = [];

    for (const booking of bookings) {
      const assessment = assessSla(
        { submittedAt: submittedMs(booking), status: booking.status, decidedAt: decidedMs(booking) },
        policy,
        now,
      );
      if (assessment.state === 'met' || assessment.state === 'breached' || assessment.state === 'not_applicable') continue;
      totals.open += 1;
      totals[assessment.state] += 1;
      const projectId = booking.projectId ?? 'unknown';
      const bucket = projects.get(projectId) ?? {
        projectId,
        projectName: booking.projectName ?? 'Unknown project',
        within: 0,
        approaching: 0,
        overdue: 0,
        open: 0,
      };
      bucket.open += 1;
      bucket[assessment.state] += 1;
      projects.set(projectId, bucket);
      if (assessment.state === 'overdue') {
        overdueList.push({
          bookingId: booking.id,
          bookingRef: booking.bookingRef,
          parkingNumber: booking.parkingNumber,
          projectName: booking.projectName ?? 'Unknown project',
          overdueByMs: assessment.overdueByMs,
        });
      }
    }

    return {
      policy,
      generatedAt: now,
      totals: { ...totals, averageProcessingMinutes: averageProcessingMinutes(bookings.map((b) => ({ submittedAt: submittedMs(b), decidedAt: decidedMs(b) }))) },
      byProject: [...projects.values()].sort((a, b) => b.overdue - a.overdue || b.open - a.open),
      oldestOverdue: overdueList.sort((a, b) => b.overdueByMs - a.overdueByMs).slice(0, 10),
    };
  },
);

export interface MyQueueStatus {
  bookingId: string;
  status: string;
  position: number | null;
  ahead: number;
  comparable: number;
  stage: string;
  state: string;
  dueAt: number | null;
  overdueByMs: number;
  estimateLabel: string | null;
  lastUpdated: number;
}

/** A resident's own queue position/SLA - never another resident's data. */
export const getMyQueueStatus = defineCallable<{ bookingId: string }, MyQueueStatus>(
  { region: REGION },
  async (request) => {
    const actor = await getActor(request);
    const payload = asRecord(request.data);
    const bookingId = requireId(payload.bookingId, 'Booking');
    const snap = await db.collection('bookings').doc(bookingId).get();
    if (!snap.exists) throw notFound('Booking not found.');
    const booking = { ...(snap.data() as BookingDoc), id: snap.id };
    if (booking.userId !== actor.uid) throw notFound('Booking not found.');

    const [policy, peers] = await Promise.all([loadSlaPolicy(), loadQueueBookings(booking.projectId)]);
    const self = { id: booking.id, projectId: booking.projectId, status: booking.status, submittedAt: submittedMs(booking), priority: booking.queuePriority ?? 0 };
    const position = computeQueuePosition(
      self,
      peers.map((p) => ({ id: p.id, projectId: p.projectId, status: p.status, submittedAt: submittedMs(p), priority: p.queuePriority ?? 0 })),
    );
    const assessment = assessSla(
      { submittedAt: self.submittedAt, status: booking.status, decidedAt: decidedMs(booking) },
      policy,
      Date.now(),
    );
    return {
      bookingId,
      status: booking.status,
      position: position.position,
      ahead: position.ahead,
      comparable: position.comparable,
      stage: assessment.stage,
      state: assessment.state,
      dueAt: assessment.dueAt,
      overdueByMs: assessment.overdueByMs,
      estimateLabel: assessment.estimateLabel,
      lastUpdated: booking.updatedAt?.toMillis?.() ?? submittedMs(booking),
    };
  },
);

/** Manual queue priority (higher first). Administrative override, audited. */
export const setBookingQueuePriority = defineCallable<{ bookingId: string; priority: number; reason?: string }, { message: string }>(
  { region: REGION },
  async (request) => {
    const actor = await requirePermission(request, 'booking_requests.manage');
    const payload = asRecord(request.data);
    const bookingId = requireId(payload.bookingId, 'Booking');
    const priority = Number(payload.priority);
    if (!Number.isInteger(priority) || priority < 0 || priority > 10) throw badRequest('Priority must be a whole number between 0 and 10.');
    const reason = typeof payload.reason === 'string' ? payload.reason.trim().slice(0, 300) : '';
    const ref = db.collection('bookings').doc(bookingId);
    const snap = await ref.get();
    if (!snap.exists) throw notFound('Booking not found.');
    const booking = snap.data() as BookingDoc;
    if (!isComparableStatus(booking.status)) {
      throw failedPrecondition('Queue priority only applies to requests that are still awaiting a decision.');
    }
    const now = Timestamp.now();
    const auditRef = newAuditRef();
    const batch = db.batch();
    batch.set(ref, { queuePriority: priority, updatedAt: now }, { merge: true });
    batch.set(
      auditRef,
      buildAuditEntry({
        actor,
        action: 'booking.queue_priority_changed',
        entityType: 'booking',
        entityId: bookingId,
        projectId: booking.projectId,
        summary: `Queue priority for ${booking.bookingRef} set to ${priority}`,
        metadata: { before: booking.queuePriority ?? 0, after: priority, reason: reason || null },
        request: requestContext(request),
      }),
    );
    await batch.commit();
    return { message: `Queue priority updated to ${priority}.` };
  },
);

// Referenced for callers that only need the active statuses.
export const ACTIVE_QUEUE_STATUSES = ACTIVE_STATUSES;
