# Architecture

BMP — Block My Parking is a single-page React application backed by Firebase. The guiding rule is
simple: **clients read live data from Firestore, and every business write is a Cloud Function
callable**. There is no custom server to operate and no client-trusted authorization.

---

## 1. High-level shape

```text
┌──────────────────────────────────────────────────────────────────────────┐
│  Browser (React 19 + Vite 8 + Tailwind v4)                               │
│                                                                          │
│  Route guards ──▶ Portal / Editor / Admin / Developer shells             │
│  AuthContext (Firebase ID token + Firestore users/{uid} profile)         │
│  Live read hooks: useSlots, useBookings, useUsers, useNotifications, …   │
│  Write path: src/lib/api.ts → httpsCallable(functions, 'asia-south1')    │
└───────────────┬───────────────────────────────────┬──────────────────────┘
                │ reads (onSnapshot / getDoc)      │ callables
                ▼                                   ▼
┌──────────────────────────────┐    ┌──────────────────────────────────────┐
│ Firestore (Security Rules)   │    │ Cloud Functions v2 (asia-south1)     │
│ • live listeners, scoped     │◀──▶│ • verify ID token → load users/{uid} │
│   reads only                 │    │ • RBAC matrix + per-action guards    │
│ • only client write: own     │    │ • validation, rate limits, txns      │
│   notification read flag     │    │ • audit logs + notifications         │
└──────────────────────────────┘    │ • Admin SDK writes to Firestore +    │
                                    │   private Storage bucket             │
                                    └───────────────┬──────────────────────┘
                                                    │ triggers
                              ┌─────────────────────┴─────────────────────┐
                              │ onNotificationCreated (Firestore trigger) │
                              │   → email provider (console/resend/sendgrid)
                              │ expireStaleHolds (schedule every 5 min)    │
                              │   → runSweep()                            │
                              └───────────────────────────────────────────┘
```

- **Storage is fully private** (`storage.rules` denies every client read/write). PDFs, customer
  documents and layout images only move through callables.
- **Firestore rules** (`firestore.rules`) deny every business write and scope reads:
  - Residents read only their own `users/{uid}`, `bookings`, `allocations`, `documents`,
    `notifications`, plus **active** catalog nodes and **active** parking slots.
  - Editors/Admins/Developers (staff, checked via the `role` custom claim) read all business data
    except `auditLogs`, `systemSettings` and `contactMessages`, which are restricted to
    Admin/Developer (and staff for settings).
  - `counters`, `rateLimits` and any unmatched path are denied outright.
- **Authoritative role/status** for every callable is the Firestore profile `users/{uid}`, loaded
  by `getActor()` (`functions/src/guards.ts`). Claims exist so Security Rules and navigation work;
  the backend never reads a role from the request body.

---

## 2. Data model

All collections are top-level. Documents carry a few denormalised display names (project, block,
basement, customer) so queue and report screens need no joins.

