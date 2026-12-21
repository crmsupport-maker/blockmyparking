import { useEffect, useState } from 'react';
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import type {
  AllSettings,
  AuditLogDoc,
  BookingSettings,
  ContactMessageDoc,
  GeneralSettings,
  NotificationSettings,
  PermissionSettings,
  SettingsSection,
} from '@/types';

// Mirrors functions/src/config.ts SETTINGS_DEFAULTS.
export const DEFAULT_SETTINGS: AllSettings = {
  booking: {
    lockDurationMinutes: 15,
    pendingExpiryHours: 48,
    maxActiveRequestsPerUser: 1,
    allowCustomerCancelPending: true,
    autoExpireEnabled: true,
  },
  general: {
    orgName: 'BMP — Block My Parking',
    supportEmail: 'support@blockmyparking.com',
    supportPhone: '+91 90000 00000',
    signatoryName: 'Authorised Signatory',
    signatoryTitle: 'Parking Allotment Officer',
    letterPrefix: 'BMP/AL',
    termsAndConditions:
      'This allotment is granted solely for parking a private vehicle belonging to the allottee and is not transferable without prior written approval.',
  },
  notifications: {
    emailProvider: 'console',
    emailFrom: 'notifications@blockmyparking.com',
    emailFromName: 'BMP — Block My Parking',
    notifyOnSubmit: true,
    notifyOnApprove: true,
    notifyOnReject: true,
    notifyOnLetter: true,
    notifyOnExpiry: true,
  },
  permissions: {
    editorCanManageInventory: true,
    editorCanReviewBookings: true,
    editorCanUploadDocuments: true,
    editorCanViewReports: true,
  },
};

function mergeSection<K extends SettingsSection>(section: K, data: Record<string, unknown> | undefined): AllSettings[K] {
  // Only keep the known schema keys. Server-written metadata such as
  // `updatedAt` (a Firestore Timestamp), `updatedBy` and `updatedByName` must
  // not leak into form state: settings forms diff their local copy against
  // this object, and Timestamp instances never compare equal to their
  // JSON-cloned copies, which would leave every form permanently "dirty".
  const defaults = DEFAULT_SETTINGS[section];
  const merged: Record<string, unknown> = { ...defaults };
  if (data) {
    for (const key of Object.keys(defaults)) {
      if (data[key] !== undefined && data[key] !== null) merged[key] = data[key];
    }
  }
  // `merged` is built from the section defaults plus schema-keyed values, so it
  // is structurally an AllSettings[K]; the generic index signature hides that.
  return merged as unknown as AllSettings[K];
}

/** Staff-facing: live system settings (Firestore `systemSettings/*`). */
export function useSettings(enabled: boolean) {
  const [settings, setSettings] = useState<AllSettings>(DEFAULT_SETTINGS);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) {
      setSettings(DEFAULT_SETTINGS);
      setLoaded(false);
      return undefined;
    }
    const unsub = onSnapshot(
      collection(db, 'systemSettings'),
      (snap) => {
        const next: AllSettings = {
          booking: { ...DEFAULT_SETTINGS.booking },
          general: { ...DEFAULT_SETTINGS.general },
          notifications: { ...DEFAULT_SETTINGS.notifications },
          permissions: { ...DEFAULT_SETTINGS.permissions },
        };
        for (const d of snap.docs) {
          if (d.id === 'booking') next.booking = mergeSection('booking', d.data()) as BookingSettings;
          if (d.id === 'general') next.general = mergeSection('general', d.data()) as GeneralSettings;
          if (d.id === 'notifications') next.notifications = mergeSection('notifications', d.data()) as NotificationSettings;
          if (d.id === 'permissions') next.permissions = mergeSection('permissions', d.data()) as PermissionSettings;
        }
        setSettings(next);
        setLoaded(true);
        setError(null);
      },
      (err) => {
        setError(err.message);
        setLoaded(true);
      },
    );
    return unsub;
  }, [enabled]);

  return { settings, loaded, error };
}

/** Admin + Developer: newest audit log entries (client-side filtering for views). */
export function useAuditLogs(enabled: boolean, max = 500) {
  const [logs, setLogs] = useState<AuditLogDoc[]>([]);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) {
      setLogs([]);
      setLoading(false);
      return undefined;
    }
    setLoading(true);
    const q = query(collection(db, 'auditLogs'), orderBy('createdAt', 'desc'), limit(max));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setLogs(snap.docs.map((d) => ({ ...(d.data() as AuditLogDoc), id: d.id })));
        setError(null);
        setLoading(false);
      },
      (err) => {
        setError(err.message);
        setLoading(false);
      },
    );
    return unsub;
  }, [enabled, max]);

  return { logs, loading, error };
}

/** Admin + Developer: contact enquiries from the landing page. */
export function useContactMessages(enabled: boolean) {
  const [messages, setMessages] = useState<ContactMessageDoc[]>([]);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) {
      setMessages([]);
      setLoading(false);
      return undefined;
    }
    setLoading(true);
    const q = query(collection(db, 'contactMessages'), orderBy('createdAt', 'desc'), limit(300));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setMessages(snap.docs.map((d) => ({ ...(d.data() as ContactMessageDoc), id: d.id })));
        setError(null);
        setLoading(false);
      },
      (err) => {
        setError(err.message);
        setLoading(false);
      },
    );
    return unsub;
  }, [enabled]);

  return { messages, loading, error };
}
