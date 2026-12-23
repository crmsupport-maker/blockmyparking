# BMP API Documentation

BMP exposes **65 callable functions** plus background triggers. There is no REST resource API:
every business operation is a callable.

## Transport

- **Vercel backend (free mode):** `POST /api/callables` with body `{ "name": "<function>", "data": { ... } }`.
- **Firebase backend:** `POST https://asia-south1-<project>.cloudfunctions.net/<function>` with body `{ "data": { ... } }`.
- **Local emulator:** `POST http://127.0.0.1:5001/<project>/asia-south1/<function>`.

Request headers:

```http
Content-Type: application/json
Authorization: Bearer <Firebase ID token>     # omit only for public functions
```

Success: `{ "result": <value> }` · Failure: `{ "error": { "status": "PERMISSION_DENIED", "message": "..." } }`

Error statuses map to Firebase `HttpsError` codes (`INVALID_ARGUMENT`, `UNAUTHENTICATED`,
`PERMISSION_DENIED`, `NOT_FOUND`, `FAILED_PRECONDITION`, `ALREADY_EXISTS`, `RESOURCE_EXHAUSTED`,
`ABORTED`, `INTERNAL`). Internal errors are logged server-side and return a generic message.

**Access notation:** `public` = no token; `active` = signed-in account with an active profile;
`owner` = the record's `userId` equals the caller (Viewers) or staff; `perm:<id>` = effective
permission from `functions/src/permissionRegistry.ts`.

---

## Authentication & account

| Function | Access | Input | Output |
| --- | --- | --- | --- |
| `registerCustomer` | signed-in Auth user without a profile | `fullName, mobile, customerCode, projectId, blockId, flatNumber` | `{ message }` |
| `updateMyProfile` | `active` Viewer (self) | `fullName, mobile, flatNumber` | `{ message }` |
| `requestEmailChange` | `active` | `newEmail` | `{ message, emailSent, warning }` |
| `confirmEmailChange` | `public` (single-use token) | `token` | `{ message }` |
| `cancelEmailChange` | `active` | – | `{ message }` |
| `getMyPermissions` | `active` | – | `{ role, permissions[] }` |

## Public catalog

| Function | Access | Input | Output |
| --- | --- | --- | --- |
| `getPublicCatalog` | `public` | – | `PublicCatalogProject[]` (active projects → blocks → basements, BHK policy) |
| `saveCatalogNode` | `perm:projects.manage` (project) / `perm:blocks.manage` (block) / `perm:basements.manage` (basement) | `type, id?, data` | `{ id, message }` |
| `deleteCatalogNode` | `perm:projects.delete` / `perm:blocks.delete` / `perm:basements.delete` | `type, id` | `{ message }` |

## Parking inventory

| Function | Access | Input | Output |
| --- | --- | --- | --- |
| `saveSlot` | `perm:parking_inventory.manage` | `slot{...}` | `{ id, message }` |
| `deleteSlot` | `perm:parking_inventory.delete` | `slotId` | `{ message }` |
| `bulkImportSlots` | `perm:parking_inventory.import` | `projectId, blockId, basementId, mode('skip'\|'update'), rows[]` | `BulkImportResult` |
| `overrideSlot` | `perm:parking_inventory.update` | `slotId, action('reserve'\|'mark_unavailable'\|'mark_available'\|'mark_occupied'), note?` | `{ status, message }` |
| `uploadLayoutReference` | `perm:parking_layouts.upload` (+ Editor toggle) | `basementId, fileName, contentType, base64` | `{ fileName, message }` |
| `getLayoutReference` | `perm:parking_layouts.download` | `basementId` | `{ fileName, contentType, base64 } \| null` |

## Booking engine

| Function | Access | Input | Output |
| --- | --- | --- | --- |
| `lockSlot` | Viewer | `slotId` | `{ slotId, expiresAt, parkingNumber, message }` |
| `releaseLock` | Owner or staff | `slotId` | `{ released, message }` |
| `createBooking` | Viewer | `slotId, termsAccepted, note?` | `{ bookingId, bookingRef, message }` |
| `startBookingReview` | `perm:booking_requests.review` (+ Editor toggle) | `bookingId` | `{ status, message }` |
| `addReviewNote` | same | `bookingId, note` | `{ message }` |
| `approveBooking` | `perm:booking_requests.approve` | `bookingId, note?` | `{ bookingId, allocationId, allocationRef, bookingRef, parkingNumber, status, letterGenerated, documentRef, warning, message }` |
| `rejectBooking` | `perm:booking_requests.reject` | `bookingId, reason` | `{ status, message }` |
| `cancelBooking` | Owner Viewer or Admin/Developer | `bookingId, reason?` | `{ status, message }` |
| `reassignBooking` | `perm:booking_requests.reassign` | `bookingId, newSlotId, note?` | `ReassignResult` |
| `swapBookingSlots` | `perm:booking_requests.reassign` | `bookingAId, bookingBId, note?` | `SwapResult` (atomic bay exchange, both letters regenerated) |
| `bulkReassignParking` | `perm:booking_requests.reassign` | `projectId, blockId?, moves[{bookingId, toSlotId}], note?` | `BulkReassignResult` (plan re-validated on fresh data inside one transaction; documents + QR verifications superseded; audit per move; letters regenerated after commit) |
| `setBookingQueuePriority` | `perm:booking_requests.manage` | `bookingId, priority(0–10), reason?` | `{ message }` (audit-logged) |
| `revokeAllocation` | `perm:allocations.revoke` | `bookingId, reason` | `{ status, message }` |

