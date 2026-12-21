import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { logger } from 'firebase-functions';
import { REGION } from './config';
import { Timestamp } from './firebase';
import { deliverEmail, type SendResult } from './mail';
import type { NotificationDoc } from './types';

/**
 * Firestore trigger: delivers the queued email attached to a notification and
 * records delivery status. Failures never throw, so the trigger does not
 * retry-loop; the in-app notification is always preserved.
 */
export const onNotificationCreated = onDocumentCreated(
  { document: 'notifications/{notificationId}', region: REGION, retry: false },
  async (event) => {
    const snapshot = event.data;
    if (!snapshot) return;
    const data = snapshot.data() as NotificationDoc;
    const email = data.email;
    if (!email || email.status !== 'pending') return;

    let result: SendResult;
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

    const update = {
      'email.status': result.ok ? 'sent' : 'failed',
      'email.provider': result.provider,
      'email.sentAt': result.ok ? Timestamp.now() : null,
      'email.error': result.ok ? null : (result.error ?? 'Delivery failed').slice(0, 500),
    };
    await snapshot.ref.update(update).catch((err) => {
      logger.error('[email] failed to record delivery status', err);
    });
    if (!result.ok) {
      logger.warn('[email] delivery failed', { notificationId: event.params.notificationId, error: result.error });
    }
  },
);
