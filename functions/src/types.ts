import type { Timestamp } from 'firebase-admin/firestore';
import type {
  BookingStatus,
  EmailProvider,
  Role,
  SlotStatus,
  SlotType,
} from './config';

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
  /** Guided-tour progress, keyed by role (written only via saveOnboardingProgress). */
  onboarding?: Record<string, unknown> | null;
  /** Interface language (en|hi|gu|mr), written only via saveMyLocale. */
  locale?: string | null;
  /** Push notification categories, written only via saveNotificationPreferences. */
  notificationPrefs?: {
    bookingUpdates: boolean;
    documentReady: boolean;
    expiryReminders: boolean;
  } | null;
  invitationId?: string | null;
  mustChangePassword?: boolean;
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
  wayfinding?: {
    nodes: { id: string; x: number; z: number; level: number; kind: string; label?: string; accessible?: boolean }[];
    edges: { from: string; to: string; kind: string; blocked?: boolean }[];
    updatedAt?: Timestamp;
    updatedBy?: string;
    updatedByName?: string;
  } | null;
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
  /** Set for bays generated from a block residential configuration. */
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
    /** Reconstruction provenance (set when published from a layout import). */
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
  allocationId: string | null;
  allocationRef: string | null;
  /** Manual queue priority (higher first), audit-logged when changed. */
  queuePriority?: number | null;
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
  createdBy: string;
  updatedBy: string;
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
  /** Public verification id (documentVerifications/{id}); QR carries only its URL. */
  verificationId?: string | null;
  createdAt: Timestamp;
}

export interface EmailPayload {
  to: string;
  subject: string;
  html: string;
  text: string;
  status: 'pending' | 'sending' | 'sent' | 'failed' | 'skipped';
  provider?: EmailProvider | string | null;
  sentAt?: Timestamp | null;
  error?: string | null;
  attempts?: number;
  lastAttemptAt?: Timestamp | null;
  claimedAt?: Timestamp | null;
  nextRetryAt?: Timestamp | null;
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
  /** Device-notification delivery state (drained by pushQueue.ts). */
  pushState?: 'pending' | 'sent' | 'skipped' | 'failed';
  pushAttempts?: number;
  pushSummary?: string;
  pushUpdatedAt?: Timestamp;
}
