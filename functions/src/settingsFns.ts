import {
  EMAIL_PROVIDERS,
  REGION,
  SETTINGS_DEFAULTS,
  type BookingSettings,
  type GeneralSettings,
  type NotificationSettings,
  type PermissionSettings,
} from './config';
import { db, Timestamp } from './firebase';
import { defineCallable } from './https';
import { getActor, requestContext, type Actor } from './guards';
import { buildAuditEntry, newAuditRef } from './audit';
import { getBookingSettings } from './settings';
import {
  asRecord,
  normalizeEmail,
  optionalString,
  requireBoolean,
  requireEnum,
  requireNumber,
  requireString,
} from './validate';
import { badRequest, permissionDenied } from './errors';

type SettingsSection = 'general' | 'booking' | 'notifications' | 'permissions';

const SECTIONS = ['general', 'booking', 'notifications', 'permissions'] as const;

const SECTION_LABELS: Record<SettingsSection, string> = {
  general: 'Society & letter details',
  booking: 'Booking & hold rules',
  notifications: 'Notifications & email delivery',
  permissions: 'Editor permissions',
};

/** Fields an Admin (not Developer) may change in the booking section. */
const ADMIN_BOOKING_FIELDS = ['pendingExpiryHours', 'allowCustomerCancelPending'] as const;

function parseGeneral(input: Record<string, unknown>): GeneralSettings {
  const defaults = SETTINGS_DEFAULTS.general;
  return {
    orgName: requireString(input.orgName ?? defaults.orgName, 'Organisation name', { min: 2, max: 80 }),
    supportEmail: normalizeEmail(input.supportEmail ?? defaults.supportEmail, 'Support email'),
    supportPhone: optionalString(input.supportPhone ?? '', 'Support phone', { max: 24 }),
    signatoryName: requireString(input.signatoryName ?? defaults.signatoryName, 'Signatory name', {
      min: 2,
      max: 80,
    }),
    signatoryTitle: requireString(input.signatoryTitle ?? defaults.signatoryTitle, 'Signatory title', {
      min: 2,
      max: 80,
    }),
    letterPrefix: requireString(input.letterPrefix ?? defaults.letterPrefix, 'Letter reference prefix', {
      min: 2,
      max: 24,
      pattern: /^[A-Z0-9][A-Z0-9/_-]{1,23}$/,
      patternMessage:
        'Letter prefix may only contain uppercase letters, numbers, slashes, hyphens or underscores (2–24 characters).',
    }),
    termsAndConditions: requireString(input.termsAndConditions ?? defaults.termsAndConditions, 'Terms & conditions', {
      min: 20,
      max: 4000,
    }),
  };
}

function parseNotifications(input: Record<string, unknown>): NotificationSettings {
  const defaults = SETTINGS_DEFAULTS.notifications;
  const provider = requireEnum(input.emailProvider ?? defaults.emailProvider, 'Email provider', EMAIL_PROVIDERS);
  return {
    emailProvider: provider,
    emailFrom: normalizeEmail(input.emailFrom ?? defaults.emailFrom, 'Sender email'),
    emailFromName: requireString(input.emailFromName ?? defaults.emailFromName, 'Sender name', { min: 2, max: 80 }),
    notifyOnSubmit: requireBoolean(input.notifyOnSubmit ?? defaults.notifyOnSubmit, 'Notify on submit'),
    notifyOnApprove: requireBoolean(input.notifyOnApprove ?? defaults.notifyOnApprove, 'Notify on approval'),
    notifyOnReject: requireBoolean(input.notifyOnReject ?? defaults.notifyOnReject, 'Notify on rejection'),
    notifyOnLetter: requireBoolean(input.notifyOnLetter ?? defaults.notifyOnLetter, 'Notify when letter ready'),
    notifyOnExpiry: requireBoolean(input.notifyOnExpiry ?? defaults.notifyOnExpiry, 'Notify on expiry'),
  };
}

function parseBooking(input: Record<string, unknown>): BookingSettings {
  const defaults = SETTINGS_DEFAULTS.booking;
  return {
    lockDurationMinutes: requireNumber(input.lockDurationMinutes ?? defaults.lockDurationMinutes, 'Hold duration', {
      min: 1,
      max: 60,
      integer: true,
    }),
    pendingExpiryHours: requireNumber(input.pendingExpiryHours ?? defaults.pendingExpiryHours, 'Pending request expiry', {
      min: 1,
      max: 168,
      integer: true,
    }),
    maxActiveRequestsPerUser: requireNumber(
      input.maxActiveRequestsPerUser ?? defaults.maxActiveRequestsPerUser,
      'Max active requests per customer',
      { min: 1, max: 5, integer: true },
    ),
    allowCustomerCancelPending: requireBoolean(
      input.allowCustomerCancelPending ?? defaults.allowCustomerCancelPending,
      'Allow customer cancellation',
    ),
    autoExpireEnabled: requireBoolean(input.autoExpireEnabled ?? defaults.autoExpireEnabled, 'Automatic expiry'),
  };
}