| Collection | Doc id | Key fields | Written by |
| --- | --- | --- | --- |
| `users` | Auth `uid` | `fullName`, `email`, `mobile`, `customerCode`, `role`, `status` (`active`/`disabled`), `projectId/Name`, `blockId/Name`, `flatNumber`, `activeBookingCount`, `lastLockSlotId`, `disabledReason`, timestamps | `registerCustomer`, `updateMyProfile`, `createStaffUser`, `updateUser`, `deleteUser`, booking engine |
| `projects` | auto | `name`, `code`, `description`, `address`, `city`, `status` (`active`/`inactive`) | `saveCatalogNode` |
| `blocks` | auto | `projectId`, `name`, `code`, `description`, `status` | `saveCatalogNode` |
| `basements` | auto | `projectId`, `blockId`, `name`, `code`, `level`, `description`, `status`, `layoutReference` (`path`, `fileName`, `contentType`, `size`, `updatedAt`, `updatedBy`) | `saveCatalogNode`, `uploadLayoutReference` |
| `parkingSlots` | auto | `parkingId` (`<basementId>__<number>` style uniqueness key), `projectId`, `blockId`, `basementId`, `parkingNumber`, `slotType`, `floorOrZone`, `row`, `col`, `dimensions`, `notes`, `status`, `isActive`, `lockedBy/At/ExpiresAt`, `pendingUserId/pendingExpiresAt`, `activeBookingId`, `allocatedTo/Name/At`, `allocationId`, `statusNote`, `statusUpdatedAt/By` | `saveSlot`, `deleteSlot`, `bulkImportSlots`, `overrideSlot`, booking engine, sweep |
| `bookings` | auto | `bookingRef`, customer snapshot, catalog snapshot (`projectId`, `blockId`, `basementId`, names), `slotId`, `parkingNumber`, `slotType`, `note`, `status`, `isActive`, `allocationId/Ref`, `documentId/Ref`, `rejectionReason`, `cancellationReason`, `expiresAt`, review/approval timestamps + actors, `timeline[]` | `createBooking`, review/decide callables, sweep |
| `allocations` | auto | `allocationRef`, booking + customer + slot snapshots, `status` (`active`/`revoked`/`transferred`), `allocatedAt/By/Name`, `releasedAt/By`, `releaseReason`, `replacedByAllocationId`, `supersedesAllocationId`, `documentId` | `approveBooking`, `reassignBooking`, `revokeAllocation` |
| `documents` | auto | `docRef`, `type` (`allotment_letter`/`customer_document`), `label`, `userId`, `bookingId`, `allocationId`, project/slot snapshot, `version`, `status` (`active`/`superseded`/`revoked`), `fileName`, `mimeType`, `size`, `storagePath`, `generatedAt/By/Name`, revocation fields | `generateAllotmentLetter`, `uploadCustomerDocument`, booking callables |
| `notifications` | auto | `userId`, `type`, `title`, `message`, optional `bookingId`/`documentId`/`slotId`/`parkingNumber`, `read`, `readAt`, `createdAt`, `email` payload | Functions (create); owner may update `read`/`readAt` |
| `auditLogs` | auto | `actor` (`uid`, `name`, `role`), `action`, `entityType`, `entityId`, `projectId`, `summary`, `metadata`, `createdAt` | every privileged/system mutation |
| `systemSettings` | `general`, `booking`, `notifications`, `permissions` | see §7 | `saveSystemSettings` |
| `contactMessages` | auto | `name`, `email`, `phone`, `subject`, `message`, `status` (`new`/`resolved`), `source`, `createdAt` | `submitContactMessage`, `updateContactMessage` |
| `counters` | `bookingRef`, `allocationRef`, `documentRef`, `docVersion_<bookingId>`, `customerDocumentRef` | `{ value: number }` | transactions in Functions only |
| `rateLimits` | `<key>_<action>` | sliding window `{ count, windowStart, updatedAt }` | `consumeRateLimit` only |

### Reference formats

| Entity | Format | Example |
| --- | --- | --- |
| Booking | `BMP-<YYYY>-<6 digits>` | `BMP-2026-000004` |
| Allocation | `ALC-<YYYY>-<6 digits>` | `ALC-2026-000001` |
| Allotment letter | `<letterPrefix>/<projectCode>/<YYYY>/<5 digits>/V<version>` | `BMP/AL/PALM/2026/00001/V1` |
| Customer document | `BMP/DOC/<YYYY>/<5 digits>` | `BMP/DOC/2026/000001` |

Numbers come from transactional `counters` documents; years use `Asia/Kolkata`.

### Status vocabularies

- **Bay (`parkingSlots.status`)**: `available`, `locked`, `pending`, `approved`, `allocated`,
  `occupied`, `reserved`, `unavailable`. Inactive bays (`isActive: false`) are forced to
  `unavailable` regardless of their lifecycle state.
