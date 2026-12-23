import type { Timestamp } from 'firebase/firestore';

export type Role = 'viewer' | 'editor' | 'admin' | 'developer';
export type SlotType =
  | 'standard'
  | 'compact'
  | 'suv'
  | 'ev'
  | 'accessible'
  | 'two_wheeler'
  | 'visitor';
export type SlotStatus =
  | 'available'
  | 'locked'
  | 'pending'
  | 'approved'
  | 'allocated'
  | 'occupied'
  | 'reserved'
  | 'unavailable';
export type BookingStatus =
  | 'submitted'
  | 'pending_review'
  | 'approved'
  | 'rejected'
  | 'expired'
  | 'cancelled'
  | 'allocated'
  | 'occupied';
export type EmailProvider = 'console' | 'resend' | 'sendgrid';

export interface VehicleDoc {
  id: string;
  userId: string;
  projectId: string;
  blockId: string | null;
  registrationNumber: string;
  normalizedRegistration: string;
  vehicleType: 'car' | 'suv' | 'ev' | 'two_wheeler';
  model: string | null;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

/** Public (non-personal) result of verifying an allotment letter by QR id. */
export interface AllotmentVerification {
  status: 'valid' | 'superseded' | 'revoked' | 'expired' | 'invalid';
  docRef?: string;
  projectName?: string;
  parkingNumber?: string;
  issuedAt?: number;
  verifiedAt: number;
}

/** Client-normalised onboarding state for one role (timestamps as epoch ms). */
export interface OnboardingRoleState {
  startedAt: number | null;
  welcomeSeen: boolean;
  currentStep: number;
  currentStepId: string | null;
  completedSteps: string[];
  skipped: boolean;
  completed: boolean;
  checklist: Record<string, boolean>;
  checklistDismissed: boolean;
  updatedAt: number | null;
}

export interface OnboardingDoc {
  byRole: Partial<Record<Role, OnboardingRoleState>>;
  updatedAt: number | null;
}

export interface NotificationPreferences {
  bookingUpdates: boolean;
  documentReady: boolean;
  expiryReminders: boolean;
}

export interface UserDoc {
  uid: string;
  email: string;
  fullName: string;
  mobile: string;
  customerCode: string | null;
  role: Role;
  status: 'active' | 'disabled';
  projectId: string | null;
  projectName: string | null;
  blockId: string | null;
  blockName: string | null;
  flatNumber: string | null;
  activeBookingCount: number;
  lastLockSlotId: string | null;
  /** Apartment configuration, e.g. "3 BHK" (Admin-managed). */
  bhkType?: string | null;
  /** Verified booking-communication email (may differ from the login email). */
  preferredEmail?: string | null;
  /** Pending, unverified communication-email change. */
  pendingEmail?: string | null;
  emailChange?: {
    pendingEmail: string;
    tokenHash: string;
    expiresAt: Timestamp;
    requestedAt: Timestamp;
  } | null;
  /** Count of parking bays currently allocated to this customer. */
  allocatedSlotCount?: number;
  /** Developer-managed individual permission overrides. */
  permissionOverrides?: { granted: string[]; denied: string[] } | null;
  /** Guided-tour progress keyed by role (raw server shape; normalised by the onboarding lib). */
  onboarding?: unknown;
  /** Interface language (en|hi|gu|mr), saved via saveMyLocale. */
  locale?: string | null;
  /** Push notification categories, saved via saveNotificationPreferences. */
  notificationPrefs?: NotificationPreferences | null;
  invitationId?: string | null;
  disabledReason?: string | null;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  createdBy?: string;
  updatedBy?: string | null;
}

export interface ProjectDoc {
  id: string;
  name: string;
  code: string;
  description: string;
  address: string;
  city: string;
  status: 'active' | 'inactive';
  /** Project-specific BHK parking entitlement policy (Admin-managed). */
  parkingPolicy?: {
    bhkEntitlements: Record<string, number>;
    /** Extra bays per additional registered vehicle (0/undefined = legacy). */
    additionalVehicleBays?: number;
    /** Hard cap on effective bays per household. */
    maxBaysPerHousehold?: number | null;
    updatedAt?: Timestamp;
    updatedBy?: string;
    updatedByName?: string;
  } | null;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  createdBy: string;
  updatedBy: string;
}

export interface BlockDoc {
  id: string;
  projectId: string;
  name: string;
  code: string;
  description: string;
  status: 'active' | 'inactive';
  residentialConfig?: ResidentialConfig | null;
  inventoryGeneration?: {
    lockedAt?: Timestamp | null;
    lockedBy?: string | null;
    lastGeneratedAt?: Timestamp | null;
    lastBatchId?: string | null;
  } | null;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  createdBy: string;
  updatedBy: string;
}

export interface LayoutReference {
  path: string;
  fileName: string;
  contentType: string;
  size: number;
  updatedAt: Timestamp;
  updatedBy: string;
  storageProvider?: 'firebase-storage' | 'firestore' | 'cloudflare-r2';
}

export interface ResidentialUnitRow {
  id: string;
  unitType: string;
  count: number;
  unitNumbers: string[];
  parkingPerUnit: number;
}

export interface ResidentialConfig {
  rows: ResidentialUnitRow[];
  updatedAt: Timestamp;
  updatedBy: string;
  updatedByName: string;
}

/** Stored indoor-navigation graph on a basement (admin-configured). */
export interface WayfindingGraphDoc {
  nodes: { id: string; x: number; z: number; level: number; kind: string; label?: string; accessible?: boolean }[];
  edges: { from: string; to: string; kind: string; blocked?: boolean }[];
  updatedAt?: Timestamp | null;
  updatedBy?: string | null;
  updatedByName?: string | null;
}

export interface BasementDoc {
  id: string;
  projectId: string;
  blockId: string;
  name: string;
  code: string;
  level: number;
  description: string;
  status: 'active' | 'inactive';
  layoutReference?: LayoutReference | null;
  /** Uploaded 3D parking model (GLB) metadata. Bytes live in private storage. */
  threeDModel?: {
    path: string;
    fileName: string;
    contentType: string;
    size: number;
    updatedAt: Timestamp;
    updatedBy: string;
    storageProvider?: 'firebase-storage' | 'firestore' | 'cloudflare-r2';
  } | null;
  /** Maximum number of parking bays the basement can hold. */
  capacity?: number | null;
  /** Published reconstruction from an imported architectural drawing. */
  layoutReconstruction?: {
    importId: string;
    levels: { name: string; bays: number; structures?: number }[];
    publishedAt: Timestamp;
    updatedAt: Timestamp;
    updatedBy: string;
  } | null;
  /** Admin-configured indoor navigation graph (see saveWayfindingGraph). */
  wayfinding?: WayfindingGraphDoc | null;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  createdBy: string;
  updatedBy: string;
}

export interface SlotDoc {
  id: string;
  parkingId: string;
  projectId: string;
  blockId: string;
  basementId: string;
  parkingNumber: string;
  slotType: SlotType;
  floorOrZone: string;
  row: number;
  col: number;
  dimensions: string;
  notes: string;
  status: SlotStatus;
  isActive: boolean;
  lockedBy: string | null;
  lockedAt: Timestamp | null;
  lockExpiresAt: Timestamp | null;
  pendingUserId: string | null;
  pendingExpiresAt: Timestamp | null;
  activeBookingId: string | null;
  allocatedTo: string | null;
  allocatedCustomerName: string | null;
  allocatedAt: Timestamp | null;
  allocationId: string | null;
  statusNote: string | null;
  statusUpdatedAt: Timestamp | null;
  statusUpdatedBy: string | null;
  unitType?: string | null;
  residentialUnitNumber?: string | null;
  generatedFromConfig?: boolean;
  generationBatchId?: string | null;
  /** Anchor on the uploaded 3D parking model (world coordinates). */
  model3d?: {
    x: number;
    y: number;
    z: number;
    nodeName?: string | null;
    bayId?: string;
    label?: string;
    levelName?: string;
    rotation?: number;
    width?: number;
    depth?: number;
    confidence?: number;
  } | null;
  /** Layout import that produced the anchor, when applicable. */
  layoutImportId?: string | null;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  createdBy: string;
  updatedBy: string;
}

export interface TimelineEvent {
  type: string;
  label: string;
  note?: string | null;
  at: Timestamp;
  byUid: string;
  byName: string;
  byRole: string;
}

export interface BookingDoc {
  id: string;
  bookingRef: string;
  userId: string;
  customerName: string;
  customerEmail: string;
  customerCommunicationEmail?: string | null;
  customerMobile: string;
  customerCode: string | null;
  projectId: string;
  projectName: string;
  projectCode: string;
  blockId: string;
  blockName: string;
  blockCode: string;
  basementId: string;
  basementName: string;
  basementCode: string;
  slotId: string;
  parkingNumber: string;
  slotType: SlotType;
  floorOrZone: string;
  dimensions: string;
  flatNumber: string;
  note: string | null;
  status: BookingStatus;
  isActive: boolean;
  /** Manual queue priority (higher first), audit-logged when changed. */
  queuePriority?: number | null;
  allocationId: string | null;
  allocationRef: string | null;
  documentId: string | null;
  documentRef: string | null;
  rejectionReason: string | null;
  cancellationReason: string | null;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  submittedAt: Timestamp;
  expiresAt: Timestamp | null;
  reviewedAt: Timestamp | null;
  reviewedBy: string | null;
  reviewedByName: string | null;
  approvedAt: Timestamp | null;
  approvedBy: string | null;
  approvedByName: string | null;
  timeline: TimelineEvent[];
}

export interface AllocationDoc {
  id: string;
  allocationRef: string;
  bookingId: string;
  bookingRef: string;
  userId: string;
  customerName: string;
  customerCode: string | null;
  projectId: string;
  projectName: string;
  blockId: string;
  blockName: string;
  basementId: string;
  basementName: string;
  slotId: string;
  parkingNumber: string;
  slotType: SlotType;
  flatNumber: string;
  status: 'active' | 'revoked' | 'transferred';
  allocatedAt: Timestamp;
  allocatedBy: string;
  allocatedByName: string;
  releasedAt: Timestamp | null;
  releasedBy: string | null;
  releaseReason: string | null;
  replacedByAllocationId: string | null;
  supersedesAllocationId: string | null;
  documentId: string | null;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface EmailPayload {
  to: string;
  subject: string;
  html: string;
  text: string;
  status: 'pending' | 'sending' | 'sent' | 'failed' | 'skipped';
  provider?: string | null;
  sentAt?: Timestamp | null;
  error?: string | null;
  attempts?: number;
  lastAttemptAt?: Timestamp | null;
  claimedAt?: Timestamp | null;
  nextRetryAt?: Timestamp | null;
}

export interface DocumentDoc {
  id: string;
  docRef: string;
  type: 'allotment_letter' | 'customer_document';
  label?: string;
  userId: string;
  bookingId: string | null;
  allocationId?: string | null;
  projectId?: string | null;
  projectName?: string | null;
  slotId?: string | null;
  parkingNumber?: string | null;
  version: number;
  status: 'active' | 'superseded' | 'revoked';
  fileName: string;
  mimeType: string;
  size: number;
  storagePath: string;
  storageProvider?: 'firebase-storage' | 'firestore' | 'cloudflare-r2';
  uploadStatus?: 'pending' | 'completed' | 'failed';
  generatedAt: Timestamp;
  generatedBy: string;
  generatedByName: string;
  supersededAt?: Timestamp | null;
  revokedAt?: Timestamp | null;
  revokedReason?: string | null;
  createdAt: Timestamp;
}

export interface NotificationDoc {
  id: string;
  userId: string;
  type: string;
  title: string;
  message: string;
  bookingId: string | null;
  documentId: string | null;
  slotId: string | null;
  parkingNumber: string | null;
  read: boolean;
  readAt: Timestamp | null;
  createdAt: Timestamp;
  email: EmailPayload | null;
  /** Device-notification delivery state (server-managed). */
  pushState?: 'pending' | 'sent' | 'skipped' | 'failed';
  pushAttempts?: number;
  pushSummary?: string;
}

export interface AuditLogDoc {
  id: string;
  actorId: string;
  actorName: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  projectId?: string;
  metadata?: Record<string, unknown>;
  createdAt: Timestamp;
  ip?: string;
}

export interface ContactMessageDoc {
  id: string;
  name: string;
  email: string;
  phone: string;
  subject: string;
  message: string;
  status: 'new' | 'resolved';
  source: string;
  createdAt: Timestamp;
  resolvedAt?: Timestamp | null;
  resolvedByName?: string | null;
}

// ── Settings ────────────────────────────────────────────────────────────────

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
export interface AllSettings {
  booking: BookingSettings;
  general: GeneralSettings;
  notifications: NotificationSettings;
  permissions: PermissionSettings;
}
export type SettingsSection = keyof AllSettings;

// ── Public catalog (unauthenticated callable) ───────────────────────────────

export interface PublicCatalogBasement {
  id: string;
  name: string;
  code: string;
  level: number;
  description: string;
}
export interface PublicCatalogBlock {
  id: string;
  name: string;
  code: string;
  description: string;
  basements: PublicCatalogBasement[];
}
export interface PublicCatalogProject {
  id: string;
  name: string;
  code: string;
  description: string;
  address: string;
  city: string;
  /** Project-specific BHK entitlement policy (null when not configured). */
  parkingPolicy?: Record<string, number> | null;
  blocks: PublicCatalogBlock[];
}

// ── Callable result shapes ───────────────────────────────────────────────────

export interface DocumentDownload {
  documentId: string;
  docRef: string;
  fileName: string;
  mimeType: string;
  size: number;
  base64: string;
}

export interface SweepResult {
  expiredLocks: number;
  expiredBookings: number;
  lettersAttempted: number;
  lettersRecovered: number;
  errors: number;
  ranAt: number;
  message: string;
}

export interface BulkImportResult {
  created: number;
  updated: number;
  skipped: number;
  total: number;
  errorCount: number;
  errors: { row: number; message: string }[];
  message: string;
}

export interface PermissionPreset {
  id: string;
  name: string;
  description: string;
  permissions: string[];
  createdAt: Timestamp;
  updatedAt: Timestamp;
  createdBy: string;
  createdByName: string;
  updatedBy: string;
  updatedByName: string;
}

export interface PermissionCentreData {
  registryVersion: number;
  roleMatrix: Record<string, Record<string, boolean>>;
  roleDefaults: Record<string, string[]>;
  presets: PermissionPreset[];
  updatedAt: number | null;
  updatedByName: string | null;
}

export type InvitationStatus =
  | 'draft'
  | 'sent'
  | 'opened'
  | 'activated'
  | 'booking_submitted'
  | 'completed'
  | 'expired'
  | 'revoked';

export interface CustomerInvitation {
  id: string;
  customerName: string;
  email: string;
  mobile: string;
  customerCode: string;
  projectId: string;
  projectName: string;
  blockId: string;
  blockName: string;
  flatNumber: string;
  basementIds: string[];
  basementNames: string[];
  bhkType: string | null;
  maxEntitlement: number;
  notes: string;
  status: InvitationStatus;
  createdByName: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  expiresAt: Timestamp;
  sentAt: Timestamp | null;
  openedAt: Timestamp | null;
  activatedAt: Timestamp | null;
  usedAt: Timestamp | null;
  revokedAt: Timestamp | null;
  revokedReason: string | null;
  userId: string | null;
  bookingId: string | null;
  emailLogs: { at: Timestamp; to: string; status: 'sent' | 'failed'; provider: string; error: string | null }[];
}

export interface ParkingPlan {
  blockId: string;
  blockName: string;
  blockCode: string;
  rows: UnitPlanRow[];
  totalUnits: number;
  totalRequired: number;
  totalExisting: number;
  totalDelta: number;
  basements: BasementPlan[];
  distribution: Record<string, number>;
  warnings: string[];
  errors: string[];
  canGenerate: boolean;
}

export interface UnitPlanRow {
  unitType: string;
  count: number;
  parkingPerUnit: number;
  required: number;
  existing: number;
  delta: number;
}

export interface BasementPlan {
  id: string;
  name: string;
  code: string;
  level: number;
  capacity: number | null;
  occupied: number;
  remaining: number | null;
  planned: number;
}

export interface InvitationPreview {
  valid: boolean;
  reason: 'not_found' | 'expired' | 'revoked' | 'used' | null;
  customerName?: string;
  customerCode?: string;
  projectName?: string;
  blockName?: string;
  flatNumber?: string;
  bhkType?: string | null;
  maxEntitlement?: number;
  basementNames?: string[];
  expiresAt?: string;
}

export interface ReassignResult {
  bookingId: string;
  status: string;
  allocationRef: string | null;
  documentRef: string | null;
  letterGenerated: boolean;
  warning: string | null;
  message: string;
}

// ── SLA visibility & queue transparency ─────────────────────────────────────

export interface SlaBusinessHours {
  startHour: number;
  endHour: number;
  /** Days open, 0 = Sunday … 6 = Saturday. */
  days: number[];
}

export interface SlaPolicy {
  acknowledgementMinutes: number;
  decisionMinutes: number;
  businessHoursOnly: boolean;
  businessHours: SlaBusinessHours;
  /** Holidays as YYYY-MM-DD in the society timezone. */
  holidays: string[];
  /** Minutes east of UTC for the society (IST = 330). */
  timezoneOffsetMinutes: number;
}

export interface SlaBucket {
  within: number;
  approaching: number;
  overdue: number;
}

export interface SlaOverview {
  policy: SlaPolicy;
  generatedAt: number;
  totals: SlaBucket & { open: number; averageProcessingMinutes: number | null };
  byProject: ({ projectId: string; projectName: string } & SlaBucket & { open: number })[];
  oldestOverdue: { bookingId: string; bookingRef: string; parkingNumber: string; projectName: string; overdueByMs: number }[];
}

/** A resident's own queue position and SLA state (never another resident's). */
export interface MyQueueStatus {
  bookingId: string;
  status: string;
  position: number | null;
  ahead: number;
  comparable: number;
  stage: 'acknowledgement' | 'decision' | 'closed';
  state: 'within' | 'approaching' | 'overdue' | 'met' | 'breached' | 'not_applicable';
  dueAt: number | null;
  overdueByMs: number;
  estimateLabel: string | null;
  lastUpdated: number;
}

/** Published reconstruction returned to residents for the 3D basement map. */
export interface BasementMap {
  basementName: string;
  levels: DetectedLevel[];
  ramps: DetectedRamp[];
  /** Admin-configured navigation graph (null until configured). */
  wayfinding: WayfindingGraphDoc | null;
}

export interface BulkReassignResult {
  batchId: string;
  moved: number;
  lettersRegenerated: number;
  warnings: { bookingId: string; message: string }[];
  moves: {
    bookingId: string;
    bookingRef: string;
    customerName: string;
    fromParkingNumber: string;
    toParkingNumber: string;
    letterPending: boolean;
  }[];
  message: string;
}

export interface SwapResult {
  bookingAId: string;
  bookingBId: string;
  parkingANumber: string;
  parkingBNumber: string;
  lettersRegenerated: number;
  warnings: string[];
  message: string;
}

export interface DetectedBay {
  id: string;
  /** Printed bay number, or '' when not reliably readable (never guessed). */
  label: string;
  x: number;
  z: number;
  /** Source dimensions in metres; 0 = unknown in the drawing (never invented). */
  width: number;
  depth: number;
  rotation: number;
  confidence: number;
  sourceName?: string | null;
  note?: string | null;
  /** True only when a vehicle symbol is explicitly drawn inside this bay. */
  vehiclePresent?: boolean;
}

export interface DetectedStructure {
  id: string;
  type: string;
  x: number;
  z: number;
  width: number;
  depth: number;
  height?: number;
  rotation?: number;
  label?: string | null;
  confidence?: number;
  note?: string | null;
}

export interface DetectedLevelBoundary {
  x: number;
  z: number;
  width: number;
  depth: number;
}

export interface DetectedRamp {
  fromLevel: string;
  toLevel: string;
  x: number;
  z: number;
  width: number;
  depth: number;
  confidence: number;
  note?: string | null;
}

export interface DetectedLevel {
  id: string;
  name: string;
  index: number;
  bays: DetectedBay[];
  structures: DetectedStructure[];
  boundary?: DetectedLevelBoundary | null;
  elevation?: number | null;
}

export interface LayoutImportRecord {
  id: string;
  basementId: string;
  basementName: string;
  projectId: string;
  blockId: string;
  fileName: string;
  mimeType: string;
  size: number;
  storagePath: string;
  storageProvider?: string;
  format: string;
  parser: string;
  status: string;
  levels: DetectedLevel[];
  warnings: string[];
  summary: Record<string, unknown>;
  scaleNote: string | null;
  scaleKnown?: boolean | null;
  extractionMethod?: string | null;
  ramps?: DetectedRamp[];
  pdfInspection?: {
    pageCount: number;
    kind: string;
    hasFullPageImage?: boolean;
    hasVectorPaths?: boolean;
    hasOcrLayer?: boolean;
    textItems?: number;
    ocrTextItemsExcluded?: number;
  } | null;
  createdAt: Timestamp;
  publishedAt: Timestamp | null;
}

export interface SystemHealth {
  generatedAt: number;
  environment: {
    backend: string;
    region: string;
    storageMode: string;
    storageProvider: string;
    smtpConfigured: boolean;
    geminiConfigured: boolean;
    geminiModel: string | null;
    r2Configured: boolean;
    emailProviderSetting: string | null;
  };
  counts: Record<string, number>;
  emails: {
    pending: number;
    sending: number;
    failed: number;
    recentFailures: { id: string; subject: string; error: string; attempts: number; at: number | null }[];
  };
  imports: {
    total: number;
    failed: number;
    recentFailures: { id: string; fileName: string; format: string; at: number | null }[];
  };
  maintenance: { lastSweepAt: number | null; lastSweepSummary: string | null };
}
