import { REGION } from './config';
import { db, Timestamp } from './firebase';
import { defineCallable } from './https';
import { getActor } from './guards';
import { asRecord, requireBoolean, requireEnum } from './validate';

/**
 * Resident preference callables.
 *
 * Both write only the caller's own profile document and validate every value
 * against a fixed schema - clients still cannot write users/* directly
 * (Firestore rules deny it), so these callables are the only path.
 */

const LOCALES = ['en', 'hi', 'gu', 'mr'] as const;

export const saveMyLocale = defineCallable<{ locale: string }, { locale: string; message: string }>(
  { region: REGION },
  async (request) => {
    const actor = await getActor(request);
    const payload = asRecord(request.data);
    const locale = requireEnum(payload.locale, 'Language', LOCALES);
    await db.collection('users').doc(actor.uid).set({ locale, updatedAt: Timestamp.now() }, { merge: true });
    return { locale, message: 'Language preference saved.' };
  },
);

export interface NotificationPreferences {
  bookingUpdates: boolean;
  documentReady: boolean;
  expiryReminders: boolean;
}

export const saveNotificationPreferences = defineCallable<
  { preferences: unknown },
  { preferences: NotificationPreferences; message: string }
>({ region: REGION }, async (request) => {
  const actor = await getActor(request);
  const payload = asRecord(request.data);
  const raw = asRecord(payload.preferences, 'Notification preferences');
  const preferences: NotificationPreferences = {
    bookingUpdates: requireBoolean(raw.bookingUpdates, 'Booking update notifications'),
    documentReady: requireBoolean(raw.documentReady, 'Allotment letter notifications'),
    expiryReminders: requireBoolean(raw.expiryReminders, 'Expiry reminder notifications'),
  };
  await db.collection('users').doc(actor.uid).set({ notificationPrefs: preferences, updatedAt: Timestamp.now() }, { merge: true });
  return { preferences, message: 'Notification preferences saved.' };
});
