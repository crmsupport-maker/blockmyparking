# BMP Database Schema

Cloud Firestore (default database) with flat top-level collections. Document types are defined in
`functions/src/types.ts` and `src/types/index.ts`; security is in `firestore.rules`.

```text
projects ──< blocks ──< basements ──< parkingSlots ──< bookings >── allocations
                                        │                  │
                                        └──── documents <───┘
users ──< bookings / allocations / documents / notifications
systemSettings (general, booking, notifications, permissions, rolePermissions, eligibility, sla)
customerInvitations · permissionPresets · layoutImports · contactMessages
counters · rateLimits · fileBlobs · pushSubscriptions (server-only)
```

## users
| Field | Type | Notes |
| --- | --- | --- |
| `uid` | string | = Auth uid (doc id) |
| `email`, `fullName`, `mobile` | string | Login email and profile |
| `customerCode` | string \| null | BMP customer ID |
| `role` | `viewer\|editor\|admin\|developer` | Authoritative (also in custom claims) |
| `status` | `active\|disabled` | Checked on every callable |
| `projectId/projectName`, `blockId/blockName`, `flatNumber` | string \| null | Residence |
| `bhkType` | string \| null | e.g. `3 BHK` |
| `preferredEmail`, `pendingEmail`, `emailChange` | mixed | Verified communication email |
| `activeBookingCount` | number | Pending requests |
| `allocatedSlotCount` | number | Active allocated bays |
| `lastLockSlotId` | string \| null | Current temporary hold |
| `permissionOverrides` | `{granted[], denied[]}` \| null | Developer-managed |
| `locale` | string \| null | Interface language (`en\|hi\|gu\|mr`), written via `saveMyLocale` |
| `notificationPrefs` | `{bookingUpdates, documentReady, expiryReminders}` \| null | Push categories, written via `saveNotificationPreferences` |
| `invitationId`, `disabledReason`, timestamps | mixed | |

## projects · blocks · basements
- `projects/{id}`: `name, code, description, address, city, status, parkingPolicy{bhkEntitlements}, timestamps, createdBy/updatedBy`.
- `blocks/{id}`: `projectId, name, code, description, status, residentialConfig{rows[], updatedAt/By/Name}, inventoryGeneration{lockedAt/By, lastGeneratedAt, lastBatchId}, timestamps`.
- `basements/{id}`: `projectId, blockId, name, code, level, description, status, capacity, layoutReference{path,fileName,contentType,size,updatedAt,updatedBy,storageProvider}, threeDModel{...}, layoutReconstruction{importId, levels[], publishedAt, updatedAt, updatedBy}, wayfinding{nodes[{id,x,z,level,kind,label?,accessible?}], edges[{from,to,kind,blocked?}], updatedAt, updatedBy, updatedByName}, timestamps`.

## parkingSlots
`id, parkingId, projectId, blockId, basementId, parkingNumber, slotType, floorOrZone, row, col, dimensions, notes, status (available|locked|pending|approved|allocated|occupied|reserved|unavailable), isActive, lockedBy/At/ExpiresAt, pendingUserId/pendingExpiresAt, activeBookingId, allocatedTo/Name/At, allocationId, statusNote/At/By, unitType, residentialUnitNumber, generatedFromConfig, generationBatchId, layoutImportId, model3d{x,y,z,nodeName}, timestamps, createdBy/updatedBy`.

## bookings
`bookingRef (BMP-YYYY-NNNNNN), userId, customer snapshot (name/email/communicationEmail/mobile/code), project/block/basement snapshots, slotId, parkingNumber, slotType, floorOrZone, dimensions, flatNumber, note, status (submitted|pending_review|approved|rejected|expired|cancelled|allocated|occupied), isActive, queuePriority (manual 0–10 priority, audit-logged), allocationId/Ref, documentId/Ref, rejectionReason, cancellationReason, createdAt/updatedAt/submittedAt, expiresAt, reviewedAt/By/Name, approvedAt/By/Name, timeline[]`.

## allocations
`allocationRef (ALC-YYYY-NNNNNN), bookingId/Ref, userId, customer snapshot, project/block/basement, slotId, parkingNumber, slotType, flatNumber, status (active|revoked|transferred), allocatedAt/By/Name, releasedAt/By, releaseReason, replacedByAllocationId, supersedesAllocationId, documentId, timestamps`.

## documents
`docRef (BMP/AL/... or BMP/DOC/YYYY/NNNNN), type (allotment_letter|customer_document), label, userId, bookingId, allocationId, projectId/Name, slotId, parkingNumber, version, status (active|superseded|revoked), fileName, mimeType, size, storagePath, storageProvider, uploadStatus, generatedAt/By/Name, supersededAt, revokedAt/Reason, createdAt`.

