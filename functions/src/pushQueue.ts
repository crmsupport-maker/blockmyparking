import { db, Timestamp } from './firebase';
import { pushDeliveryConfigured, VAPID_PRIVATE_KEY_ENV, VAPID_PUBLIC_KEY_ENV } from './config';
import { buildPushMessage, classifyPushFailure } from './webPush';
import { buildPushRequest, type PushKeys, type PushRequest } from './webPushSender';
import type { NotificationDoc, UserDoc } from './types';

/**
 * Web push delivery.
 *
 * Notifications carry `pushState: 'pending'` (set by buildNotification). This
 * module drains them: it honours each resident's notification categories,
 * sends an encrypted, redacted message to every registered device, and applies
 * the delivery policy from webPush.ts (drop dead subscriptions, disable
 * permanently invalid ones, retry transient failures a bounded number of
 * times). Without VAPID keys everything is marked skipped and email/in-app
 * notifications carry on unchanged.
 */

const SUBSCRIPTIONS = 'pushSubscriptions';
const MAX_ATTEMPTS = 3;
const MAX_SUBSCRIPTIONS = 20;

interface PushSubscriptionData {
  endpoint: string;
  keys: PushKeys;
  disabled?: boolean;
  failureCount?: number;
}

export type PushCategory = 'bookingUpdates' | 'documentReady' | 'expiryReminders';

/** Maps a notification type onto the resident's preference categories. */
export function pushCategoryFor(type: string): PushCategory {
  if (type === 'letter_ready' || type === 'document_shared') return 'documentReady';
  if (type === 'booking_expired' || type === 'slot_lock_expired') return 'expiryReminders';
  return 'bookingUpdates';
}

function vapidConfig(): { subject: string; publicKey: string; privateKey: string } | null {
  const publicKey = process.env[VAPID_PUBLIC_KEY_ENV];
  const privateKey = process.env[VAPID_PRIVATE_KEY_ENV];
  if (!publicKey || !privateKey) return null;
  return { subject: process.env.VAPID_SUBJECT ?? 'mailto:crmsupport@ratnacorp.com', publicKey, privateKey };
}

async function sendPushRequest(request: PushRequest): Promise<{ ok: boolean; statusCode?: number; error?: string }> {
  try {
    const response = await fetch(request.endpoint, { method: 'POST', headers: request.headers, body: request.body });
    if (response.ok) return { ok: true, statusCode: response.status };
    return { ok: false, statusCode: response.status, error: `HTTP ${response.status}` };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Network error' };
  }
}

async function mark(
  notificationId: string,
  state: 'sent' | 'skipped' | 'failed' | 'pending',
  summary: string,
  extra: Record<string, unknown> = {},
): Promise<void> {
  const ref = db.collection('notifications').doc(notificationId);
  const snap = await ref.get();
  const attempts = ((snap.data()?.pushAttempts as number | undefined) ?? 0) + 1;
  await ref.set(
    { pushState: state, pushAttempts: attempts, pushUpdatedAt: Timestamp.now(), pushSummary: summary, ...extra },
    { merge: true },
  );
}

export interface PushOutcome {
  sent: number;
  removed: number;
  disabled: number;
  retried: number;
  state: 'sent' | 'skipped' | 'failed' | 'pending';
}

const EMPTY: PushOutcome = { sent: 0, removed: 0, disabled: 0, retried: 0, state: 'skipped' };

