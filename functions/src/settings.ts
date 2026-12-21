import { db } from './firebase';
import {
  DEFAULT_BOOKING_SETTINGS,
  DEFAULT_GENERAL_SETTINGS,
  DEFAULT_NOTIFICATION_SETTINGS,
  DEFAULT_PERMISSION_SETTINGS,
  type BookingSettings,
  type GeneralSettings,
  type NotificationSettings,
  type PermissionSettings,
} from './config';

async function readSection<T extends object>(section: string, defaults: T): Promise<T> {
  const snap = await db.collection('systemSettings').doc(section).get();
  if (!snap.exists) return { ...defaults };
  const data = snap.data() as Partial<T> & Record<string, unknown>;
  const merged = { ...defaults } as Record<string, unknown>;
  for (const key of Object.keys(defaults)) {
    const value = data[key];
    if (value !== undefined && value !== null) merged[key] = value;
  }
  return merged as T;
}

export const getBookingSettings = () => readSection<BookingSettings>('booking', DEFAULT_BOOKING_SETTINGS);
export const getGeneralSettings = () => readSection<GeneralSettings>('general', DEFAULT_GENERAL_SETTINGS);
export const getNotificationSettings = () =>
  readSection<NotificationSettings>('notifications', DEFAULT_NOTIFICATION_SETTINGS);
export const getPermissionSettings = () =>
  readSection<PermissionSettings>('permissions', DEFAULT_PERMISSION_SETTINGS);
