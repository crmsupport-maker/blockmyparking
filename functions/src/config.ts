/**
 * Central configuration & defaults for BMP Cloud Functions.
 * REGION comes from the environment (FUNCTIONS_REGION, or VITE_FUNCTIONS_REGION
 * on the shared runtime) and must stay in sync with the frontend.
 */
const configuredRegion = process.env.FUNCTIONS_REGION || process.env.VITE_FUNCTIONS_REGION;
if (!configuredRegion) {
  throw new Error('FUNCTIONS_REGION must be configured (for example asia-south1).');
}
export const REGION = configuredRegion;

export const ROLES = ['viewer', 'editor', 'admin', 'developer'] as const;
export type Role = (typeof ROLES)[number];

export const SLOT_TYPES = [
  'standard',
  'compact',
  'suv',
  'ev',
  'accessible',
  'two_wheeler',
  'visitor',
] as const;
export type SlotType = (typeof SLOT_TYPES)[number];

export const SLOT_TYPE_LABELS: Record<SlotType, string> = {
  standard: 'Standard Car',
  compact: 'Compact Car',
  suv: 'SUV / Large Car',
  ev: 'EV Charging',
  accessible: 'Accessible',
  two_wheeler: 'Two Wheeler',
  visitor: 'Visitor',
};

export const SLOT_STATUSES = [
  'available',
  'locked',
  'pending',
  'approved',
  'allocated',
  'occupied',
  'reserved',
  'unavailable',
] as const;
export type SlotStatus = (typeof SLOT_STATUSES)[number];

export const BOOKING_STATUSES = [
  'submitted',
  'pending_review',
  'approved',
  'rejected',
  'expired',
  'cancelled',
  'allocated',
  'occupied',
] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export const PENDING_BOOKING_STATUSES: BookingStatus[] = ['submitted', 'pending_review'];
export const ALLOCATED_BOOKING_STATUSES: BookingStatus[] = ['approved', 'allocated', 'occupied'];

export const MAX_IMPORT_ROWS = 2000;
export const MAX_UPLOAD_BYTES = 3 * 1024 * 1024; // 3 MB
export const MAX_LAYOUT_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB
export const MAX_3D_MODEL_BYTES = 3 * 1024 * 1024; // 3 MB (Vercel request/response limit)
export const ALLOWED_UPLOAD_MIME = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
export const ALLOWED_LAYOUT_IMAGE_MIME = ['image/jpeg', 'image/png', 'image/webp'];

export const EMAIL_PROVIDERS = ['console', 'resend', 'sendgrid'] as const;
export type EmailProvider = (typeof EMAIL_PROVIDERS)[number];

// ── Web push (VAPID) ────────────────────────────────────────────────────────
// Only the variable *names* live here; key material is set in the deployment
// environment and is never committed.
export const VAPID_PUBLIC_KEY_ENV = 'VAPID_PUBLIC_KEY';
export const VAPID_PRIVATE_KEY_ENV = 'VAPID_PRIVATE_KEY';

/** Whether this deployment has the VAPID key pair needed to deliver pushes. */
export function pushDeliveryConfigured(): boolean {
  return Boolean(process.env[VAPID_PUBLIC_KEY_ENV] && process.env[VAPID_PRIVATE_KEY_ENV]);
}

// ── System settings ─────────────────────────────────────────────────────────

export interface BookingSettings {
  lockDurationMinutes: number;
  pendingExpiryHours: number;
  maxActiveRequestsPerUser: number;
  allowCustomerCancelPending: boolean;
  autoExpireEnabled: boolean;
}

export interface GeneralSettings {
  orgName: string;
  supportEmail: string;
  supportPhone: string;
  signatoryName: string;
  signatoryTitle: string;
  letterPrefix: string;
  termsAndConditions: string;
}

export interface NotificationSettings {
  emailProvider: EmailProvider;
  emailFrom: string;
  emailFromName: string;
  notifyOnSubmit: boolean;
  notifyOnApprove: boolean;
  notifyOnReject: boolean;
  notifyOnLetter: boolean;
  notifyOnExpiry: boolean;
}

export interface PermissionSettings {
  editorCanManageInventory: boolean;
  editorCanReviewBookings: boolean;
  editorCanUploadDocuments: boolean;
  editorCanViewReports: boolean;
}

export const DEFAULT_BOOKING_SETTINGS: BookingSettings = {
  lockDurationMinutes: 15,
  pendingExpiryHours: 48,
  maxActiveRequestsPerUser: 1,
  allowCustomerCancelPending: true,
  autoExpireEnabled: true,
};

export const DEFAULT_GENERAL_SETTINGS: GeneralSettings = {
  orgName: 'BMP — Block My Parking',
  supportEmail: 'crmsupport@ratnacorp.com',
  supportPhone: '+91 90169 61474',
  signatoryName: 'Authorised Signatory',
  signatoryTitle: 'Parking Allotment Officer',
  letterPrefix: 'BMP/AL',
  termsAndConditions: [
    '1. This allotment is granted solely for parking a private vehicle belonging to the allottee and is not transferable without prior written approval.',
    '2. The allotted parking space shall be used only for the vehicle category mentioned in this letter. Parking of commercial or unregistered vehicles is not permitted.',
    '3. The allottee shall comply with all society and project parking rules, including speed limits, designated entry and exit routes, and no-parking zones.',
    '4. The allotment is co-terminus with the allottee’s ownership or occupancy of the mentioned flat/unit, unless revoked earlier for breach of rules or non-payment of applicable charges.',
    '5. The management reserves the right to reassign or temporarily relocate the parking space for maintenance, emergency, or statutory requirements with prior intimation.',
    '6. This letter is a system-generated record of the allotment. Any alteration, manual editing, or misuse renders it invalid.',
  ].join('\n'),
};

export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
  emailProvider: 'console',
  emailFrom: 'notifications@ratnacorp.com',
  emailFromName: 'BMP — Block My Parking',
  notifyOnSubmit: true,
  notifyOnApprove: true,
  notifyOnReject: true,
  notifyOnLetter: true,
  notifyOnExpiry: true,
};

export const DEFAULT_PERMISSION_SETTINGS: PermissionSettings = {
  editorCanManageInventory: true,
  editorCanReviewBookings: true,
  editorCanUploadDocuments: true,
  editorCanViewReports: true,
};

export const SETTINGS_DEFAULTS = {
  booking: DEFAULT_BOOKING_SETTINGS,
  general: DEFAULT_GENERAL_SETTINGS,
  notifications: DEFAULT_NOTIFICATION_SETTINGS,
  permissions: DEFAULT_PERMISSION_SETTINGS,
} as const;

// ── Formatting helpers (server-side, India locale) ──────────────────────────

const DATE_LOCALE = 'en-IN';
const TIME_ZONE = 'Asia/Kolkata';

export function formatDate(value: Date | number | string): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(DATE_LOCALE, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: TIME_ZONE,
  }).format(date);
}

export function formatDateTime(value: Date | number | string): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return `${formatDate(date)}, ${new Intl.DateTimeFormat(DATE_LOCALE, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: TIME_ZONE,
  }).format(date)}`;
}

export function currentYear(): number {
  return Number(
    new Intl.DateTimeFormat('en-US', { year: 'numeric', timeZone: TIME_ZONE }).format(new Date()),
  );
}

export function sanitizeFileName(name: string): string {
  return name
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80);
}

export const MAX_LAYOUT_IMPORT_BYTES = 3 * 1024 * 1024; // 3 MB (Vercel request limit)
