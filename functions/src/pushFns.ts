import { pushDeliveryConfigured, REGION } from './config';
import { db, Timestamp } from './firebase';
import { defineCallable } from './https';
import { requireViewer } from './guards';
import { asRecord, requireString } from './validate';
import { badRequest, notFound } from './errors';
import { subscriptionId, validatePushSubscription } from './webPush';

/**
 * Web push subscription management.
 *
 * Subscriptions are validated (shape, base64url keys, https endpoint) and
 * stored per device under a hash of the endpoint, so re-subscribing from the
 * same browser is idempotent. Delivery itself is deployment infrastructure
 * (VAPID keys + a sender); storing a subscription never implies delivery.
 */

const COLLECTION = 'pushSubscriptions';

function endpointOf(raw: unknown): string {
  return requireString(raw, 'Subscription endpoint', { max: 500, pattern: /^https:\/\/[^\s]+$/, patternMessage: 'Subscription endpoint is invalid.' });
}

export const savePushSubscription = defineCallable<
  { subscription: unknown },
  { subscriptionId: string; deliveryConfigured: boolean; message: string }
>({ region: REGION }, async (request) => {
  const actor = await requireViewer(request);
  const payload = asRecord(request.data);
  const subscription = validatePushSubscription(payload.subscription);
  if (!subscription) throw badRequest('This browser notification subscription is not valid.');

  const id = subscriptionId(subscription.endpoint);
  const now = Timestamp.now();
  const userAgent = String(request.rawRequest.headers['user-agent'] ?? '').slice(0, 200);
  await db
    .collection(COLLECTION)
    .doc(id)
    .set(
      {
        id,
        userId: actor.uid,
        endpoint: subscription.endpoint,
        keys: subscription.keys,
        userAgent,
        createdAt: now,
        updatedAt: now,
      },
      { merge: true },
    );

  const deliveryConfigured = pushDeliveryConfigured();
  return {
    subscriptionId: id,
    deliveryConfigured,
    message: deliveryConfigured
      ? 'This device is registered for notifications.'
      : 'This device is registered. Push delivery switches on when the deployment is configured.',
  };
});

const removePushSubscriptionHandler = defineCallable<
  { endpoint: string },
  { removed: boolean; message: string }
>({ region: REGION }, async (request) => {
  const actor = await requireViewer(request);
  const payload = asRecord(request.data);
  const endpoint = endpointOf(payload.endpoint);
  const ref = db.collection(COLLECTION).doc(subscriptionId(endpoint));
  const snap = await ref.get();
  if (!snap.exists) return { removed: false, message: 'This device was not registered.' };
  if (snap.data()?.userId !== actor.uid) throw notFound('This device was not registered.');
  await ref.delete();
  return { removed: true, message: 'This device will no longer receive notifications.' };
});

/** Current name; `deletePushSubscription` stays as an alias for older clients. */
export const removePushSubscription = removePushSubscriptionHandler;
export const deletePushSubscription = removePushSubscriptionHandler;
