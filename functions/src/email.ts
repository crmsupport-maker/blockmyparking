import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { logger } from 'firebase-functions';
import { REGION } from './config';
import { deliverNotificationEmail } from './emailQueue';
import { deliverNotificationPush } from './pushQueue';
import { SMTP_PASS_SECRET } from './mail';

/**
 * Firestore trigger (Firebase backend): delivers the queued email attached to
 * a notification. Claiming and retry bookkeeping live in emailQueue.ts;
 * failures never throw, so the in-app notification is always preserved.
 *
 * On the Vercel backend the same delivery function is drained inline after
 * each callable and by the maintenance cron (no Firestore triggers there).
 */
export const onNotificationCreated = onDocumentCreated(
  { document: 'notifications/{notificationId}', region: REGION, retry: false, secrets: [SMTP_PASS_SECRET] },
  async (event) => {
    const snapshot = event.data;
    if (!snapshot) return;
    await deliverNotificationEmail(snapshot.ref).catch((error) => {
      logger.error('[email] delivery failed', { notificationId: event.params.notificationId, error });
    });
    // Device notifications are best-effort and never affect the in-app record.
    await deliverNotificationPush(event.params.notificationId).catch((error) => {
      logger.error('[push] delivery failed', { notificationId: event.params.notificationId, error });
    });
  },
);