## SLA visibility & queue transparency

| Function | Access | Input | Output |
| --- | --- | --- | --- |
| `getMyQueueStatus` | Viewer, own booking only | `bookingId` | `MyQueueStatus` (position among comparable requests, stage, state, dueAt, estimateLabel) |
| `getSlaPolicy` | Signed in | – | `{ policy, configured }` |
| `saveSlaPolicy` | `perm:settings.update` | `policy` (targets, business hours, holidays, timezone) | `{ policy, message }` |
| `getSlaOverview` | `perm:booking_requests.read` | – | `SlaOverview` (aggregates only, no resident identities) |

## Device notifications (web push)

| Function | Access | Input | Output |
| --- | --- | --- | --- |
| `savePushSubscription` | Viewer | `subscription{endpoint, keys{p256dh, auth}}` | `{ subscriptionId, deliveryConfigured, message }` |
| `removePushSubscription` | Viewer, own subscription | `endpoint` | `{ removed, message }` |
| `deletePushSubscription` | Alias of `removePushSubscription` (older clients) | `endpoint` | `{ removed, message }` |

Delivery uses `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` (names only; key material is deployment configuration and never committed). Without the key pair, subscriptions are still stored and in-app notifications plus email keep working.

## Resident preferences

| Function | Access | Input | Output |
| --- | --- | --- | --- |
| `saveMyLocale` | Signed in, own profile | `locale('en'\|'hi'\|'gu'\|'mr')` | `{ locale, message }` |
| `saveNotificationPreferences` | Signed in, own profile | `preferences{bookingUpdates, documentReady, expiryReminders}` | `{ preferences, message }` |

## Indoor wayfinding

| Function | Access | Input | Output |
| --- | --- | --- | --- |
| `saveWayfindingGraph` | `perm:parking_layouts.manage` | `basementId, graph{nodes[], edges[]} \| null` | `{ nodes, edges, message }` (sanitised and bounded server-side) |
| `getBasementMap` | Signed in; Viewers scoped to their project/block | `basementId` | `{ basementName, levels[], ramps[], wayfinding } \| null` (latest published reconstruction only) |

## Documents

| Function | Access | Input | Output |
| --- | --- | --- | --- |
| `generateAllotmentLetter` | `perm:documents.generate` | `bookingId, note?` | `{ documentId, docRef, version, fileName, message }` |
| `getDocumentDownload` | `active`; Viewer `owner` + active doc, Editor uploader-only, Admin/Developer all | `documentId` | `{ documentId, docRef, fileName, mimeType, size, base64 }` |
| `getDocumentDownloadUrl` | same checks (R2 only) | `documentId` | `{ url, expiresInSeconds }` |
| `uploadCustomerDocument` | `perm:documents.upload` (+ Editor toggle) | `userId, label, fileName, contentType, base64` | `{ documentId, docRef, message }` |
| `createCustomerDocumentUpload` | same (R2 only) | `userId, label, fileName, contentType, size` | `{ uploadUrl, objectKey, expiresInSeconds }` |
| `finalizeCustomerDocumentUpload` | same (R2 only) | `userId, objectKey, label, fileName` | `{ documentId, docRef, message }` |

## Users, team and roles

| Function | Access | Input | Output |
| --- | --- | --- | --- |
| `createStaffUser` | assignable roles (Admin→Editor; Developer→Editor/Admin/Developer) | `fullName, email, mobile, role, password` | `{ uid, message }` |
| `updateUser` | `canManageUser` matrix | `userId` + editable fields (`fullName, mobile, customerCode, flatNumber, bhkType, projectId, blockId, role, status, ...`) | `{ message }` |
| `deleteUser` | Admin/Developer with `canManageUser` | `userId` | `{ message }` |

## Permissions, settings, eligibility and units