## notifications
`userId, type, title, message, bookingId, documentId, slotId, parkingNumber, read, readAt, createdAt, email{to,subject,html,text,status(pending|sending|sent|failed|skipped),provider,sentAt,error,attempts,lastAttemptAt,claimedAt,nextRetryAt}, pushState(pending|sent|skipped|failed), pushAttempts, pushSummary, pushUpdatedAt`.

## auditLogs
`actor{uid,name,role}, action, entityType, entityId, projectId, summary, metadata, request{ip,userAgent}, createdAt`. Append-only; Admin/Developer read only.

## systemSettings
- `general`: orgName, supportEmail, supportPhone, signatoryName/Title, letterPrefix, termsAndConditions.
- `booking`: lockDurationMinutes, pendingExpiryHours, maxActiveRequestsPerUser, allowCustomerCancelPending, autoExpireEnabled.
- `notifications`: emailProvider, emailFrom, emailFromName, notifyOnSubmit/Approve/Reject/Letter/Expiry.
- `permissions`: editorCanManageInventory/ReviewBookings/UploadDocuments/ViewReports.
- `rolePermissions`: `matrix{role: {permissionId: boolean}}`, updatedBy/At/Name.
- `eligibility`: global BHK fallback `bhkEntitlements`.
- `sla`: acknowledgementMinutes, decisionMinutes, businessHoursOnly, businessHours{startHour,endHour,days}, holidays[], timezoneOffsetMinutes, updatedBy/At/Name.

## customerInvitations
`tokenHash (SHA-256 only), customerName, email, mobile, customerCode, project/block/flat, basementIds/Names, bhkType, maxEntitlement, notes, status (draft|sent|opened|activated|booking_submitted|completed|expired|revoked), createdBy/Name, createdAt/updatedAt, expiresAt, sentAt, openedAt, activatedAt, usedAt, revokedAt/Reason, userId, bookingId, emailLogs[]`.

## permissionPresets
`name, description, permissions[], createdBy/Name, updatedBy/Name, createdAt/updatedAt`.

## layoutImports
`basementId/Name, projectId, blockId, fileName, mimeType, size, storagePath, storageProvider, format, parser, status (ready|needs_review|published|failed), levels[]{id,name,index,bays[]{id,label,x,z,width,depth,rotation,confidence},structures[]{id,type,x,z,width,depth,height,rotation}}, warnings[], summary, scaleNote, createdBy/Name, createdAt/updatedAt, publishedAt/By/Name`.

## contactMessages
`name, email, phone, subject, message, status (new|resolved), source, createdAt, resolvedAt, resolvedByName`.

## Server-only collections
- `counters/{bookingRef|allocationRef|documentRef|docVersion_<bookingId>|customerDocumentRef|customerRef}`: `{ seq }` used inside transactions.
- `rateLimits/{key_action}`: `{ count, windowStart, updatedAt }` sliding windows.
- `fileBlobs/{sha256(path)[0..40]}` + `parts/*`: chunked file bytes when `FILE_STORAGE=firestore`. Denied to all clients.
- `pushSubscriptions/{sha256(endpoint)[0..32]}`: `{ userId, endpoint, keys{p256dh,auth}, userAgent, createdAt, updatedAt }`. Written only by the push callables; never readable by clients.

## Auth custom claims
`{ role, status }` for everyone; Viewers also carry `{ projectId, blockId }` so parking reads can be scoped without per-document lookups. Claims are derived from the profile and refreshed when stale.

## Indexes (`firestore.indexes.json`)
1. `parkingSlots`: status + lockExpiresAt
2. `parkingSlots`: lockedBy + status
3. `parkingSlots`: projectId + blockId + isActive
4. `parkingSlots`: projectId + blockId + basementId + isActive
5. `bookings`: status + expiresAt
6. `bookings`: userId + isActive
7. `bookings`: projectId + isActive
8. `notifications`: userId + createdAt desc
9. `notifications`: pushState + createdAt asc (web push drain)

## Key data flows
- **Booking:** `lockSlot` (slot transaction) → `createBooking` (slot pending, booking submitted, counter) → review → `approveBooking` (allocation + slot allocated + user counters) → letter document.
- **Letter:** counter `docVersion_<bookingId>` and `documentRef` → PDF in storage → `documents` record → notification.
- **Invitation:** hashed token → activation transaction creates `users/{uid}` and marks the invitation used.
- **Permissions:** profile role + `rolePermissions.matrix` + `permissionOverrides` → effective set on every request.
- **Layout import:** original file in storage → parsed `layoutImports` record → Developer mapping → slots/`basements.layoutReconstruction`.
