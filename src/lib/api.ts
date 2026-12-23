import { auth, firebaseConfig, FUNCTIONS_REGION, USE_EMULATORS } from './firebase';

export class ApiError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
  }
}

const FRIENDLY_FALLBACK: Record<string, string> = {
  'permission-denied': 'You do not have permission to perform this action.',
  unauthenticated: 'Please sign in to continue.',
  'failed-precondition': 'This action is not available right now. Please refresh and try again.',
  'not-found': 'The requested record could not be found.',
  'invalid-argument': 'Some of the details provided are not valid. Please review and try again.',
  'already-exists': 'That record already exists.',
  'resource-exhausted': 'Too many attempts. Please wait a moment and try again.',
  internal: 'Something went wrong on our side. Please try again shortly.',
  unavailable: 'The service is temporarily unavailable. Please check your connection and try again.',
  'deadline-exceeded': 'The request took too long. Please try again.',
  aborted: 'The record was being updated by someone else. Please try again.',
};

interface FunctionsLikeError {
  code?: string;
  message?: string;
}

/** Normalises any callable failure into an ApiError with a user-safe message. */
export function toApiError(error: unknown, fallback = 'Something went wrong. Please try again.'): ApiError {
  if (error instanceof ApiError) return error;
  const rawCode = (error as FunctionsLikeError)?.code ?? '';
  const code = rawCode.replace(/^functions\//, '');
  const message = (error as FunctionsLikeError)?.message ?? '';
  // Callable HttpsErrors carry their curated message; transport errors do not.
  const isHttps = rawCode.startsWith('functions/') || rawCode === 'unauthenticated';
  if (isHttps && message && !/^Firebase:/.test(message)) {
    return new ApiError(code, message);
  }
  if (code && FRIENDLY_FALLBACK[code]) return new ApiError(code, FRIENDLY_FALLBACK[code]);
  if (code === 'functions/not-found' || rawCode === 'not-found') {
    return new ApiError('not-found', FRIENDLY_FALLBACK['not-found']);
  }
  console.error('[BMP] API error', error);
  return new ApiError(code || 'internal', fallback);
}

/**
 * Endpoint for a callable.
 *
 *  • Emulators: the Functions emulator speaks the Firebase callable protocol.
 *  • Vercel backend: same-origin `/api/callables/<name>` (free-mode dispatcher).
 *  • `VITE_API_BASE_URL` overrides both (e.g. a separately hosted backend).
 */
function callableRequest(name: string, data: unknown): { url: string; body: unknown } {
  const explicit = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/+$/, '');
  if (explicit) return { url: `${explicit}/callables`, body: { name, data: data ?? {} } };
  if (USE_EMULATORS) {
    return {
      url: `http://127.0.0.1:5001/${firebaseConfig.projectId}/${FUNCTIONS_REGION}/${name}`,
      body: { data: data ?? {} },
    };
  }
  return { url: '/api/callables', body: { name, data: data ?? {} } };
}

/**
 * Strongly-typed wrapper around a BMP callable.
 * All business mutations in BMP go through these callables.
 */
export async function callApi<TRequest = Record<string, unknown>, TResponse = unknown>(
  name: string,
  data?: TRequest,
): Promise<TResponse> {
  try {
    const token = auth.currentUser ? await auth.currentUser.getIdToken() : null;
    const { url, body } = callableRequest(name, data);
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    });
    const payload = (await response.json().catch(() => ({}))) as {
      result?: TResponse;
      error?: { status?: string; message?: string };
    };
    if (!response.ok || payload.error) {
      const status = payload.error?.status ?? 'INTERNAL';
      const code = status.toLowerCase().replace(/_/g, '-');
      const message =
        payload.error?.message ||
        FRIENDLY_FALLBACK[code] ||
        'Something went wrong. Please try again.';
      throw new ApiError(code, message);
    }
    return payload.result as TResponse;
  } catch (error) {
    throw toApiError(error);
  }
}

// ── Typed callable signatures ────────────────────────────────────────────────

import type {
  AllotmentVerification,
  BasementMap,
  BookingSettings,
  BulkImportResult,
  BulkReassignResult,
  DetectedLevel,
  DocumentDownload,
  GeneralSettings,
  InvitationPreview,
  LayoutImportRecord,
  MyQueueStatus,
  NotificationPreferences,
  NotificationSettings,
  ParkingPlan,
  PermissionCentreData,
  PermissionSettings,
  PublicCatalogProject,
  ReassignResult,
  ResidentialUnitRow,
  Role,
  SettingsSection,
  SlaOverview,
  SlaPolicy,
  SwapResult,
  SweepResult,
  SystemHealth,
  WayfindingGraphDoc,
} from '@/types';