| Function | Access | Input | Output |
| --- | --- | --- | --- |
| `saveSystemSettings` | section-specific RBAC | `section('general'\|'booking'\|'notifications'\|'permissions'), values` | `{ section, message, values }` |
| `getPermissionCentre` | `perm:permissions.read` | – | `{ roleMatrix, roleDefaults, presets, updatedAt, updatedByName }` |
| `saveRolePermissions` | `perm:permissions.manage` | `role('admin'\|'editor'\|'viewer'), permissions, reason?` | `{ role, granted, revoked, affectedUsers, message }` |
| `saveUserPermissions` | `perm:permissions.manage` | `userId, granted[], denied[], reason?` | `{ userId, granted, denied, message }` |
| `savePermissionPreset` | `perm:permissions.manage` | `presetId?, name, description?, permissions[]` | `{ presetId, message }` |
| `deletePermissionPreset` | `perm:permissions.manage` | `presetId` | `{ message }` |
| `applyPermissionPreset` | `perm:permissions.manage` | `presetId, target('role'\|'user'), role?, userId?` | `{ message }` |
| `saveParkingPolicy` | `perm:eligibility_rules.update` | `projectId?, bhkEntitlements, reason?` | `{ projectId, bhkEntitlements, message }` |
| `previewBlockParking` | `perm:parking_inventory.read` | `blockId, distribution?` | `ParkingPlan` |
| `saveBlockUnitConfig` | `perm:blocks.update` | `blockId, rows[]` | `{ message, totalRequired, assignedBays }` |
| `generateBlockParking` | `perm:blocks.update` | `blockId, distribution?` | `{ batchId, generated, byType, byBasement, message }` |

## 3D models and layout import

| Function | Access | Input | Output |
| --- | --- | --- | --- |
| `upload3DModel` | `perm:parking_layouts.upload` (+ Editor toggle) | `basementId, fileName, contentType, base64` | `{ fileName, size, message }` |
| `get3DModel` | `perm:parking_layouts.read` | `basementId` | `{ fileName, contentType, size, base64, updatedAt } \| null` |
| `delete3DModel` | `perm:parking_layouts.manage` | `basementId` | `{ message }` |
| `saveParking3DMapping` | `perm:parking_layouts.manage` | `basementId, mapping{slotId: anchor\|null}` | `{ updated, cleared, message }` |
| `suggestParking3DMapping` | `perm:parking_layouts.manage` | `basementId, nodes[{name,x?,y?,z?,meshCount?,vertexCount?}], parkingNumbers[]` | `{ matches[{parkingNumber,nodeName,confidence}], model, message }` |
| `createLayoutImport` | `perm:parking_layouts.upload` (+ Editor toggle) | `basementId, fileName, mimeType, base64` | `{ importId, format, parser, levels, warnings, message }` |
| `listLayoutImports` | `perm:parking_layouts.read` | `basementId` | `{ imports[] }` |
| `getLayoutImport` | `perm:parking_layouts.read` | `importId` | import record |
| `saveLayoutImportEdits` | `perm:parking_layouts.manage` | `importId, levels[]` | `{ message, levels, bays }` |
| `publishLayoutImport` | `perm:parking_layouts.manage` | `importId, mappings{bayId: slotId\|null}` | `{ mapped, message }` |

## Customer invitations

| Function | Access | Input | Output |
| --- | --- | --- | --- |
| `createCustomerInvitation` | `perm:customer_invitations.create` | `customerName, email, mobile, customerCode?, projectId, blockId, flatNumber, basementIds?, bhkType?, maxEntitlement?, notes?` | `{ invitationId, inviteUrl, customerCode, emailSent, warning, message }` |
| `resendCustomerInvitation` | `perm:customer_invitations.manage` | `invitationId` | `{ inviteUrl, emailSent, warning, message }` |
| `revokeCustomerInvitation` | `perm:customer_invitations.revoke` | `invitationId, reason?` | `{ message }` |
| `getCustomerInvitationByToken` | `public` (rate limited) | `token` | `InvitationPreview` |
| `activateCustomerInvitation` | `public` (single-use token) | `token, password` | `{ email, message }` |

## Support, maintenance and health

| Function | Access | Input | Output |
| --- | --- | --- | --- |
| `submitContactMessage` | `public` (rate limited) | `name, email, phone?, subject, message` | `{ id, message }` |
| `updateContactMessage` | `perm:contact_messages.update` | `messageId, status('new'\|'resolved')` | `{ message }` |
| `runExpirySweep` | `perm:maintenance.run` | – | `SweepResult & { message }` |
| `getSystemHealth` | `perm:security.read` (Developer only by default) | – | `SystemHealth` |

## Non-public triggers

| Trigger | Type | Purpose |
| --- | --- | --- |
| `expireStaleHolds` | scheduled (Firebase only) | Releases expired holds/requests and retries missing letters every 5 minutes |
| `onNotificationCreated` | Firestore trigger (Firebase only) | Delivers queued notification email with claim/retry protection |

On the Vercel backend the sweep runs through `/api/cron/sweep` (Bearer `CRON_SECRET`) and queued emails are drained inline after each callable.

## Client-read collections

The frontend also reads Firestore directly (rules apply): `users` (own/staff), active `projects`/`blocks`/`basements`, scoped active `parkingSlots`, own or staff `bookings`/`allocations`/`documents`, own `notifications`, staff `systemSettings`, Admin `auditLogs`/`contactMessages`/`customerInvitations`. `pushSubscriptions` are never readable by clients. All writes are denied except marking one's own notification read.