/** Delivers one notification's push messages. Never throws for delivery errors. */
export async function deliverNotificationPush(notificationId: string): Promise<PushOutcome> {
  if (!pushDeliveryConfigured() || !vapidConfig()) {
    await mark(notificationId, 'skipped', 'Web push is not configured on this deployment.');
    return EMPTY;
  }
  const snap = await db.collection('notifications').doc(notificationId).get();
  if (!snap.exists) return EMPTY;
  const notification = snap.data() as NotificationDoc;
  if ((snap.data()?.pushState as string | undefined) !== 'pending') return EMPTY;

  const userSnap = await db.collection('users').doc(notification.userId).get();
  const prefs = (userSnap.data() as UserDoc | undefined)?.notificationPrefs;
  const category = pushCategoryFor(notification.type);
  if (prefs && prefs[category] === false) {
    await mark(notificationId, 'skipped', `Resident turned off ${category} notifications.`);
    return EMPTY;
  }

  const subscriptions = await db.collection(SUBSCRIPTIONS).where('userId', '==', notification.userId).limit(MAX_SUBSCRIPTIONS).get();
  if (subscriptions.empty) {
    await mark(notificationId, 'skipped', 'No registered devices.');
    return EMPTY;
  }

  const message = buildPushMessage({
    type: notification.type,
    title: notification.title,
    body: notification.message,
    url: notification.bookingId ? `/portal/bookings/${notification.bookingId}` : '/portal',
    eventId: notificationId,
  });
  const payload = Buffer.from(JSON.stringify(message));
  const vapid = vapidConfig()!;
  const outcome: PushOutcome = { sent: 0, removed: 0, disabled: 0, retried: 0, state: 'skipped' };

  for (const doc of subscriptions.docs) {
    const data = doc.data() as PushSubscriptionData;
    if (data.disabled) continue;
    let request: PushRequest;
    try {
      request = buildPushRequest({ endpoint: data.endpoint, keys: data.keys, payload, vapid });
    } catch {
      // Unusable key material can never succeed: drop it.
      outcome.removed += 1;
      await doc.ref.delete();
      continue;
    }
    const result = await sendPushRequest(request);
    if (result.ok) {
      outcome.sent += 1;
      await doc.ref.set({ lastSuccessAt: Timestamp.now(), failureCount: 0 }, { merge: true });
      continue;
    }
    const action = classifyPushFailure(result.statusCode ?? 0);
    const failureCount = (data.failureCount ?? 0) + 1;
    if (action === 'remove') {
      outcome.removed += 1;
      await doc.ref.delete();
    } else if (action === 'disable') {
      outcome.disabled += 1;
      await doc.ref.set({ disabled: true, lastFailureAt: Timestamp.now(), lastStatusCode: result.statusCode ?? 0 }, { merge: true });
    } else {
      outcome.retried += 1;
      await doc.ref.set({ lastFailureAt: Timestamp.now(), lastStatusCode: result.statusCode ?? 0, failureCount }, { merge: true });
    }
  }

  if (outcome.sent > 0) {
    outcome.state = 'sent';
    await mark(notificationId, 'sent', `Sent to ${outcome.sent} device${outcome.sent === 1 ? '' : 's'}.`);
  } else if (outcome.retried > 0) {
    const attempts = ((snap.data()?.pushAttempts as number | undefined) ?? 0) + 1;
    outcome.state = attempts >= MAX_ATTEMPTS ? 'failed' : 'pending';
    await mark(notificationId, outcome.state, outcome.state === 'failed' ? 'Delivery failed after retries.' : 'Transient failure; will retry.');
  } else {
    outcome.state = 'failed';
    await mark(notificationId, 'failed', 'No device could receive this notification.');
  }
  return outcome;
}

export interface PushDrainSummary {
  sent: number;
  skipped: number;
  failed: number;
}

/** Drains pending push notifications (Vercel has no Firestore triggers). */
export async function processPendingPushes(limit = 3): Promise<PushDrainSummary> {
  const summary: PushDrainSummary = { sent: 0, skipped: 0, failed: 0 };
  if (!pushDeliveryConfigured()) return summary;
  const snap = await db.collection('notifications').where('pushState', '==', 'pending').orderBy('createdAt', 'asc').limit(limit).get();
  for (const doc of snap.docs) {
    const outcome = await deliverNotificationPush(doc.id).catch(() => null);
    if (!outcome) continue;
    if (outcome.state === 'sent') summary.sent += 1;
    else if (outcome.state === 'skipped') summary.skipped += 1;
    else if (outcome.state === 'failed') summary.failed += 1;
    // 'pending' means a transient failure was recorded for a later retry.
  }
  return summary;
}