- **Request (`bookings.status`)**: `submitted`, `pending_review`, `approved`, `rejected`,
  `expired`, `cancelled`, `allocated`, `occupied`.
- **Active request statuses**: `submitted` and `pending_review` (they count against
  `maxActiveRequestsPerUser`). `approved`, `allocated` and `occupied` are post-approval states.

Legend colours in the UI: green **Available**, yellow **Temporarily locked**, blue **Pending
approval**, red **Allocated / Unavailable**, grey **Reserved**.

---

## 3. Cloud Functions

All functions are exported from `functions/src/index.ts`, wrapped by `defineCallable()`
(`https.ts`) so region `asia-south1` is always applied and thrown errors are normalised to
`HttpsError`. TypeScript compiles to `functions/lib` (CommonJS), which the emulator and deploy
both load.

### Callable catalogue

| Callable | File | Guard | Rate limit | What it does |
| --- | --- | --- | --- | --- |
| `getPublicCatalog` | `catalog.ts` | none (public, unauthenticated) | — | Active projects → blocks → basements for landing/registration; each basement includes its available bay count. |
| `saveCatalogNode` | `catalog.ts` | `projects.manage` (projects) / `catalog.manage` (blocks, basements) | — | Create or update a project, block or basement; validates unique code and parent references. |
| `deleteCatalogNode` | `catalog.ts` | `projects.delete` (project, Developer only) / `catalog.manage` (block/basement) | — | Deletes an empty node (refuses when bays or child nodes exist). |
| `saveSlot` | `inventory.ts` | `inventory.manage` (+ Editor permission flag) | — | Creates or edits a bay (number, type, zone, row, col, dimensions, notes). Enforces unique parking number per basement. |
| `deleteSlot` | `inventory.ts` | `inventory.delete` | — | Permanently deletes an Available/Unavailable bay with no active booking or allocation. |
| `bulkImportSlots` | `inventory.ts` | `inventory.import` | — | Upserts up to 2000 parsed rows in a basement; returns inserted/updated/skipped/error stats. |
| `overrideSlot` | `inventory.ts` | `slot.override` | — | Manual status override: `reserve`, `mark_unavailable`, `mark_available`, `mark_occupied` with a mandatory note and transition checks. |
| `uploadLayoutReference` | `inventory.ts` | `inventory.manage` (+ flag) | — | Stores a JPEG/PNG/WebP (≤ 2 MB) in private Storage and records it on the basement. |
| `getLayoutReference` | `inventory.ts` | `inventory.manage` (+ flag) | — | Returns base64 image bytes + metadata for the in-app/preview download. |
| `lockSlot` | `booking.ts` | active Viewer | 40 / 10 min | Transactionally holds an `available` bay for `lockDurationMinutes`; one active hold per resident. |
| `releaseLock` | `booking.ts` | active user (own hold) or staff | — | Releases a temporary hold before submission. |
| `createBooking` | `booking.ts` | active Viewer | 20 / hour | Converts own unexpired hold into a `submitted` request (requires `termsAccepted: true`); applies `maxActiveRequestsPerUser` and pending expiry. |
| `startBookingReview` | `booking.ts` | `bookings.review` (+ Editor flag) | — | `submitted` → `pending_review`; records reviewer and timeline event. |
| `addReviewNote` | `booking.ts` | `bookings.review` (+ Editor flag) | — | Appends an internal review note to the booking timeline. |
| `approveBooking` | `booking.ts` | `bookings.decide` | — | Transaction: `approved` → active allocation, bay `allocated`, customer/booking links; then generates the PDF allotment letter. 120 s timeout. |
| `rejectBooking` | `booking.ts` | `bookings.decide` | — | Rejects a `submitted`/`pending_review` request with a reason, releases bay and active-request count, notifies resident. |
| `cancelBooking` | `booking.ts` | owner Viewer (when `allowCustomerCancelPending`) or `bookings.decide` | — | Cancels a pending request, releases the bay; residents cancelling their own request are not sent a redundant cancel notification. |
| `reassignBooking` | `booking.ts` | `bookings.reassign` | — | Moves an active allocation to another available bay, marks old allocation `transferred`, issues a new allocation + revised letter. 120 s timeout. |
| `revokeAllocation` | `booking.ts` | `allocations.revoke` | — | Revokes an active allocation, releases the bay, marks the letter revoked and notifies the resident. |
| `generateAllotmentLetter` | `documents.ts` | `documents.generate` | — | Issues/retries the PDF letter for an approved/allocated booking (new version supersedes previous). |
| `getDocumentDownload` | `documents.ts` | any active user; a resident may only download their own `active` document, staff may download any | — | Returns base64 bytes + filename for a private document (allotment letter or customer document) after the ownership/status check. |
| `uploadCustomerDocument` | `documents.ts` | `documents.upload` (+ Editor flag) | — | Stores a customer PDF/image (≤ 3 MB: pdf, jpeg, png, webp) in private Storage, creates an `active` document and notifies the customer. |
| `registerCustomer` | `users.ts` | signed-in Auth user without a profile | 10 / hour | Creates the caller's own `viewer` profile + `{ role: 'viewer', status: 'active' }` claims. Never accepts a role. |
| `updateMyProfile` | `users.ts` | active Viewer | — | Lets a resident edit their own name, mobile and flat number only. |
| `createStaffUser` | `users.ts` | `assignableRoles(actor.role)` — Admin → Editor only; Developer → Editor/Admin/Developer | 30 / hour | Creates a Firebase Auth account plus `users/{uid}` profile and `{ role, status: 'active' }` claims for a new staff member. |
| `updateUser` | `users.ts` | non-Viewer; `canManageUser()` matrix | — | Edits profile fields, assigns assignable roles, enables/disables (sets Auth `disabled` flag + claims), clears passwords. |
| `deleteUser` | `users.ts` | `users.delete` (Developer only) | — | Deletes the Auth user and Firestore profile (blocked when the account still has active booking/allocation records). |
| `saveSystemSettings` | `settingsFns.ts` | per section (see §7) | — | Validates and saves `general`, `booking` (limited vs full), `notifications` or `permissions`. |
| `submitContactMessage` | `misc.ts` | none (public) | 5 / 10 min per IP hash; 8 / hour per email hash | Validates and stores a landing-page contact enquiry; writes an audit entry. |
| `updateContactMessage` | `misc.ts` | `contact.view` | — | Marks an enquiry resolved/reopened. |
| `runExpirySweep` | `triggers.ts` | `maintenance.run` | — | Runs the same `runSweep()` as the schedule and writes an audit entry. 120 s timeout. |

