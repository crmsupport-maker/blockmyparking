import { httpsCallable } from 'firebase/functions';
import { functions } from './firebase';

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
 * Strongly-typed wrapper around a Firebase callable (Cloud Function).
 * All business mutations in BMP go through these callables.
 */
export async function callApi<TRequest = Record<string, unknown>, TResponse = unknown>(
  name: string,
  data?: TRequest,
): Promise<TResponse> {
  try {
    const fn = httpsCallable<TRequest, TResponse>(functions, name);
    const result = await fn((data ?? {}) as TRequest);
    return result.data;
  } catch (error) {
    throw toApiError(error);
  }
}

// ── Typed callable signatures ────────────────────────────────────────────────

import type {
  BookingSettings,
  BulkImportResult,
  DocumentDownload,
  GeneralSettings,
  NotificationSettings,
  PermissionSettings,
  PublicCatalogProject,
  ReassignResult,
  Role,
  SettingsSection,
  SweepResult,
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
};

// Re-export for convenience where callers want raw callApi with generics.
export type { BookingSettings, GeneralSettings, NotificationSettings, PermissionSettings };
