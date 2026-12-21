import { db, Timestamp } from './firebase';
import type { EmailPayload, NotificationDoc } from './types';

export type NotificationType =
  | 'account_welcome'
  | 'booking_submitted'
  | 'booking_under_review'
  | 'booking_approved'
  | 'booking_rejected'
  | 'booking_expired'
  | 'booking_cancelled'
  | 'letter_ready'
  | 'allocation_updated'
  | 'allocation_revoked'
  | 'slot_lock_expired'
  | 'document_shared'
  | 'account_updated';

const APP_BASE_URL = (process.env.APP_BASE_URL || 'https://blockmyparking-3b98a.web.app').replace(/\/$/, '');

export function appLink(path: string): string {
  return `${APP_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Minimal, email-client-safe HTML wrapper for BMP transactional emails. */
export function renderEmailHtml(opts: {
  heading: string;
  lines: string[];
  ctaLabel?: string;
  ctaPath?: string;
  footnote?: string;
}): string {
  const brand = '#E11D48';
  const ink = '#0F172A';
  const body = opts.lines
    .map(
      (line) =>
        `<p style="margin:0 0 12px;font-size:15px;line-height:1.6;color:#334155;">${escapeHtml(line).replace(/\n/g, '<br/>')}</p>`,
    )
    .join('');
  const cta =
    opts.ctaLabel && opts.ctaPath
      ? `<p style="margin:22px 0 6px;"><a href="${escapeHtml(appLink(opts.ctaPath))}" style="display:inline-block;background:${brand};color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:12px 22px;border-radius:10px;">${escapeHtml(opts.ctaLabel)}</a></p>`
      : '';
  const footnote = opts.footnote
    ? `<p style="margin:18px 0 0;font-size:12px;line-height:1.6;color:#94A3B8;">${escapeHtml(opts.footnote)}</p>`
    : '';
  return `<!doctype html><html><body style="margin:0;padding:0;background:#F6F5F1;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F6F5F1;padding:28px 12px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #E7E5DF;">
        <tr><td style="background:${ink};padding:20px 28px;">
          <span style="display:inline-block;width:10px;height:10px;background:${brand};border-radius:3px;margin-right:8px;"></span>
          <span style="color:#ffffff;font-size:17px;font-weight:700;letter-spacing:0.02em;">BMP</span>
          <span style="color:#94A3B8;font-size:12px;margin-left:8px;">Block My Parking</span>
        </td></tr>
        <tr><td style="padding:28px 28px 8px;">
          <h1 style="margin:0 0 16px;font-size:20px;line-height:1.3;color:${ink};">${escapeHtml(opts.heading)}</h1>
          ${body}
          ${cta}
          ${footnote}
        </td></tr>
        <tr><td style="padding:18px 28px 24px;">
          <div style="border-top:1px solid #E7E5DF;padding-top:14px;font-size:12px;color:#94A3B8;line-height:1.6;">
            This is an automated message from BMP — Block My Parking. Please do not reply to this email.
          </div>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
}

export interface EmailContent {
  subject: string;
  heading: string;
  lines: string[];
  ctaLabel?: string;
  ctaPath?: string;
  footnote?: string;
}

export interface NewNotification {
  userId: string;
  type: NotificationType;
  title: string;
  message: string;
  bookingId?: string | null;
  documentId?: string | null;
  slotId?: string | null;
  parkingNumber?: string | null;
  /** Builds the email payload. Omit (or pass emailEnabled=false) for in-app only. */
  email?: EmailContent | null;
  emailTo?: string | null;
}

/**
 * Builds a notification document. When an email payload is supplied it is
 * queued (`status: 'pending'`) and delivered asynchronously by the
 * `onNotificationCreated` trigger, which then updates delivery status.
 */
export function buildNotification(input: NewNotification, now: Timestamp = Timestamp.now()): NotificationDoc & { id?: string } {
  let email: EmailPayload | null = null;
  if (input.email && input.emailTo) {
    const { subject, heading, lines, ctaLabel, ctaPath, footnote } = input.email;
    const textParts = [heading, '', ...lines];
    if (ctaLabel && ctaPath) textParts.push('', `${ctaLabel}: ${appLink(ctaPath)}`);
    if (footnote) textParts.push('', footnote);
    textParts.push('', '— BMP — Block My Parking (automated message)');
    email = {
      to: input.emailTo,
      subject,
      html: renderEmailHtml({ heading, lines, ctaLabel, ctaPath, footnote }),
      text: textParts.join('\n'),
      status: 'pending',
      provider: null,
      sentAt: null,
      error: null,
    };
  }
  return {
    id: db.collection('notifications').doc().id,
    userId: input.userId,
    type: input.type,
    title: input.title,
    message: input.message,
    bookingId: input.bookingId ?? null,
    documentId: input.documentId ?? null,
    slotId: input.slotId ?? null,
    parkingNumber: input.parkingNumber ?? null,
    read: false,
    readAt: null,
    createdAt: now,
    email,
  };
}