### Triggers

| Trigger | Type | Behaviour |
| --- | --- | --- |
| `expireStaleHolds` | `onSchedule('every 5 minutes', Asia/Kolkata)` | Calls `runSweep()`. Not auto-fired in local emulator runs (no Pub/Sub emulator); available via `runExpirySweep`. |
| `onNotificationCreated` | `onDocumentCreated('notifications/{id}')` | If the notification carries a `pending` email, delivers it through the resolved provider and writes `email.status` (`sent`/`failed`), provider, timestamp and error back onto the notification. Never throws. |

### Sweep logic (`runSweep`)

1. **Expired holds** — queries `parkingSlots` where `status == 'locked'` and
   `lockExpiresAt <= now` (limit 100/run). Each is released in a transaction back to
   `available` (or `unavailable` if the bay is inactive), `lockedBy/At/ExpiresAt` cleared, the
   holder's `lastLockSlotId` cleared, a `slot_lock_expired` notification titled
   **"Your parking hold has expired"** (with optional email) and a `slot.lock_expired` audit
   entry written.
2. **Expired pending requests** — queries `bookings` in `submitted`/`pending_review` with
   `expiresAt <= now`. Each transaction marks the request `expired`, frees the bay (if it was
   `pending` for this booking), decrements `activeBookingCount`, notifies the resident
   (`booking_expired`, **"Booking request expired"**) and audits `booking.expired`.
