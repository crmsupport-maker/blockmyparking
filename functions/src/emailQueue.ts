import { db, Timestamp } from './firebase';
import { deliverEmail } from './mail';
import type { NotificationDoc } from './types';

/**
 * Delivers queued notification emails inline.
 *
 * On Firebase the `onNotificationCreated` trigger handles this. On the
 * Vercel-hosted backend there are no Firestore triggers, so the callable
 * dispatcher and the cron endpoint drain the queue instead.
 */
export async function processPendingEmails(limit = 10): Promise<{ sent: number; failed: number }> {
  const snap = await db
    .collection('notifications')
    .where('email.status', '==', 'pending')
    .limit(limit)
    .get();

  let sent = 0;
  let failed = 0;
  for (const doc of snap.docs) {
    const data = doc.data() as NotificationDoc;
    const email = data.email;
    if (!email || email.status !== 'pending') continue;

    let result;
    try {
      result = await deliverEmail({
        to: email.to,
        subject: email.subject,
        html: email.html,
        text: email.text,
      });
    } catch (error) {
      result = {
        ok: false,
        provider: 'unknown',
        error: error instanceof Error ? error.message : 'Unexpected email delivery error',
      };
    }

    await doc.ref
      .update({
        'email.status': result.ok ? 'sent' : 'failed',
        'email.provider': result.provider,
        'email.sentAt': result.ok ? Timestamp.now() : null,
        'email.error': result.ok ? null : (result.error ?? 'Delivery failed').slice(0, 500),
      })
      .catch(() => undefined);
    if (result.ok) sent += 1;
    else failed += 1;
  }
  return { sent, failed };
}
