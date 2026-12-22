import { createHash } from 'node:crypto';
import { REGION } from './config';
import { db, FieldValue, Timestamp } from './firebase';
import { defineCallable } from './https';
import { requirePermission } from './guards';
import { buildAuditEntry, newAuditRef } from './audit';
import { consumeRateLimit } from './rateLimit';
import { sendMail, SMTP_PASS_SECRET } from './mail';
import { brandShell, escapeHtml } from './emailTemplates';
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

// ── Reply to a support message ─────────────────────────────────────────────

/**
 * Sends a reply to the address stored on the contact message. The recipient is
 * derived server-side from the message id - the browser can never choose it -
 * and the delivery result is recorded on the message and in the audit log.
 */
export const replyToContactMessage = defineCallable<
  { messageId: string; subject?: string; body: string },
  { sent: boolean; provider: string; error: string | null; message: string }
>({ region: REGION, timeoutSeconds: 60, secrets: [SMTP_PASS_SECRET] }, async (request) => {
  const actor = await requirePermission(request, 'contact_messages.update');
  const payload = asRecord(request.data);
  const messageId = requireId(payload.messageId, 'Message id');
  const bodyText = requireString(payload.body, 'Reply message', { min: 2, max: 3000 });
  const subjectInput = optionalString(payload.subject, 'Subject', { max: 120 });
  await consumeRateLimit(actor.uid, 'replyToContactMessage', 20, 3600);

  const ref = db.collection('contactMessages').doc(messageId);
  const snap = await ref.get();
  if (!snap.exists) throw notFound('Message not found.');
  const original = snap.data() ?? {};
  const to = normalizeEmail(original.email, 'Recipient email');
  const subject = (subjectInput?.trim() || `Re: ${String(original.subject ?? 'Your message to Ratna Corp.')}`).slice(0, 120);

  const shell = brandShell({
    preheader: 'Reply from Ratna Corp. support',
    heading: 'Reply from Ratna Corp. support',
    intro: `Hello ${String(original.name ?? 'there')}, thank you for contacting us. Here is our reply:`,
    bodyHtml: `<div style="margin-top:18px;padding:14px 16px;border-left:3px solid #20BFC0;background:#F7FBFD;font-size:14px;line-height:1.7;color:#17324D;white-space:pre-wrap;">${escapeHtml(bodyText)}</div>
      <p style="margin:18px 0 0;font-size:12px;color:#5B7691;">Your original message: “${escapeHtml(String(original.message ?? '').slice(0, 300))}”</p>`,
    note: 'You can reply to this email or contact Ratna Corp. support again through the BMP portal.',
  });

  const result = await sendMail({ to, subject, html: shell.html, text: shell.text });
  const delivered = result.ok && result.provider !== 'console';
  const error = result.ok
    ? result.provider === 'console'
      ? 'SMTP is not configured here; the reply was only logged to the console.'
      : null
    : (result.error ?? 'The mail service did not accept the message.');

  const now = Timestamp.now();
  await ref
    .set(
      {
        replies: FieldValue.arrayUnion({
          at: now,
          byUid: actor.uid,
          byName: actor.name,
          subject,
          status: delivered ? 'sent' : 'failed',
          provider: result.provider,
          error,
        }),
        lastReplyAt: now,
        updatedAt: now,
      },
      { merge: true },
    )
    .catch(() => undefined);

  await newAuditRef()
    .set(
      buildAuditEntry({
        actor,
        action: 'contact.message_replied',
        entityType: 'contactMessage',
        entityId: messageId,
        summary: `Replied by email to ${String(original.name ?? 'visitor')} (${result.provider}${delivered ? '' : ', not delivered'})`,
        metadata: { provider: result.provider, delivered, error },
      }),
    )
    .catch(() => undefined);

  return {
    sent: delivered,
    provider: result.provider,
    error,
    message: delivered ? `Reply sent to ${to}.` : `Reply not delivered: ${error}`,
  };
});

// Keep optional helper referenced.
void optionalString;

