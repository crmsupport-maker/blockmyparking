import { createHash } from 'node:crypto';
import { REGION } from './config';
import { db, Timestamp } from './firebase';
import { defineCallable } from './https';
import { requirePermission } from './guards';
import { buildAuditEntry, newAuditRef } from './audit';
import { consumeRateLimit } from './rateLimit';
import {
  asRecord,
  normalizeEmail,
  optionalString,
  requireEnum,
  requireId,
  requireString,
} from './validate';
import { notFound } from './errors';

interface ContactMessageDoc {
  id: string;
  name: string;
  email: string;
  phone: string;
  subject: string;
  message: string;
  status: 'new' | 'resolved';
  source: 'landing_page';
  createdAt: Timestamp;
}

/**
 * Public contact form used on the landing page. No authentication required,
 * but the submission is validated, rate-limited per hashed IP and stored
 * server-side only (clients cannot read the `contactMessages` collection).
 */
export const submitContactMessage = defineCallable<
  { name: string; email: string; phone?: string; subject: string; message: string },
  { id: string; message: string }
>({ region: REGION }, async (request) => {
  const payload = asRecord(request.data);
  const name = requireString(payload.name, 'Name', { min: 2, max: 80 });
  const email = normalizeEmail(payload.email, 'Email address');
  const phone = optionalString(payload.phone, 'Phone number', { max: 24 });
  const subject = requireString(payload.subject, 'Subject', { min: 3, max: 100 });
  const message = requireString(payload.message, 'Message', { min: 10, max: 1500 });

  const ip = request.rawRequest?.ip || 'unknown';
  const ipHash = createHash('sha256').update(ip).digest('hex').slice(0, 24);
  await consumeRateLimit(`contact_${ipHash}`, 'submitContactMessage', 5, 600);
  await consumeRateLimit(`contact_email_${createHash('sha256').update(email).digest('hex').slice(0, 24)}`, 'submitContactMessage', 8, 3600);

  const now = Timestamp.now();
  const ref = db.collection('contactMessages').doc();
  const doc: ContactMessageDoc = {
    id: ref.id,
    name,
    email,
    phone,
    subject,
    message,
    status: 'new',
    source: 'landing_page',
    createdAt: now,
  };

  const batch = db.batch();
  batch.set(ref, doc);
  batch.set(
    newAuditRef(),
    buildAuditEntry({
      actor: { uid: 'public', name, role: 'public' },
      action: 'contact.message_received',
      entityType: 'contactMessage',
      entityId: ref.id,
      summary: `Contact enquiry from ${name} (${email}): ${subject}`,
      metadata: { email, subject },
    }),
  );
  await batch.commit();

  return {
    id: ref.id,
    message: 'Thank you — your message has been received. Our team will get back to you shortly.',
  };
});

/** Staff-only: mark a contact enquiry as resolved / re-open it. */
export const updateContactMessage = defineCallable<
  { messageId: string; status: 'new' | 'resolved' },
  { message: string }
>({ region: REGION }, async (request) => {
  const payload = asRecord(request.data);
  const messageId = requireId(payload.messageId, 'Message id');
  const status = requireEnum(payload.status, 'Status', ['new', 'resolved'] as const);
  const actor = await requirePermission(request, 'contact_messages.update');
  const ref = db.collection('contactMessages').doc(messageId);
  const snap = await ref.get();
  if (!snap.exists) throw notFound('Message not found.');
  const now = Timestamp.now();
  const batch = db.batch();
  batch.set(
    ref,
    {
      status,
      resolvedAt: status === 'resolved' ? now : null,
      resolvedByName: status === 'resolved' ? actor.name : null,
    },
    { merge: true },
  );
  batch.set(
    newAuditRef(),
    buildAuditEntry({
      actor,
      action: status === 'resolved' ? 'contact.message_resolved' : 'contact.message_reopened',
      entityType: 'contactMessage',
      entityId: messageId,
      summary: `${status === 'resolved' ? 'Resolved' : 'Re-opened'} contact enquiry from ${String(snap.data()?.name ?? 'visitor')}`,
      metadata: { status },
    }),
  );
  await batch.commit();
  return { message: status === 'resolved' ? 'Message marked as resolved.' : 'Message re-opened.' };
});

// Keep optional helper referenced.
void optionalString;