3. **Missing letters** — finds `approved` requests without an active letter (e.g. a transient
   PDF/Storage failure during approval) and retries `generateLetterForBooking()` (up to 5 per run).

---

## 4. Booking engine

Booking code lives in `functions/src/booking.ts` and `functions/src/documents.ts`.

### Lifecycle

```text
 AVAILABLE bay
   │ lockSlot (transaction: bay must be available + active; resident must have no other hold)
   ▼
 locked (lockExpiresAt = now + lockDurationMinutes) ── releaseLock / sweep ──▶ available
   │ createBooking (transaction: own unexpired hold, termsAccepted, active-request limit)
   ▼
 booking: submitted, bay: pending (pendingExpiresAt = now + pendingExpiryHours)
   │ startBookingReview (editor/admin/developer)        │ rejectBooking / cancelBooking / sweep
   ▼                                                    ▼
 booking: pending_review, bay: pending         rejected / cancelled / expired → bay available
   │ approveBooking (transaction)
   ▼
 booking: approved, bay: allocated, allocation: active, activeBookingCount -1
   │ generateLetterForBooking (PDF → Storage → documents/{id} active)
   ▼
 booking: allocated (letter ready) ── overrideSlot mark_occupied / handover ──▶ occupied
   │ reassignBooking (to another available bay)   │ revokeAllocation
   ▼                                              ▼
 old allocation transferred + new allocation   allocation revoked, letter revoked, bay available
```

### Key invariants enforced in Firestore transactions

- A bay can be held only when `isActive === true` and `status === 'available'`.
- A resident can hold only one bay at a time (`lastLockSlotId` / active locked slot check).
- `createBooking` re-checks the hold ownership and expiry inside the transaction, increments
  `activeBookingCount` and refuses when it would reach `maxActiveRequestsPerUser`.
- `approveBooking` re-checks that the bay is still `pending` for this booking (or reclaims it
  safely), re-verifies the customer and catalog, writes booking + allocation + bay in one
  transaction, then generates the letter **after** the transaction commits. If generation fails,
  the request remains `approved` and the sweep retries it; the API returns `letterGenerated:
  false` with a warning, and `generateAllotmentLetter` can retry manually.
- Unique references come from transactional counters so concurrent approvals/rejections cannot
  collide.
- Every transition appends a human-readable `timeline` event and an audit log entry. Resident
  notifications are created for submit, approval, rejection, cancellation by staff, revocation,
  lock expiry, booking expiry and letter ready.

### Approvals, letters and Storage paths

- Allotment letters are generated server-side with `pdfkit` (`documents.ts`) using the
  organisation, signatory and terms from `systemSettings/general`. India-locale dates are
  formatted server-side (`Asia/Kolkata`, `en-IN`).
- Storage layout (private bucket):
  - `documents/{userId}/{bookingId}/allotment-letter-v{version}-{millis}.pdf`
  - `customerDocuments/{userId}/{docId}-{safeFileName}`
  - layout reference images recorded on `basements/{id}.layoutReference.path`
- Letter versions are tracked per booking via counter `docVersion_<bookingId>`. Reassigning or
  re-issuing marks the previous document `superseded`; revoking marks it `revoked` with reason.
- Downloads always go through `getDocumentDownload`, which loads the `documents/{id}` record,
  checks that the caller owns it or is authorised staff, then streams bytes as base64. The
  browser turns the base64 into a Blob download (`src/lib/documents.ts`).

---

## 5. Inventory, import/export and layout references

- `parkingSlots.parkingId` is the human-readable uniqueness key
  `<projectCode>-<blockCode>-<basementCode>-<parkingNumber>` (spaces removed), so duplicate bay
  numbers are rejected per basement even under concurrent saves.