export const api = {
  // Catalog
  getPublicCatalog: () => callApi<Record<string, never>, PublicCatalogProject[]>('getPublicCatalog'),
  saveCatalogNode: <T extends Record<string, unknown>>(payload: { type: 'project' | 'block' | 'basement'; id?: string; data: T }) =>
    callApi<typeof payload, { id: string; message: string }>('saveCatalogNode', payload),
  deleteCatalogNode: (payload: { type: 'project' | 'block' | 'basement'; id: string }) =>
    callApi<typeof payload, { message: string }>('deleteCatalogNode', payload),

  // Inventory
  saveSlot: (payload: { slot: Record<string, unknown> }) =>
    callApi<typeof payload, { id: string; message: string }>('saveSlot', payload),
  deleteSlot: (payload: { slotId: string }) =>
    callApi<typeof payload, { message: string }>('deleteSlot', payload),
  bulkImportSlots: (payload: {
    projectId: string;
    blockId: string;
    basementId: string;
    mode: 'skip' | 'update';
    rows: Record<string, unknown>[];
  }) => callApi<typeof payload, BulkImportResult>('bulkImportSlots', payload),
  overrideSlot: (payload: {
    slotId: string;
    action: 'reserve' | 'mark_unavailable' | 'mark_available' | 'mark_occupied';
    note?: string;
  }) => callApi<typeof payload, { status: string; message: string }>('overrideSlot', payload),
  uploadLayoutReference: (payload: {
    basementId: string;
    fileName: string;
    contentType: string;
    base64: string;
  }) => callApi<typeof payload, { fileName: string; message: string }>('uploadLayoutReference', payload),
  getLayoutReference: (payload: { basementId: string }) =>
    callApi<typeof payload, { fileName: string; contentType: string; base64: string } | null>(
      'getLayoutReference',
      payload,
    ),

  // 3D parking models
  upload3DModel: (payload: { basementId: string; fileName: string; contentType: string; base64: string }) =>
    callApi<typeof payload, { fileName: string; size: number; message: string }>('upload3DModel', payload),
  get3DModel: (payload: { basementId: string }) =>
    callApi<
      typeof payload,
      { fileName: string; contentType: string; size: number; base64: string; updatedAt: number | null } | null
    >('get3DModel', payload),
  delete3DModel: (payload: { basementId: string }) =>
    callApi<typeof payload, { message: string }>('delete3DModel', payload),
  saveParking3DMapping: (payload: { basementId: string; mapping: Record<string, unknown> }) =>
    callApi<typeof payload, { updated: number; cleared: number; message: string }>('saveParking3DMapping', payload),
  suggestParking3DMapping: (payload: {
    basementId: string;
    nodes: { name: string; x?: number; y?: number; z?: number; meshCount?: number; vertexCount?: number }[];
    parkingNumbers: string[];
  }) =>
    callApi<
      typeof payload,
      { matches: { parkingNumber: string; nodeName: string; confidence: number }[]; model: string; message: string }
    >('suggestParking3DMapping', payload),

  // Universal layout import
  createLayoutImport: (payload: { basementId: string; fileName: string; mimeType: string; base64: string; requestId?: string }) =>
    callApi<
      typeof payload,
      {
        importId: string;
        format: string;
        parser: string;
        levels: { name: string; bays: number; structures: number }[];
        warnings: string[];
        message: string;
      }
    >('createLayoutImport', payload),
  listLayoutImports: (payload: { basementId: string }) =>
    callApi<
      typeof payload,
      {
        imports: {
          id: string;
          fileName: string;
          format: string;
          parser: string;
          status: string;
          createdAt: number | null;
          levelCount: number;
          bayCount: number;
          publishedAt: number | null;
        }[];
      }
    >('listLayoutImports', payload),
  getLayoutImport: (payload: { importId: string }) =>
    callApi<typeof payload, LayoutImportRecord | null>('getLayoutImport', payload),
  readLayoutLabels: (payload: { basementId: string; fileName: string; mimeType: string; base64: string }) =>
    callApi<
      typeof payload,
      {
        labels: { text: string; kind: string; x: number; z: number; confidence: number; note: string | null }[];
        warnings: string[];
      }
    >('readLayoutLabels', payload),
  getLayoutImportSource: (payload: { importId: string }) =>
    callApi<typeof payload, { fileName: string; mimeType: string; size: number; base64: string } | null>(
      'getLayoutImportSource',
      payload,
    ),
  saveLayoutImportEdits: (payload: { importId: string; levels: DetectedLevel[]; ramps?: unknown }) =>
    callApi<typeof payload, { message: string; levels: number; bays: number }>('saveLayoutImportEdits', payload),
  publishLayoutImport: (payload: { importId: string; mappings: Record<string, string | null> }) =>
    callApi<typeof payload, { mapped: number; message: string }>('publishLayoutImport', payload),

  // Booking engine
  lockSlot: (payload: { slotId: string }) =>
    callApi<typeof payload, { slotId: string; expiresAt: number; parkingNumber: string; message: string }>(
      'lockSlot',
      payload,
    ),
  releaseLock: (payload: { slotId: string }) =>
    callApi<typeof payload, { released: boolean; message: string }>('releaseLock', payload),
  createBooking: (payload: { slotId: string; termsAccepted: boolean; note?: string }) =>
    callApi<typeof payload, { bookingId: string; bookingRef: string; message: string }>('createBooking', payload),
  startBookingReview: (payload: { bookingId: string }) =>
    callApi<typeof payload, { status: string; message: string }>('startBookingReview', payload),
  addReviewNote: (payload: { bookingId: string; note: string }) =>
    callApi<typeof payload, { message: string }>('addReviewNote', payload),
  approveBooking: (payload: { bookingId: string; note?: string }) =>
    callApi<
      typeof payload,
      {
        bookingId: string;
        allocationId: string;
        allocationRef: string;
        bookingRef: string;
        parkingNumber: string;
        status: string;
        letterGenerated: boolean;
        documentRef: string | null;
        warning: string | null;
        message: string;
      }
    >('approveBooking', payload),
  rejectBooking: (payload: { bookingId: string; reason: string }) =>
    callApi<typeof payload, { status: string; message: string }>('rejectBooking', payload),
  cancelBooking: (payload: { bookingId: string; reason?: string }) =>
    callApi<typeof payload, { status: string; message: string }>('cancelBooking', payload),
  reassignBooking: (payload: { bookingId: string; newSlotId: string; note?: string }) =>
    callApi<typeof payload, ReassignResult>('reassignBooking', payload),
  swapBookingSlots: (payload: { bookingAId: string; bookingBId: string; note?: string }) =>
    callApi<typeof payload, SwapResult>('swapBookingSlots', payload),
  bulkReassignParking: (payload: {
    projectId: string;
    blockId?: string | null;
    moves: { bookingId: string; toSlotId: string }[];
    note?: string;
  }) => callApi<typeof payload, BulkReassignResult>('bulkReassignParking', payload),
  revokeAllocation: (payload: { bookingId: string; reason: string }) =>
    callApi<typeof payload, { status: string; message: string }>('revokeAllocation', payload),

  // Documents
  generateAllotmentLetter: (payload: { bookingId: string; note?: string }) =>
    callApi<typeof payload, { documentId: string; docRef: string; version: number; fileName: string; message: string }>(
      'generateAllotmentLetter',
      payload,
    ),
  getDocumentDownload: (payload: { documentId: string }) =>
    callApi<typeof payload, DocumentDownload>('getDocumentDownload', payload),
  verifyAllotmentLetter: (payload: { verificationId: string }) =>
    callApi<typeof payload, AllotmentVerification>('verifyAllotmentLetter', payload),
  getDocumentDownloadUrl: (payload: { documentId: string }) =>
    callApi<typeof payload, { url: string; expiresInSeconds: number }>('getDocumentDownloadUrl', payload),
  createCustomerDocumentUpload: (payload: {
    userId: string;
    label: string;
    fileName: string;
    contentType: string;
    size: number;
  }) => callApi<typeof payload, { uploadUrl: string; objectKey: string; expiresInSeconds: number }>('createCustomerDocumentUpload', payload),
  finalizeCustomerDocumentUpload: (payload: {
    userId: string;
    objectKey: string;
    label: string;
    fileName: string;
  }) => callApi<typeof payload, { documentId: string; docRef: string; message: string }>('finalizeCustomerDocumentUpload', payload),
  uploadCustomerDocument: (payload: {
    userId: string;
    label: string;
    fileName: string;
    contentType: string;
    base64: string;
  }) => callApi<typeof payload, { documentId: string; docRef: string; message: string }>('uploadCustomerDocument', payload),

  // Users
  registerCustomer: (payload: {
    fullName: string;
    mobile: string;
    customerCode: string;
    projectId: string;
    blockId: string;
    flatNumber: string;
  }) => callApi<typeof payload, { message: string }>('registerCustomer', payload),
  updateMyProfile: (payload: { fullName: string; mobile: string; flatNumber: string }) =>
    callApi<typeof payload, { message: string }>('updateMyProfile', payload),
  saveMyVehicle: (payload: { registrationNumber: string; vehicleType: string; model?: string }) =>
    callApi<typeof payload, { vehicleId: string; registrationNumber: string; message: string }>('saveMyVehicle', payload),
  deleteMyVehicle: (payload: { vehicleId: string }) =>
    callApi<typeof payload, { message: string }>('deleteMyVehicle', payload),
  // SLA visibility & queue transparency
  saveSlaPolicy: (payload: { policy: SlaPolicy }) =>
    callApi<typeof payload, { policy: SlaPolicy; message: string }>('saveSlaPolicy', payload),
  getSlaPolicy: () =>
    callApi<Record<string, never>, { policy: SlaPolicy; configured: boolean }>('getSlaPolicy'),
  getSlaOverview: () => callApi<Record<string, never>, SlaOverview>('getSlaOverview'),
  getMyQueueStatus: (payload: { bookingId: string }) =>
    callApi<typeof payload, MyQueueStatus>('getMyQueueStatus', payload),
  setBookingQueuePriority: (payload: { bookingId: string; priority: number; reason?: string }) =>
    callApi<typeof payload, { message: string }>('setBookingQueuePriority', payload),
  // Device notifications (web push subscriptions are validated server-side)
  savePushSubscription: (payload: { subscription: { endpoint: string; keys: { p256dh: string; auth: string } } }) =>
    callApi<typeof payload, { subscriptionId: string; deliveryConfigured: boolean; message: string }>('savePushSubscription', payload),
  removePushSubscription: (payload: { endpoint: string }) =>
    callApi<typeof payload, { removed: boolean; message: string }>('removePushSubscription', payload),
  /** Alias kept for older clients. */
  deletePushSubscription: (payload: { endpoint: string }) =>
    callApi<typeof payload, { removed: boolean; message: string }>('deletePushSubscription', payload),

  // Resident preferences
  saveMyLocale: (payload: { locale: string }) =>
    callApi<typeof payload, { locale: string; message: string }>('saveMyLocale', payload),
  saveNotificationPreferences: (payload: {
    preferences: { bookingUpdates: boolean; documentReady: boolean; expiryReminders: boolean };
  }) =>
    callApi<typeof payload, { preferences: NotificationPreferences; message: string }>('saveNotificationPreferences', payload),

  // Indoor wayfinding
  saveWayfindingGraph: (payload: { basementId: string; graph: WayfindingGraphDoc | null }) =>
    callApi<typeof payload, { nodes: number; edges: number; message: string }>('saveWayfindingGraph', payload),
  getBasementMap: (payload: { basementId: string }) =>
    callApi<typeof payload, BasementMap | null>('getBasementMap', payload),

  saveOnboardingProgress: (payload: {
    role: string;
    reset?: boolean;
    started?: boolean;
    welcomeSeen?: boolean;
    currentStep?: number;
    currentStepId?: string | null;
    completedSteps?: string[];
    skipped?: boolean;
    completed?: boolean;
    checklist?: Record<string, boolean>;
    checklistDismissed?: boolean;
  }) => callApi<typeof payload, { onboarding: unknown; message: string }>('saveOnboardingProgress', payload),
  createStaffUser: (payload: { fullName: string; email: string; mobile: string; role: Role; password: string }) =>
    callApi<typeof payload, { uid: string; message: string }>('createStaffUser', payload),
  updateUser: (payload: Record<string, unknown>) =>
    callApi<typeof payload, { message: string }>('updateUser', payload),
  deleteUser: (payload: { userId: string }) =>
    callApi<typeof payload, { message: string }>('deleteUser', payload),

  // Settings, contact, maintenance
  saveSystemSettings: <K extends SettingsSection>(payload: {
    section: K;
    values:
      | GeneralSettings
      | BookingSettings
      | NotificationSettings
      | PermissionSettings;
  }) =>
    callApi<typeof payload, { section: K; message: string; values: Record<string, unknown> }>(
      'saveSystemSettings',
      payload,
    ),
  submitContactMessage: (payload: { name: string; email: string; phone?: string; subject: string; message: string }) =>
    callApi<typeof payload, { id: string; message: string }>('submitContactMessage', payload),
  runExpirySweep: () => callApi<Record<string, never>, SweepResult>('runExpirySweep'),
  updateContactMessage: (payload: { messageId: string; status: 'new' | 'resolved' }) =>
    callApi<typeof payload, { message: string }>('updateContactMessage', payload),
  replyToContactMessage: (payload: { messageId: string; subject?: string; body: string }) =>
    callApi<typeof payload, { sent: boolean; provider: string; error: string | null; message: string }>(
      'replyToContactMessage',
      payload,
    ),

  // Permission Management Centre
  getMyPermissions: () =>
    callApi<Record<string, never>, { role: Role; permissions: string[] }>('getMyPermissions'),
  getPermissionCentre: () =>
    callApi<Record<string, never>, PermissionCentreData>('getPermissionCentre'),
  saveRolePermissions: (payload: { role: Role; permissions: Record<string, boolean>; reason?: string }) =>
    callApi<
      typeof payload,
      { role: Role; granted: number; revoked: number; affectedUsers: number; message: string }
    >('saveRolePermissions', payload),
  saveUserPermissions: (payload: {
    userId: string;
    granted: string[];
    denied: string[];
    reason?: string;
  }) =>
    callApi<typeof payload, { userId: string; granted: number; denied: number; message: string }>(
      'saveUserPermissions',
      payload,
    ),
  savePermissionPreset: (payload: {
    presetId?: string;
    name: string;
    description?: string;
    permissions: string[];
  }) => callApi<typeof payload, { presetId: string; message: string }>('savePermissionPreset', payload),
  deletePermissionPreset: (payload: { presetId: string }) =>
    callApi<typeof payload, { message: string }>('deletePermissionPreset', payload),
  applyPermissionPreset: (payload: {
    presetId: string;
    target: 'role' | 'user';
    role?: Role;
    userId?: string;
  }) => callApi<typeof payload, { message: string }>('applyPermissionPreset', payload),

  // Parking eligibility
  saveParkingPolicy: (payload: { projectId?: string; bhkEntitlements: Record<string, number>; reason?: string }) =>
    callApi<typeof payload, { projectId: string | null; bhkEntitlements: Record<string, number>; message: string }>(
      'saveParkingPolicy',
      payload,
    ),

  // Residential units & automatic parking generation
  previewBlockParking: (payload: { blockId: string; distribution?: Record<string, number> | null }) =>
    callApi<typeof payload, ParkingPlan>('previewBlockParking', payload),
  saveBlockUnitConfig: (payload: { blockId: string; rows: ResidentialUnitRow[] }) =>
    callApi<typeof payload, { message: string; totalRequired: number; assignedBays: number }>(
      'saveBlockUnitConfig',
      payload,
    ),
  generateBlockParking: (payload: { blockId: string; distribution?: Record<string, number> | null }) =>
    callApi<
      typeof payload,
      { batchId: string; generated: number; byType: Record<string, number>; byBasement: Record<string, number>; message: string }
    >('generateBlockParking', payload),

  // Customer invitations
  createCustomerInvitation: (payload: {
    customerName: string;
    email: string;
    mobile: string;
    customerCode?: string;
    projectId: string;
    blockId: string;
    flatNumber: string;
    basementIds?: string[];
    bhkType?: string;
    maxEntitlement?: number;
    notes?: string;
  }) =>
    callApi<
      typeof payload,
      { invitationId: string; inviteUrl: string; customerCode: string; emailSent: boolean; warning: string | null; message: string }
    >('createCustomerInvitation', payload),
  resendCustomerInvitation: (payload: { invitationId: string }) =>
    callApi<typeof payload, { inviteUrl: string; emailSent: boolean; warning: string | null; message: string }>(
      'resendCustomerInvitation',
      payload,
    ),
  revokeCustomerInvitation: (payload: { invitationId: string; reason?: string }) =>
    callApi<typeof payload, { message: string }>('revokeCustomerInvitation', payload),
  getCustomerInvitationByToken: (payload: { token: string }) =>
    callApi<typeof payload, InvitationPreview>('getCustomerInvitationByToken', payload),
  activateCustomerInvitation: (payload: { token: string; password: string }) =>
    callApi<typeof payload, { email: string; message: string }>('activateCustomerInvitation', payload),

  // Developer system health
  getSystemHealth: () => callApi<Record<string, never>, SystemHealth>('getSystemHealth'),

  // Communication email preferences
  requestEmailChange: (payload: { newEmail: string }) =>
    callApi<typeof payload, { message: string; emailSent: boolean; warning: string | null }>('requestEmailChange', payload),
  cancelEmailChange: () =>
    callApi<Record<string, never>, { message: string }>('cancelEmailChange'),
  confirmEmailChange: (payload: { token: string }) =>
    callApi<typeof payload, { message: string }>('confirmEmailChange', payload),
};

// Re-export for convenience where callers want raw callApi with generics.
export type { BookingSettings, GeneralSettings, NotificationSettings, PermissionSettings };
