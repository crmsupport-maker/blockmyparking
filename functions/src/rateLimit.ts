import { db, Timestamp } from './firebase';
import { resourceExhausted } from './errors';

/**
 * Lightweight sliding-window rate limiter backed by Firestore.
 * Bucket docs live in the server-only `rateLimits` collection
 * (clients have no read/write access per security rules).
 */
export async function consumeRateLimit(
  key: string,
  action: string,
  limit: number,
  windowSeconds: number,
): Promise<void> {
  const safeKey = `${key}_${action}`.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 200);
  const ref = db.collection('rateLimits').doc(safeKey);
  const windowMs = windowSeconds * 1000;

  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const now = Date.now();
    const data = snap.exists ? snap.data() : undefined;
    const windowStart: number = typeof data?.windowStart === 'number' ? data.windowStart : 0;
    const count: number = typeof data?.count === 'number' ? data.count : 0;

    if (!data || now - windowStart >= windowMs) {
      tx.set(ref, { count: 1, windowStart: now, updatedAt: Timestamp.fromMillis(now) });
      return;
    }
    if (count >= limit) {
      const retryAfter = Math.ceil((windowMs - (now - windowStart)) / 1000);
      throw resourceExhausted(
        `Too many attempts. Please try again in ${Math.max(1, Math.ceil(retryAfter / 60))} minute(s).`,
      );
    }
    tx.update(ref, { count: count + 1, updatedAt: Timestamp.fromMillis(now) });
  });
}