- **Bulk import**: CSV or Excel is parsed **client-side** with `xlsx` (`src/lib/importExport.ts`)
  into rows with `Parking Number`, `Slot Type`, `Zone`, `Row`, `Column`, `Dimensions`, `Notes`
  (aliases accepted), previewed in the modal, then sent as a plain JSON array to
  `bulkImportSlots`. The server re-validates every row, applies `skip` or `update` mode per
  existing bay and returns `{ added, updated, skipped, errors }`. Maximum 2000 rows per call.
- **Export**: available and full inventory can be exported to `.xlsx` or `.csv` in the browser
  from live Firestore data. Audit reports and audit logs also export.
- **Manual override**: `overrideSlot` allows Admin/Developer to `reserve`, `mark_unavailable`,
  `mark_available` (restores a bay from reserved/unavailable, refusing if an allocation is
  attached) or `mark_occupied` (post-handover on an allocated bay). A note is mandatory and the
  bay's `statusNote`/`statusUpdatedAt/By` are shown in the UI.
- **Deactivate vs delete**: deactivation toggles `isActive` (inactive bays show as
  `Unavailable` + Inactive badge and are hidden from residents); permanent delete is refused
  when the bay has an active request/allocation.
- **Layout reference**: upload via `uploadLayoutReference` (JPEG/PNG/WebP ≤ 2 MB, base64
  validated by magic-safe MIME allow-list and size in the callable); preview via
  `getLayoutReference`; residents never see it.

---

## 6. Notifications and email

- `buildNotification()` (`notifications.ts`) composes the in-app notification, and — when the
  matching notification setting is on — an email payload (`status: 'pending'`).
- Settings toggles: `notifyOnSubmit`, `notifyOnApprove`, `notifyOnReject`, `notifyOnLetter`,
  `notifyOnExpiry` (see §7).
- The resident's notification feed listens only to `notifications` where `userId == uid`,
  ordered by `createdAt desc`. "Mark all as read" updates only `read`/`readAt` directly from the
  client, which the Firestore rules explicitly allow (affected keys must be a subset of
  `['read','readAt']` and `read` must be a boolean).
- `onNotificationCreated` delivers pending emails. `console` logs a structured preview;
  `resend` and `sendgrid` call their HTTPS APIs using server-side keys. Delivery outcome is
  recorded on the notification document (`email.status`, `sentAt`, `provider`, `error`).

---

## 7. Settings model (`systemSettings`)

Settings are a single document per section with defaults merged server-side (`settings.ts`), so
missing documents behave like the documented defaults.

| Section | Fields | Who may save |
| --- | --- | --- |
| `general` | `orgName`, `supportEmail`, `supportPhone`, `signatoryName`, `signatoryTitle`, `letterPrefix`, `termsAndConditions` | Admin, Developer (`settings.general`) |
| `booking` | `lockDurationMinutes` (default 15), `pendingExpiryHours` (default 48), `maxActiveRequestsPerUser` (default 1), `allowCustomerCancelPending` (default true), `autoExpireEnabled` (default true) | Admin may edit **only** `pendingExpiryHours` and `allowCustomerCancelPending` (`settings.booking.limited`); Developer may edit all (`settings.booking`) |
| `notifications` | `emailProvider` (`console`/`resend`/`sendgrid`), `emailFrom`, `emailFromName`, notification toggles | Admin, Developer (`settings.notifications`) |
| `permissions` | `editorCanManageInventory`, `editorCanReviewBookings`, `editorCanUploadDocuments`, `editorCanViewReports` | Developer only (`settings.permissions`) |

Editor permission flags are read by the relevant callables (`requireEditorInventoryAccess`,
`requireReviewAccess`, upload check) and by the UI to hide/disable Editor surfaces. Toggling a
flag takes effect on the next request; no re-login is needed.

---

## 8. Frontend architecture