function parsePermissions(input: Record<string, unknown>): PermissionSettings {
  const defaults = SETTINGS_DEFAULTS.permissions;
  return {
    editorCanManageInventory: requireBoolean(
      input.editorCanManageInventory ?? defaults.editorCanManageInventory,
      'Editor inventory access',
    ),
    editorCanReviewBookings: requireBoolean(
      input.editorCanReviewBookings ?? defaults.editorCanReviewBookings,
      'Editor booking review access',
    ),
    editorCanUploadDocuments: requireBoolean(
      input.editorCanUploadDocuments ?? defaults.editorCanUploadDocuments,
      'Editor document upload access',
    ),
    editorCanViewReports: requireBoolean(
      input.editorCanViewReports ?? defaults.editorCanViewReports,
      'Editor reports access',
    ),
  };
}

function describeChanges(before: Record<string, unknown>, after: Record<string, unknown>): Record<string, { from: unknown; to: unknown }> {
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const key of Object.keys(after)) {
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) {
      changes[key] = { from: before[key] ?? null, to: after[key] };
    }
  }
  return changes;
}

async function loadSection<T extends object>(section: SettingsSection, defaults: T): Promise<T> {
  const snap = await db.collection('systemSettings').doc(section).get();
  if (!snap.exists) return { ...defaults };
  return { ...defaults, ...(snap.data() as Partial<T>) };
}

export const saveSystemSettings = defineCallable<
  { section: SettingsSection; values: Record<string, unknown> },
  { section: SettingsSection; message: string; values: Record<string, unknown> }
>({ region: REGION }, async (request) => {
  const actor: Actor = await getActor(request);
  const payload = asRecord(request.data);
  const section = requireEnum(payload.section, 'Settings section', SECTIONS);
  const input = asRecord(payload.values, 'Settings values');

  // ── Section-level RBAC ───────────────────────────────────────────────────
  if (section === 'general' && !['admin', 'developer'].includes(actor.role)) {
    throw permissionDenied('Only Admins and Developers can change society and letter settings.');
  }
  if (section === 'notifications' && !['admin', 'developer'].includes(actor.role)) {
    throw permissionDenied('Only Admins and Developers can change notification settings.');
  }
  if (section === 'permissions' && actor.role !== 'developer') {
    throw permissionDenied('Only a Developer can change Editor permissions.');
  }
  if (section === 'booking' && !['admin', 'developer'].includes(actor.role)) {
    throw permissionDenied('Only Admins and Developers can change booking rules.');
  }

  const defaults = SETTINGS_DEFAULTS[section];
  const before = (await loadSection(section, defaults)) as unknown as Record<string, unknown>;

  let parsed: Record<string, unknown>;
  if (section === 'general') parsed = parseGeneral(input) as unknown as Record<string, unknown>;
  else if (section === 'notifications') parsed = parseNotifications(input) as unknown as Record<string, unknown>;
  else if (section === 'booking') parsed = parseBooking(input) as unknown as Record<string, unknown>;
  else parsed = parsePermissions(input) as unknown as Record<string, unknown>;

  const changes = describeChanges(before, parsed);

  // Admins have a limited slice of the booking rules; everything else in that
  // section (hold duration, max active requests, auto-expiry) is Developer-only.
  if (section === 'booking' && actor.role === 'admin') {
    const restricted = Object.keys(changes).filter(
      (key) => !(ADMIN_BOOKING_FIELDS as readonly string[]).includes(key),
    );
    if (restricted.length > 0) {
      throw permissionDenied(
        'Admins may only change the pending request expiry and customer cancellation rules. Hold duration, request limits and automatic expiry can only be changed by a Developer.',
      );
    }
  }

  if (Object.keys(changes).length === 0) {
    return { section, values: parsed, message: 'No changes to save.' };
  }

  const now = Timestamp.now();
  const auditRef = newAuditRef();
  const batch = db.batch();
  batch.set(
    db.collection('systemSettings').doc(section),
    { ...parsed, updatedAt: now, updatedBy: actor.uid, updatedByName: actor.name },
    { merge: true },
  );
  batch.set(
    auditRef,
    buildAuditEntry({
      actor,
      action: `settings.${section}_updated`,
      entityType: 'systemSettings',
      entityId: section,
      summary: `Updated ${SECTION_LABELS[section]}: ${Object.keys(changes).join(', ')}`,
      metadata: { section, changedFields: Object.keys(changes), changes },
      request: requestContext(request),
    }),
  );
  await batch.commit();

  return {
    section,
    values: parsed,
    message: `${SECTION_LABELS[section]} saved successfully.`,
  };
});

// Keep helper referenced for future field validators.
void badRequest;
void getBookingSettings;
