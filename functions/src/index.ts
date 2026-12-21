/**
 * BMP — Block My Parking: Cloud Functions entrypoint.
 *
 * Every business write goes through one of these callables (or triggers) and
 * runs with the Admin SDK after server-side RBAC + validation. Firestore and
 * Storage security rules deny client writes to all business collections.
 */

// ── Catalog & projects ──────────────────────────────────────────────────────
export {
  getPublicCatalog,
  saveCatalogNode,
  deleteCatalogNode,
} from './catalog';

// ── Inventory & layout references ───────────────────────────────────────────
export {
  saveSlot,
  deleteSlot,
  bulkImportSlots,
  overrideSlot,
  uploadLayoutReference,
  getLayoutReference,
} from './inventory';

// ── Booking engine ──────────────────────────────────────────────────────────
export {
  lockSlot,
  releaseLock,
  createBooking,
  startBookingReview,
  addReviewNote,
  approveBooking,
  rejectBooking,
  cancelBooking,
  reassignBooking,
  revokeAllocation,
} from './booking';

// ── Documents (PDF allotment letters, private downloads) ───────────────────
export {
  generateAllotmentLetter,
  getDocumentDownload,
  uploadCustomerDocument,
} from './documents';

// ── Users & registration ────────────────────────────────────────────────────
export {
  registerCustomer,
  updateMyProfile,
  createStaffUser,
  updateUser,
  deleteUser,
} from './users';

// ── Settings, contact & maintenance ─────────────────────────────────────────
export { saveSystemSettings } from './settingsFns';
export { submitContactMessage, updateContactMessage } from './misc';
export { expireStaleHolds, runExpirySweep } from './triggers';

// ── Firestore / scheduled triggers ──────────────────────────────────────────
export { onNotificationCreated } from './email';
