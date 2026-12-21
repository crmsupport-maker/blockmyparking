import type { DocumentReference } from 'firebase-admin/firestore';
import { db, Timestamp } from './firebase';
import { sendMail } from './mail';
import type { NotificationDoc } from './types';

/**
 * Durable notification-email delivery.
 *
 * Each attempt is claimed inside a Firestore transaction (status `sending`),
 * so concurrent drains or trigger retries can never send the same email
 * twice. Failures are recorded on the notification with an attempt count and
 * a backoff before the next retry. Nothing here throws into the booking
 * workflow - approval/rejection already committed before delivery starts.
 */

const MAX_ATTEMPTS = 3;
const CLAIM_TTL_MS = 5 * 60 * 1000;
const RETRY_DELAYS_MS = [60_000, 5 * 60_000];

interface ClaimedEmail {
  to: string;
  subject: string;
  html: string;
  text: string;
  attempts: number;
}

export type DeliveryOutcome = 'sent' | 'failed' | 'skipped';

async function claim(ref: DocumentReference): Promise<ClaimedEmail | null> {
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return null;
    const email = (snap.data() as NotificationDoc).email;
    if (!email) return null;

    const now = Date.now();
    const attempts = email.attempts ?? 0;
    const claimedAt = email.claimedAt?.toMillis?.() ?? 0;
    const nextRetryAt = email.nextRetryAt?.toMillis?.() ?? 0;
    const staleClaim = email.status === 'sending' && now - claimedAt > CLAIM_TTL_MS;
    const eligible =
      email.status === 'pending' ||
      staleClaim ||
      (email.status === 'failed' && attempts < MAX_ATTEMPTS && nextRetryAt <= now);
    if (!eligible) return null;

    const at = Timestamp.now();
    tx.update(ref, {
      'email.status': 'sending',
      'email.claimedAt': at,
      'email.lastAttemptAt': at,
      'email.attempts': attempts + 1,
    });
    return { to: email.to, subject: email.subject, html: email.html, text: email.text, attempts: attempts + 1 };
  });
}

export async function deliverNotificationEmail(ref: DocumentReference): Promise<DeliveryOutcome> {
  const claimed = await claim(ref);
  if (!claimed) return 'skipped';

  let result;
  try {
    result = await sendMail({
      to: claimed.to,
      subject: claimed.subject,
      html: claimed.html,
      text: claimed.text,
    });
  } catch (error) {
    result = {
      ok: false,
      provider: 'unknown',
      error: error instanceof Error ? error.message : 'Unexpected email delivery error',
    };
  }

  if (result.ok) {
    await ref
      .update({
        'email.status': 'sent',
        'email.provider': result.provider,
        'email.sentAt': Timestamp.now(),
        'email.error': null,
        'email.nextRetryAt': null,
        'email.claimedAt': null,
      })
      .catch(() => undefined);
    return 'sent';
  }

  const finalAttempt = claimed.attempts >= MAX_ATTEMPTS;
  const delay = RETRY_DELAYS_MS[Math.min(claimed.attempts - 1, RETRY_DELAYS_MS.length - 1)];
  await ref
    .update({
      'email.status': 'failed',
      'email.provider': result.provider,
      'email.error': (result.error ?? 'Delivery failed').slice(0, 500),
      'email.nextRetryAt': finalAttempt ? null : Timestamp.fromMillis(Date.now() + delay),
      'email.claimedAt': null,
    })
    .catch(() => undefined);
  return 'failed';
}

/**
 * Drains eligible queued emails. Called after each callable on the Vercel
 * backend and by the maintenance cron; the Firebase trigger delivers the
 * email that just got created immediately.
 */
export async function processPendingEmails(limit = 10): Promise<{ sent: number; failed: number }> {
  const snap = await db
    .collection('notifications')
    .where('email.status', 'in', ['pending', 'failed', 'sending'])
    .limit(limit * 3)
    .get();

  let sent = 0;
  let failed = 0;
  for (const doc of snap.docs) {
    if (sent + failed >= limit) break;
    const outcome = await deliverNotificationEmail(doc.ref).catch(() => 'skipped' as DeliveryOutcome);
    if (outcome === 'sent') sent += 1;
    else if (outcome === 'failed') failed += 1;
  }
  return { sent, failed };
}
