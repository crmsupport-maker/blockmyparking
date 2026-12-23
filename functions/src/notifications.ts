import { db, Timestamp } from './firebase';
import { brandShell } from './emailTemplates';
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

/** Email-client-safe HTML for BMP transactional emails (Ratna Corp. branding). */
export function renderEmailHtml(opts: {
  heading: string;
  lines: string[];
  ctaLabel?: string;
  ctaPath?: string;
  footnote?: string;
}): string {
  const [intro, ...rest] = opts.lines;
  return brandShell({
    preheader: opts.heading,
    heading: opts.heading,
    intro: intro ?? '',
    bodyHtml: rest
      .map(
        (line) =>
          `<p style="margin:12px 0 0;font-size:14px;line-height:1.7;color:#3F5F7D;">${escapeHtml(line).replace(/\n/g, '<br/>')}</p>`,
      )
      .join(''),
    ctaLabel: opts.ctaLabel,
    ctaUrl: opts.ctaPath ? appLink(opts.ctaPath) : undefined,
    note: opts.footnote,
  }).html;
}

export interface EmailContent {
  subject: string;
  heading?: string;
  lines?: string[];
  ctaLabel?: string;
  ctaPath?: string;
  footnote?: string;
  /** Pre-rendered branded template (takes precedence over heading/lines). */
  html?: string;
  text?: string;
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
    const { subject, heading, lines = [], ctaLabel, ctaPath, footnote, html, text } = input.email;
    const resolvedHeading = heading ?? subject;
    const textParts = [resolvedHeading, '', ...lines];
    if (ctaLabel && ctaPath) textParts.push('', `${ctaLabel}: ${appLink(ctaPath)}`);
    if (footnote) textParts.push('', footnote);
    textParts.push('', '— BMP — Block My Parking · Ratna Corp. (automated message)');
    email = {
      to: input.emailTo,
      subject,
      html: html ?? renderEmailHtml({ heading: resolvedHeading, lines, ctaLabel, ctaPath, footnote }),
      text: text ?? textParts.join('\n'),
      status: 'pending',
      provider: null,
      sentAt: null,
      error: null,
      attempts: 0,
      lastAttemptAt: null,
      claimedAt: null,
      nextRetryAt: null,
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
    // Drained by pushQueue.ts (device notifications); 'pending' until then.
    pushState: 'pending',
    pushAttempts: 0,
  };
}