```text
src/
├─ main.tsx                 # mounts App, initialises optional analytics
├─ App.tsx                  # BrowserRouter, role-guarded route trees (see README routes)
├─ context/
│  ├─ AuthContext.tsx       # Firebase user + users/{uid} profile, claim refresh, sign-out
│  └─ ToastContext.tsx      # toast notifications
├─ hooks/
│  ├─ useCatalog.ts         # public catalog (callable) + staff live projects/blocks/basements
│  ├─ useSlots.ts           # live bays (active-only for residents)
│  ├─ useBookings.ts        # role-scoped booking lists
│  ├─ useDocuments.ts       # role-scoped document lists
│  ├─ useNotifications.ts   # own notifications
│  ├─ useUsers.ts           # staff-scoped user lists
│  ├─ useAdminData.ts       # settings, audit logs, contact messages, dashboard metrics
│  └─ useCountdown.ts       # live countdown for hold expiry
├─ lib/
│  ├─ firebase.ts           # app init, emulator wiring, optional analytics
│  ├─ api.ts                # callApi() wrapper + typed callable catalog + error mapping
│  ├─ permissions.ts        # frontend mirror of the server RBAC matrix
│  ├─ documents.ts          # downloadDocumentFile() (callable → Blob)
│  ├─ importExport.ts       # xlsx/csv parsing + export helpers
│  ├─ validation.ts         # shared client-side validation
│  ├─ constants.ts, utils.ts
├─ components/
│  ├─ AppShell.tsx          # role-specific sidebar, top bar, notification bell
│  ├─ ParkingLayout.tsx / ParkingSlot.tsx  # BookMyShow-style board & status styling
│  ├─ NotificationBell.tsx, Brand.tsx, StatusPills.tsx, AuthLayout.tsx
│  ├─ charts/Charts.tsx     # Recharts wrappers
│  ├─ ui/                   # Button, Dialog, controls (Radix), primitives
│  └─ features/             # inventory, import modal, slot form, booking queue, CRM, projects,
│                           #   team/users, settings, reports, audit logs, messages, overviews
└─ pages/                   # route components for portal, editor, admin, developer + public
```

Notes:

- `AuthContext` treats the Firestore profile as the UI source of truth. If custom claims lag
  behind the profile (for example right after a role change) it force-refreshes the ID token
  once; a disabled profile triggers an immediate sign-out. On reload the Auth `disabled` flag
  also blocks sign-in.
- `callApi()` in `src/lib/api.ts` wraps every `httpsCallable` invocation, normalises Firebase
  HttpsError codes/messages into an `ApiError`, and maps them to toasts at call sites.
- Firestore listeners are attached with role-appropriate queries so Security Rules allow them:
  residents query only their own records and active catalog/slots; staff query collections.
- The resident parking board (`ParkingLayout`/`ParkingSlot`) renders live bay statuses with
  legend colours, zone grouping, accessibility/EV icons, hold countdown, and a detail dialog
  that performs hold → submit flow.
- Charts on reports and overview pages use Recharts; exports use `xlsx`.

---

## 9. Design decisions and trade-offs

- **All writes through callables** costs one cold-start/round-trip per action, but makes
  privilege escalation, status tampering and bypassing lock/booking invariants impossible from
  the browser.
- **Flat collections with denormalised snapshots** keep reads denormalised for live queue/report
  screens and avoid cross-collection rules for residents; the trade-off is that renaming a
  project/block does not rewrite historical bookings (intentional: printed letters and past
  requests keep the names as they were at the time).
- **Emulator-backed local verification** was used because the cloud project has services
  disabled; the code paths are identical because the emulators execute the real compiled
  Functions, rules and Storage.
- **The seed script calls real callables** for the live workflow so the demo data (allocation,
  PDF letter, notifications, audit trail) is produced by the same code that serves production.

---

## 10. Permission centre, BHK eligibility and invitations

