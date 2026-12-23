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
  getDocumentDownloadUrl,
  uploadCustomerDocument,
  createCustomerDocumentUpload,
  finalizeCustomerDocumentUpload,
} from './documents';
export { verifyAllotmentLetter } from './verification';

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
export { submitContactMessage, updateContactMessage, replyToContactMessage } from './misc';
export { expireStaleHolds, runExpirySweep } from './triggers';

// ── Permission Management Centre ────────────────────────────────────────────
export {
  getPermissionCentre,
  getMyPermissions,
  saveRolePermissions,
  saveUserPermissions,
  savePermissionPreset,
  deletePermissionPreset,
  applyPermissionPreset,
} from './permissionCentre';

// ── BHK parking eligibility ─────────────────────────────────────────────────
export { saveParkingPolicy } from './eligibility';

// ── Household vehicles (multi-bay entitlements) ─────────────────────────────
export { saveMyVehicle, deleteMyVehicle } from './vehicles';

// ── SLA visibility & queue transparency ─────────────────────────────────────
export { saveSlaPolicy, getSlaPolicy, getSlaOverview, getMyQueueStatus, setBookingQueuePriority } from './slaFns';

// ── Reassignment & swap centre ──────────────────────────────────────────────
export { swapBookingSlots } from './reassignment';
export { bulkReassignParking } from './bulkReassignment';

// ── Device notifications (web push subscriptions) ───────────────────────────
export { savePushSubscription, removePushSubscription, deletePushSubscription } from './pushFns';

// ── Resident preferences (language & notification categories) ───────────────
export { saveMyLocale, saveNotificationPreferences } from './preferences';

// ── Indoor wayfinding configuration & resident map data ─────────────────────
export { saveWayfindingGraph, getBasementMap } from './wayfindingFns';

// ── Residential units & automatic parking generation ───────────────────────
export { previewBlockParking, saveBlockUnitConfig, generateBlockParking } from './units';

// ── 3D parking models ───────────────────────────────────────────────────────
export {
  upload3DModel,
  get3DModel,
  delete3DModel,
  saveParking3DMapping,
  suggestParking3DMapping,
} from './threeD';

// ── Universal layout import ─────────────────────────────────────────────────
export {
  createLayoutImport,
  listLayoutImports,
  getLayoutImport,
  getLayoutImportSource,
  saveLayoutImportEdits,
  publishLayoutImport,
  readLayoutLabels,
} from './layoutImport';

// ── First-login onboarding ──────────────────────────────────────────────────
export { saveOnboardingProgress } from './onboarding';

// ── Developer system health ─────────────────────────────────────────────────
export { getSystemHealth } from './health';

// ── Customer invitations ────────────────────────────────────────────────────
export {
  createCustomerInvitation,
  resendCustomerInvitation,
  revokeCustomerInvitation,
  getCustomerInvitationByToken,
  activateCustomerInvitation,
} from './invitations';

// ── Communication email preferences ─────────────────────────────────────────
export { requestEmailChange, confirmEmailChange, cancelEmailChange } from './emailPreferences';

// ── Firestore / scheduled triggers ──────────────────────────────────────────
export { onNotificationCreated } from './email';