These modules were added on top of the original architecture and reuse the same
callable-only write model.

- **Permission registry** (`src/lib/permissionRegistry.ts`, mirrored in
  `functions/src/permissionRegistry.ts`, kept in sync by a unit test): every page/module and
  action as `module.action` IDs, with built-in role defaults.
- **Effective permissions** (`functions/src/effectivePermissions.ts`): explicit deny →
  mandatory restriction → individual grant → role matrix (`systemSettings/rolePermissions`) →
  role defaults. Every callable resolves this from Firestore; there is no cache, so revocation is
  immediate.
- **Permission centre callables**: `getPermissionCentre`, `getMyPermissions`,
  `saveRolePermissions`, `saveUserPermissions`, `savePermissionPreset`,
  `deletePermissionPreset`, `applyPermissionPreset`. Per-user overrides live on
  `users/{uid}.permissionOverrides`; presets in `permissionPresets`; the role matrix in
  `systemSettings/rolePermissions`.
- **BHK eligibility** (`functions/src/eligibility.ts`): `projects/{id}.parkingPolicy.bhkEntitlements`
  configured by Admin (`saveParkingPolicy`), enforced inside `createBooking` as
  `allocatedSlotCount + activeBookingCount + 1 <= max`. `allocatedSlotCount` is maintained on
  approve/revoke. The global fallback is `systemSettings/eligibility`.
- **Invitations** (`functions/src/invitations.ts`): `customerInvitations` stores only a SHA-256
  token hash. `createCustomerInvitation`, `resendCustomerInvitation`,
  `revokeCustomerInvitation` are staff callables; `getCustomerInvitationByToken` and
  `activateCustomerInvitation` are public, rate-limited and redeem the token exactly once in a
  transaction while creating the Viewer profile.
- **Mail** (`functions/src/mail.ts`, `emailTemplates.ts`): single Nodemailer/SMTP service with
  console/Resend/SendGrid fallback and branded HTML + text templates. `SMTP_PASS` is a Functions
  secret.
- **Communication email** (`functions/src/emailPreferences.ts`): `requestEmailChange`,
  `confirmEmailChange`, `cancelEmailChange` keep `users/{uid}.email` (login) separate from
  `preferredEmail` (verified communication address); booking emails use
  `customerCommunicationEmail` when present.
- **3D board** (`src/components/Parking3DView.tsx`): CSS-3D projection of the live slots with
  zoom/rotate/pan and click-to-select, toggled from `ParkingLayout`.

---

## 11. Residential unit configuration & automatic parking generation

- `blocks/{id}.residentialConfig.rows` stores the unit mix:
  `{ id, unitType, count, unitNumbers[], parkingPerUnit }`. Individual unit numbers are
  optional; when present they drive `count` and per-unit bay assignment.
- `basements/{id}.capacity` is the maximum number of bays a basement may hold. It is optional
  for legacy data but required before a basement can receive generated bays.
- `parkingSlots/{id}` generated bays carry `unitType`, `residentialUnitNumber`,
  `generatedFromConfig: true` and a shared `generationBatchId`.
- Callables (`functions/src/units.ts`):
  - `previewBlockParking` - read-only plan: requirement per type, already generated, delta,
    per-basement capacity/remaining and the proposed distribution.
  - `saveBlockUnitConfig` - validates and stores the configuration; late unit numbers are
    assigned only to unassigned, available generated bays.
  - `generateBlockParking` - requires `blocks.update`, takes a 10-minute block lock, recomputes
    the plan, validates capacity and distribution, then writes bays in batches with
    deterministic document ids (`gen_<blockId>_<type>_<seq>`) via `batch.create`.
- `delta = max(0, required - alreadyGenerated)`: reruns generate only what is missing, never
  duplicate or delete. Manually created bays are untouched. A configuration reduction only
  produces a warning - existing bays, holds, allocations and letters are preserved.
- Every configuration change and generation writes an `auditLogs` entry.
