# BMP — Feature Documentation

**BMP (Block My Parking)** is Ratna Corp.'s residential parking management and allocation
platform. It is an internal system for Ratna Corp. residential projects, their residents and
authorized staff - not a commercial SaaS product.

This document describes the features that exist in this repository and their real status.
Keep it updated whenever a feature is added, removed or significantly changed.

Status legend:

| Status | Meaning |
| --- | --- |
| **Implemented** | Built and working; verified locally and/or in production where noted. |
| **Partially Implemented** | Core works but a documented part is missing or limited. |
| **Planned** | Designed/requested but not built. |
| **Unverified** | Code exists but has not been exercised in the required environment. |

---

## 1. Platform Overview
  
### Purpose
BMP lets residents of Ratna Corp. residential projects see live parking availability in their
block, temporarily hold a bay, submit a parking request and receive a digital allotment letter.
Authorized staff review requests, allot bays, manage inventory, customers, invitations,
documents, reports and the 3D/architectural tooling. The platform is built around a
server-authoritative security model: the browser reads data it is allowed to see and every
business write goes through an authorized backend operation.

### Users
- **Residents / customers** (`viewer`) - use the resident portal.
- **Editors** (`editor`) - limited staff workspace: request review, inventory upkeep, customer
  records, document uploads and reports, subject to Developer-controlled Editor toggles.
- **Admins** (`admin`) - full day-to-day operations: approvals, allotments, catalog, inventory,
  customers, invitations, editors, reports and most settings.
- **Developers** (`developer`) - top-level control: role/user management, the Permission
  Management Centre, project deletion, full booking rules and audit access. Developers also use
  the Admin console.

### Deployment shape
- **Frontend:** React 19 single-page app hosted on Vercel (`dist/`), with Firebase Auth and live
  Firestore listeners in the browser.
- **Backend:** the same callable functions run either as Firebase Cloud Functions v2
  (`asia-south1`) or as the Vercel serverless dispatcher (`/api/callables`) for the free Spark
  plan. See `docs/ARCHITECTURE.md`.
- **Database:** Cloud Firestore. **Files:** private storage (Firebase Storage, Firestore blobs or
  Cloudflare R2 depending on `FILE_STORAGE`).

---

## 2. User Features (Resident Portal)

### Resident registration
- **Status:** Implemented
- **Who:** Public visitor with a Firebase Auth account.
- **What:** Creates a resident profile with project, block, flat number, mobile and customer ID.
- **How:** `/register` → `registerCustomer` callable. The account is always created as a
  `viewer` with `active` status; no role can be self-assigned.
- **Components:** `src/pages/RegisterPage.tsx`, `functions/src/users.ts`,
  `src/context/AuthContext.tsx`.

### Invitation activation
- **Status:** Implemented
- **Who:** Customer invited by the parking office.
- **What:** Opens the single-use link, reviews the prefilled project/block/flat/BHK details, sets
  a password and is signed in.
- **How:** `/invite` or `/invite/:token` → `getCustomerInvitationByToken` (safe preview) →
  `activateCustomerInvitation` (transactional single-use redemption creating the Viewer profile).
  Only token hashes are stored.
- **Components:** `src/pages/InvitePage.tsx`, `functions/src/invitations.ts`.

### Sign in, sign out and password reset
- **Status:** Implemented
- **Who:** All accounts.
- **What:** Email/password sign-in, session persistence, sign-out and Firebase password-reset
  email.
- **How:** Firebase Authentication; `AuthContext` loads the Firestore profile, force-refreshes
  claims when they lag, and signs out disabled accounts.
- **Components:** `src/pages/LoginPage.tsx`, `src/pages/ForgotPasswordPage.tsx`,
  `src/context/AuthContext.tsx`.

### Resident dashboard
- **Status:** Implemented
- **Who:** Viewers.
- **What:** Personal welcome, active request/allocation spotlight, live bay counts, recent
  notifications, document shortcuts, and a BHK entitlement summary (apartment, maximum,
  allocated, pending, remaining).
- **How:** Live Firestore listeners + the public catalog for the project policy.
- **Components:** `src/pages/portal/PortalOverviewPage.tsx`, `src/lib/eligibility.ts`.

### Find and request parking
- **Status:** Implemented
- **Who:** Viewers.
- **What:** Live parking board for the resident's block, bay details, temporary hold with
  countdown, terms acceptance, optional note and request submission. The entitlement ceiling
  disables selection when the resident is at their limit.
- **How:** `lockSlot` → `createBooking`; the backend re-checks ownership, hold expiry, active
  request limits and BHK entitlement in a Firestore transaction.
- **Components:** `src/pages/portal/FindParkingPage.tsx`, `src/components/ParkingLayout.tsx`,
  `functions/src/booking.ts`.

### My requests and request details
- **Status:** Implemented
- **Who:** Viewers (own records only).
- **What:** Request history, status timeline, bay/project details, reviewed/allotted staff names,
  cancel a pending request when allowed, open the allotment letter.
- **How:** Live `bookings` queries scoped by `userId`; `cancelBooking` enforces ownership and the
  configured cancellation setting.
- **Components:** `src/pages/portal/MyBookingsPage.tsx`, `src/pages/portal/BookingDetailPage.tsx`.

### Document vault
- **Status:** Implemented
- **Who:** Viewers (own active documents only).
- **What:** Lists active allotment letters and documents shared by the office; downloads a private copy.
- **How:** Live `documents` listener; download via the authorized `getDocumentDownload` callable.
- **Components:** `src/pages/portal/PortalDocumentsPage.tsx`, `functions/src/documents.ts`.

### Notifications
- **Status:** Implemented
- **Who:** All signed-in users (own notifications).
- **What:** Bell with unread count, notification list and “mark all as read”.
- **How:** Firestore listener on `notifications` where `userId == uid`; the only permitted client
  write is `read`/`readAt` on the user's own notifications.
- **Components:** `src/components/NotificationBell.tsx`, `src/pages/portal/PortalNotificationsPage.tsx`,
  `firestore.rules`.

### Profile and email preferences
- **Status:** Implemented
- **Who:** Viewers (own profile).
- **What:** Edit name, mobile and flat number; view project/block/BHK; request a new
  communication email. Login email stays unchanged.
- **How:** `updateMyProfile`; email change goes through `requestEmailChange` →
  verification email to the new address + notice to the old one → `confirmEmailChange` token.
  `preferredEmail` is used for booking emails once verified.
- **Components:** `src/pages/portal/ProfilePage.tsx`, `functions/src/emailPreferences.ts`,
  `src/pages/VerifyEmailPage.tsx`.

### Support contact form
- **Status:** Implemented
- **Who:** Anyone (public landing page).
- **What:** Sends a support enquiry with validation and clear success/failure feedback.
- **How:** `submitContactMessage` callable, rate limited per hashed IP and email; stored for staff.
- **Components:** `src/pages/LandingPage.tsx`, `functions/src/misc.ts`.

### Account status handling
- **Status:** Implemented
- **Who:** All.
- **What:** Disabled accounts are signed out and blocked from signing in with a clear message.
- **How:** `users/{uid}.status` is checked on every callable; the Auth `disabled` flag and refresh
  token revocation are applied when an account is disabled.
- **Components:** `functions/src/guards.ts`, `functions/src/users.ts`, `src/context/AuthContext.tsx`.

---

## 3. Admin Features

All Admin features are available at `/admin` to `admin` and `developer` accounts.

### Admin overview
- **Status:** Implemented
- **What:** Operational dashboard with counts, occupancy/summary cards and quick links.
- **Components:** `src/components/features/AdminOverview.tsx`, `src/pages/admin/AdminOverviewPage.tsx`.

### Booking request queue
- **Status:** Implemented
- **What:** Searchable queue of requests with status filters and a detail drawer.
- **Actions:** start review, add review note, approve & allot (generates the letter), reject with
  reason, cancel pending, reassign to another bay, revoke an allocation, re-generate the letter.
- **How:** Each action is an authorized callable with transactional state changes and audit logs.
- **Components:** `src/components/features/BookingQueue.tsx`, `functions/src/booking.ts`.

### Parking inventory management
- **Status:** Implemented
- **What:** Table and layout views; add/edit bays; deactivate/activate; permanent delete when
  unused; manual status override (reserve, unavailable, available, occupied); search and filters;
  Excel/CSV import and export; basement layout reference images; 3D model tools.
- **Components:** `src/components/features/InventoryManager.tsx`,
  `src/components/features/SlotFormModal.tsx`, `src/components/features/InventoryImportModal.tsx`,
  `functions/src/inventory.ts`.

### Projects, blocks and basements
- **Status:** Implemented
- **What:** Full hierarchy management: create/edit/deactivate projects, blocks and basements;
  basement level and capacity; project catalog visible to residents when active.
- **Restriction:** Admins cannot delete projects (Developer only).
- **Components:** `src/components/features/ProjectsManager.tsx`, `functions/src/catalog.ts`.

### Residential units & automatic parking generation
- **Status:** Implemented
- **What:** Per-block unit mix (unit type, count or unit numbers, parking per unit), entitlement
  summary, basement capacity editing, preview/distribution before generation, generated bay table.
- **How:** `saveBlockUnitConfig`, `previewBlockParking`, `generateBlockParking`; the backend takes
  a block lock, validates capacity, writes deterministic bays in batches and never deletes or
  overwrites existing bays.
- **Components:** `src/components/features/BlockUnitsModal.tsx`, `functions/src/units.ts`.

### Customer CRM
- **Status:** Implemented
- **What:** Search residents; edit profile, customer ID, flat, project/block, BHK; view
  entitlement; upload/download customer documents; enable/disable; delete where allowed.
- **Components:** `src/components/features/CustomersCrm.tsx`, `functions/src/users.ts`,
  `functions/src/documents.ts`.

### Customer invitations
- **Status:** Implemented
- **What:** Generate invitations (name, email, mobile, customer ID, project/block/flat,
  basements, BHK, entitlement override), resend with a new link, revoke, view details and email
  delivery history, bulk CSV/XLSX import and CSV export.
- **Components:** `src/components/features/InvitationsManager.tsx`, `functions/src/invitations.ts`.

### Team (Editor accounts)
- **Status:** Implemented
- **What:** Admins can create and manage Editor accounts. Only Developers can create Admin or
  Developer accounts.
- **Components:** `src/components/features/TeamManager.tsx`, `functions/src/users.ts`.

### Reports & analytics
- **Status:** Implemented
- **What:** Charts for parking statuses and booking activity; CSV/Excel exports.
- **Components:** `src/components/features/ReportsView.tsx`, `src/lib/importExport.ts`.

### Contact messages
- **Status:** Implemented
- **What:** View support enquiries with details; mark resolved or re-open.
- **Components:** `src/components/features/MessagesView.tsx`, `functions/src/misc.ts`.

### Audit logs
- **Status:** Implemented
- **What:** Searchable, filterable, expandable audit trail with CSV export.
- **Components:** `src/components/features/AuditLogsView.tsx`, `functions/src/audit.ts`.

### Settings
- **Status:** Implemented
- **What:** General/letter details, booking rules (Admins limited to pending expiry and
  customer cancellation), notification provider/toggles, Editor permission toggles (read-only for
  Admins), and “Run sweep now” maintenance.
- **Components:** `src/components/features/SettingsView.tsx`, `functions/src/settingsFns.ts`,
  `functions/src/triggers.ts`.

### Parking eligibility rules
- **Status:** Implemented
- **What:** Per-project BHK parking entitlement policy (1–8 BHK, 0–10 spaces) with save.
- **Components:** `src/components/features/EligibilityRules.tsx`,
  `functions/src/eligibility.ts`.

---

## 4. Developer Features

Developer features live at `/developer` and are available only to `developer` accounts.

### Developer overview
- **Status:** Implemented
- **What:** System summary (accounts by role, projects, bays, bookings, settings) and quick links.
- **Components:** `src/components/features/DeveloperOverview.tsx`.

### Users & roles
- **Status:** Implemented
- **What:** Create staff accounts (Editor/Admin/Developer), promote or demote, disable with a
  reason, re-enable and delete accounts. Guards prevent self-role changes, removing the last
  active Developer, and Admins touching Admin/Developer accounts.
- **Components:** `src/components/features/UsersRolesManager.tsx`, `functions/src/users.ts`,
  `functions/src/permissions.ts`.

### Permission Management Centre
- **Status:** Implemented
- **What:** Central permission registry (30 modules, 113 permissions) with role tabs (Admins,
  Editors, Viewers), per-user grant/deny overrides, presets, search, bulk select, change preview
  and confirmation. Developer role remains non-editable and always has every permission.
- **Precedence:** explicit deny → mandatory restriction → individual grant → role matrix → role default.
- **Enforcement:** every callable resolves the caller's effective permissions from Firestore.
- **Components:** `src/components/features/PermissionCentre.tsx`,
  `src/lib/permissionRegistry.ts`, `functions/src/permissionRegistry.ts`,
  `functions/src/effectivePermissions.ts`, `functions/src/permissionCentre.ts`.

### Developer settings and audit logs
- **Status:** Implemented
- **What:** Full settings (all booking rules, Editor permissions, notification settings) and the
  global audit log view.
- **Components:** `src/pages/developer/DeveloperSettingsPage.tsx`,
  `src/pages/developer/DeveloperAuditLogsPage.tsx`.

### System health dashboard
- **Status:** Implemented
- **Who:** Developer only (`security.read`).
- **What:** Environment configuration status (backend, region, storage, SMTP, Gemini, R2), data volumes, email queue/failures, failed layout imports and the last maintenance sweep.
- **How:** `getSystemHealth` callable using Firestore aggregate counts and recent-failure queries. It never returns credentials or resident records.
- **Components:** `src/components/features/SystemHealth.tsx`, `functions/src/health.ts`.

### Role bootstrap script
- **Status:** Implemented
- **What:** Grants or repairs a role/status by updating both custom claims and the Firestore profile.
- **How:** `npm run set-role -- --email … --role … [--emulators|--service-account …]`
- **Components:** `scripts/set-role.mjs`.

---

## 5. Parking Management

### Parking inventory hierarchy
- **Status:** Implemented
- **What:** Project → Block/Tower → Basement → Parking bay. Each bay stores project, block,
  basement, parking number/ID, type, zone, row/column, dimensions, notes and status.
- **Components:** `functions/src/inventory.ts`, `src/components/features/InventoryManager.tsx`.

### Bay statuses
- **Status:** Implemented
- **What:** `available`, `locked`, `pending`, `approved`, `allocated`, `occupied`, `reserved`,
  `unavailable`, plus an `isActive` flag. Colour language: green available, yellow held, blue
  pending, red allocated/unavailable, grey reserved.
- **Components:** `src/lib/constants.ts`, `functions/src/config.ts`.

### BHK eligibility engine
- **Status:** Implemented
- **What:** Each project defines maximum parking per BHK. A resident's remaining entitlement is
  `max − allocated − pending`; the backend rejects requests over the limit. Customer BHK is set
  by staff only.
- **Components:** `functions/src/eligibility.ts`, `src/lib/eligibility.ts`,
  `src/components/features/EligibilityRules.tsx`.

### Temporary holds and atomic locking
- **Status:** Implemented
- **What:** A resident can hold one available bay for a configurable window (default 15 minutes).
  Holds use Firestore transactions so two residents cannot hold the same bay.
- **Components:** `functions/src/booking.ts` (`lockSlot`, `releaseLock`).

### Booking request lifecycle
- **Status:** Implemented
- **What:** Submitted → Under review → Approved/Allocated → Occupied, with Rejected, Expired and
  Cancelled terminal states. Duplicate active requests are limited by settings.
- **Components:** `functions/src/booking.ts`, `src/lib/constants.ts`.

### Approval, allocation and handover
- **Status:** Implemented
- **What:** Approving creates the allocation, marks the bay allocated, issues references and
  generates the PDF letter. Reassign moves an allocation to another bay; revoke releases it.
- **Components:** `functions/src/booking.ts`, `functions/src/documents.ts`.

### Allotment letters (PDF)
- **Status:** Implemented
- **What:** Versioned PDF letters with Ratna Corp. branding, resident/customer ID, flat, bay,
  basement, allocation reference, “Allotted by” staff full name + allocation date, signatory and
  terms. Stored privately and downloadable only by the owner/staff.
- **How:** `pdfkit` in a Cloud Function/callable; document references from counters
  (`BMP/AL/<project>/<year>/<seq>/V<version>`).
- **Components:** `functions/src/documents.ts`, `src/lib/documents.ts`.

### References and counters
- **Status:** Implemented
- **What:** Booking `BMP-YYYY-NNNNNN`, allocation `ALC-YYYY-NNNNNN`, document refs and customer
  document refs issued from transactional Firestore counters.
- **Components:** `functions/src/booking.ts`, `functions/src/documents.ts`.

### Expiry sweep
- **Status:** Implemented (scheduling differs by deployment)
- **What:** Releases expired holds, expires unreviewed requests and retries missing letters.
- **How:** `runSweep()` runs every 5 minutes on Firebase; on Vercel it runs from a daily cron and
  can be triggered manually by an Admin/Developer.
- **Components:** `functions/src/triggers.ts`, `api/cron/sweep.ts`.

---

## 6. Documents & Storage

### Private document storage
- **Status:** Implemented
- **What:** Allotment letters, customer documents and layout/model files are private. Clients
  have no direct Storage access; downloads go through authorized callables.
- **How:** `functions/src/blobStore.ts` supports:
  - `FILE_STORAGE=firebase` → Firebase Storage.
  - `FILE_STORAGE=firestore` → chunked Firestore blobs (free Spark mode; production currently).
  - `FILE_STORAGE=r2` → Cloudflare R2 via the S3-compatible API.
  Records keep a `storageProvider` so reads work across a storage transition.
- **Components:** `functions/src/blobStore.ts`, `functions/src/r2Storage.ts`,
  `firestore.rules`, `storage.rules`.

### Document metadata
- **Status:** Implemented
- **What:** `documents/{id}` records contain owner (`userId`), booking/allocation links, project
  and bay snapshots, version, status (`active`/`superseded`/`revoked`), filename, MIME, size,
  storage path/provider and generation actor.
- **Components:** `functions/src/documents.ts`, `functions/src/types.ts`.

### Upload & download flows
- **Status:** Implemented
- **What:** Staff upload customer documents (server-mediated, or direct-to-R2 via presigned URL
  when R2 is enabled). Residents and staff download through `getDocumentDownload` (or a
  short-lived presigned URL for R2).
- **Validations:** MIME allow-list, size limits, content-signature checks, ownership checks.
- **Components:** `functions/src/documents.ts`, `src/lib/documents.ts`, `src/lib/r2Upload.ts`.

### Layout references and 3D models
- **Status:** Implemented
- **What:** Basement layout images (JPEG/PNG/WEBP) and GLB 3D models stored privately with
  metadata on the basement; fetched through callables.
- **Components:** `functions/src/inventory.ts`, `functions/src/threeD.ts`,
  `src/components/features/ParkingModel3D.tsx`.

### Cloudflare R2 integration
- **Status:** Partially Implemented (code complete; not configured in production)
- **What:** Private bucket object storage with upload/download/delete/head and presigned URLs.
- **Remaining:** R2 bucket/API token and Vercel environment variables; production currently uses
  `FILE_STORAGE=firestore`.
- **Docs:** `docs/R2_STORAGE.md`.

---

## 7. Notifications & Emails

### In-app notifications
- **Status:** Implemented
- **What:** Bell + feed for submission, review, approval, rejection, cancellation, revocation,
  letter ready, expiry, shared documents and account updates.
- **Components:** `functions/src/notifications.ts`, `src/hooks/useNotifications.ts`,
  `src/components/NotificationBell.tsx`.

### Email delivery queue
- **Status:** Implemented
- **What:** Notification emails are queued on the notification and delivered asynchronously.
  Each attempt is claimed transactionally (no duplicates), failures are recorded with provider,
  error and attempt count, and retried with backoff (max 3).
- **Components:** `functions/src/emailQueue.ts`, `functions/src/email.ts`,
  `api/callables.ts`, `api/cron/sweep.ts`.

### SMTP and provider fallback
- **Status:** Implemented
- **What:** Central mail service using Nodemailer/SMTP when configured, otherwise the notification
  provider (`console`, `resend` or `sendgrid`). Credentials are server-side only.
- **Components:** `functions/src/mail.ts`, `functions/src/emailTemplates.ts`.

### Branded email templates
- **Status:** Implemented
- **What:** Responsive Ratna Corp./BMP HTML emails with plain-text fallbacks for invitations,
  email verification/change notices, approval and rejection decisions, and test mail.
- **Components:** `functions/src/emailTemplates.ts`.

### Notification preferences
- **Status:** Implemented
- **What:** Admin/Developer toggles for email on submit/approve/reject/letter/expiry. In-app
  notifications are always recorded.
- **Components:** `src/components/features/SettingsView.tsx`, `functions/src/config.ts`.

### Communication email management
- **Status:** Implemented
- **What:** Residents can request a new communication email; it becomes active only after verification from the new address. The old address is notified.
- **Components:** `functions/src/emailPreferences.ts`, `src/pages/portal/ProfilePage.tsx`.

---

## 8. 3D & AI Features

### 3D parking board (CSS 3D)
- **Status:** Implemented
- **What:** Toggle in the parking board that renders the live bays as an isometric 3D deck with
  zoom, rotate and pan; the flat board remains available.
- **Components:** `src/components/Parking3DView.tsx`, `src/components/ParkingLayout.tsx`.

### GLB 3D model upload and viewer
- **Status:** Implemented
- **What:** Staff upload a binary glTF model per basement, view it with orbit/zoom, select bays,
  and anchor bays to points on the model.
- **Limits:** GLB only, 3 MB (Vercel request limit).
- **Components:** `src/components/features/ParkingModel3D.tsx`, `functions/src/threeD.ts`.

### Manual bay-to-model mapping
- **Status:** Implemented
- **What:** Select a bay, click the model to place it, clear anchors, save. Markers are coloured by
  live bay status and the selected bay's ID is labelled in 3D.
- **Components:** `src/components/features/ParkingModel3D.tsx`,
  `functions/src/threeD.ts` (`saveParking3DMapping`).

### Gemini-assisted model mapping
- **Status:** Implemented
- **What:** Sends node names/IDs plus position, mesh and vertex metadata to Gemini, which suggests
  bay matches. Every suggestion is reviewed, can be edited or rejected per row, and is only saved
  after human confirmation.
- **Config:** `GEMINI_API_KEY`, `GEMINI_MODEL` (server-side Vercel env).
- **Components:** `functions/src/gemini.ts`, `functions/src/threeDMapping.ts`,
  `src/components/features/ParkingModel3D.tsx`.

### Universal architectural drawing importer
- **Status:** Partially Implemented
- **What:** Uploads PDF, DXF, SVG, PNG/JPG/WEBP, GLB, GLTF, OBJ or STL; parses real content
  (vector/text for DXF/SVG, mesh metadata for 3D formats, Gemini multimodal for PDF/images);
  extracts levels, bays, structures and confidence; shows an editable three.js reconstruction;
  maps detected bays to BMP records and publishes after confirmation.
- **Conversion guidance:** DWG → DXF, FBX/IFC → GLB, TIFF → PNG/JPG, STEP/DWF → GLB/DXF.
- **Limits:** 3 MB, synchronous processing, no drag-handle editing, no global rotate/scale, no
  ramp geometry, no async job queue. See `docs/SECURITY_AUDIT_REPORT.md` for the AI security notes.
- **Components:** `functions/src/layoutParsers.ts`, `functions/src/layoutImport.ts`,
  `src/components/features/LayoutImporter.tsx`.

### AI drawing recognition (Gemini)
- **Status:** Implemented for text/graphical PDFs and images; quality depends on the drawing
- **What:** Detects basement levels, parking bays (label, position, dimensions, rotation,
  confidence) and structural elements. Dimensions not readable from the drawing stay `0`
  (“unknown”) instead of being invented.
- **Verified:** A real B-1/B-2 drawing was recognised as two separate levels in production.
- **Components:** `functions/src/gemini.ts`, `functions/src/layoutParsers.ts`.

---

## 9. Security & Permissions

### Authentication
- **Status:** Implemented
- **What:** Firebase email/password authentication; ID tokens verified by the backend; the
  Firestore profile (`users/{uid}`) is the authoritative role/status source.
- **Components:** `src/context/AuthContext.tsx`, `functions/src/guards.ts`.

### Roles and RBAC
- **Status:** Implemented
- **What:** Four roles with cumulative capabilities (`viewer < editor < admin < developer`).
  Role assignment is guarded by `assignableRoles` and `canManageUser`; Admins cannot touch Admins
  or Developers; the last active Developer cannot be removed.
- **Components:** `functions/src/permissions.ts`, `src/lib/permissions.ts`.

### Dynamic permissions and overrides
- **Status:** Implemented
- **What:** Developer-configured role matrix plus per-user grant/deny overrides and presets.
  Effective permissions are resolved server-side on every call; Viewers can never receive staff
  permissions.
- **Components:** `functions/src/effectivePermissions.ts`,
  `functions/src/permissionCentre.ts`.

### Firestore and Storage rules
- **Status:** Implemented
- **What:** Clients can read only what their role/ownership allows; all business writes are
  denied (Cloud Functions with the Admin SDK perform them). The only client write is marking
  one's own notification read. Storage denies direct client access entirely.
- **Components:** `firestore.rules`, `storage.rules`, `tests/rules/firestore.rules.test.ts`.

### Server-side validation
- **Status:** Implemented
- **What:** Central validation for strings, enums, ids, emails, mobiles, booleans, base64 and file
  sizes; content-signature checks for uploads; object-key validation.
- **Components:** `functions/src/validate.ts`, `functions/src/fileSignatures.ts`,
  `functions/src/r2Storage.ts`.

### Rate limiting
- **Status:** Implemented
- **What:** Firestore-backed sliding windows for holds, bookings, registration, staff creation, contact messages, invitations, email changes, AI suggestions and test email.
- **Components:** `functions/src/rateLimit.ts`.

### Audit logs
- **Status:** Implemented
- **What:** Append-only records (actor, action, entity, project, summary, metadata, timestamp) for sensitive operations. Clients cannot write or delete them.
- **Components:** `functions/src/audit.ts`, `firestore.rules`.

### Hardening in the latest audit
- **Status:** Implemented
- **What:** Origin allow-list, fail-closed cron authentication, metadata-based callable dispatch,
  content-signature uploads, presigned provider checks, prompt-injection guards and API response headers.
- **Components:** `api/*`, `functions/src/https.ts`, `functions/src/fileSignatures.ts`.
- **Remaining risks:** `docs/SECURITY_AUDIT_REPORT.md` (viewer slot enumeration, `xlsx`
  advisories, Editor document breadth, static CSP/headers).

---

## 10. Technical Architecture

### Frontend
- **Status:** Implemented
- React 19, TypeScript 5.9, Vite 8, Tailwind CSS v4, React Router 7, Radix UI primitives,
  Lucide icons, Recharts, `xlsx`, `three` (3D), `simple-icons` (footer social glyphs).
- Feature-first structure: `src/pages`, `src/components`, `src/hooks`, `src/lib`, `src/context`.
- Protected routes are UX only; the backend re-checks every action.

### Backend
- **Status:** Implemented
- Callable functions in `functions/src` (`firebase-functions` v2, Node 22) with the Admin SDK.
- Two deployment targets:
  - **Firebase mode:** Cloud Functions v2 in `asia-south1`, Firestore triggers and a scheduled sweep.
  - **Free mode:** Vercel serverless dispatcher (`api/callables.ts`) and cron (`api/cron/sweep.ts`);
    notification emails drain inline.
- Every callable is wrapped by `defineCallable` (region, CORS allow-list, normalized errors).

### Database (Firestore collections)
- **Status:** Implemented
- `users`, `projects`, `blocks`, `basements`, `parkingSlots`, `bookings`, `allocations`,
  `documents`, `notifications`, `auditLogs`, `systemSettings`, `contactMessages`,
  `customerInvitations`, `permissionPresets`, `layoutImports`, plus server-only `counters`,
  `rateLimits` and `fileBlobs`. Indexes in `firestore.indexes.json`.

### Integrations
- **Status:** Implemented (service-dependent)
- Firebase Auth / Firestore / Storage / Analytics, SMTP (Nodemailer), Resend, SendGrid, Google
  Gemini, Cloudflare R2 (S3 API).

### Infrastructure & deployment
- **Status:** Implemented
- Vercel (frontend + free-mode functions), Firebase (Auth/Firestore and optional Functions),
  Firebase Emulator Suite for local work, Playwright headless Chrome for E2E.
- Config: `vercel.json`, `firebase.json`, `.firebaserc`, `.env.*` templates.
- Docs: `docs/FIREBASE_SETUP.md`, `docs/DEPLOYMENT.md`, `docs/VERCEL_DEPLOYMENT.md`,
  `docs/GITHUB_SETUP.md`, `docs/ENVIRONMENT_VARIABLES.md`.

### Tests
- **Status:** Implemented
- Vitest unit tests (`tests/unit`, 69 at the time of writing), Firestore rules tests (`tests/rules`,
  22), Playwright E2E (`tests/e2e/booking-flow.mjs`), plus emulator-verified backend scripts kept
  outside the repository.

### CI and environment validation
- **Status:** Implemented
- **What:** GitHub Actions runs typecheck, unit tests, the production build, a critical-only dependency audit and the Firestore rules tests. `npm run check:env` validates required variable names without printing values.
- **Components:** `.github/workflows/ci.yml`, `scripts/check-env.mjs`.

---

## 11. Business Workflows (non-technical)

### How a resident gets parking
1. Ratna Corp. staff invite the resident by email. The resident activates the account from the
   single-use link and sets a password.
2. The resident signs in and opens the live parking board for their block.
3. They choose an available bay. It is held for them for a short time (15 minutes by default).
4. They accept the terms and submit a request. The bay shows as pending approval.
5. The parking office reviews the request. It can be approved, rejected with a reason, or moved
   to another bay.
6. On approval, the system records the allocation and creates the official PDF allotment letter.
7. The resident receives a notification and can download the letter from their document vault.

### How staff keep the register accurate
- Projects, blocks and basements are created first; bays are added individually, imported from a
  spreadsheet, or generated from the block's unit mix.
- Basement capacity is set so the system can never create more bays than the building allows.
- Manual overrides (reserved, unavailable, occupied) are recorded with a note and an audit entry.

### How requests can end
- **Approved:** parking allotted, letter issued.
- **Rejected:** the bay is released with a reason shown to the resident.
- **Cancelled:** by the resident while still pending (if enabled), or by the office.
- **Expired:** not reviewed before the deadline; the bay is automatically released.
- **Reassigned / Revoked:** after approval, staff can move an allocation or revoke it, with a
  revised or retired letter.

### Support
Residents can reach Ratna Corp. support at **crmsupport@ratnacorp.com** or
**+91 90169 61474**, or use the support form on the landing page. Messages appear in the Admin
console and are marked resolved when handled.

---

## 12. Limitations & Pending Features

| Item | Status | Notes |
| --- | --- | --- |
| Cloudflare R2 in production | Partially Implemented | Code and docs exist; bucket/API token and Vercel env are not configured. Production uses Firestore storage. |
| Direct 3D model uploads | Partially Implemented | GLB only, 3 MB cap due to Vercel Hobby request limits. No `.gltf` sidecars. |
| Universal layout importer | Partially Implemented | DWG, FBX, IFC, TIFF, STEP and DWF are not parsed directly (conversion guidance shown). Processing is synchronous. |
| 3D editing tools | Partially Implemented | Numeric bay editing, add/delete and undo/redo. No drag handles, structural object editing, global rotate/scale or ramp geometry. |
| Async large-drawing processing | Planned | No background job queue; imports run inside the request. |
| Multiple bays per booking request | Planned | One bay per request today; BHK entitlement spans allocated + pending requests. |
| MFA / SSO | Planned | Email/password only. |
| Email verification enforcement | Partially Implemented | Verification emails exist; registration does not require a verified email before use. |
| Push or SMS notifications | Planned | In-app and email only. |
| Payments / EV charging / visitor parking flows | Planned | “EV” and “visitor” exist only as bay types. |
| Native mobile apps | Planned | Responsive web app only. |
| Viewer slot read scoping | Planned (security) | Viewers can read all active slots; see `docs/SECURITY_AUDIT_REPORT.md`. |
| `xlsx` dependency advisory | Remaining (security) | No patched npm release; replacement planned. |
| Static CSP / security headers | Planned (ops) | Configure in Vercel project settings. |
| Gemini recognition accuracy | Unverified in general | Verified on a real B-1/B-2 PDF; scanned or low-quality drawings have not been exhaustively tested. |
| R2 live connectivity | Unverified | `npm run r2:check` runs the full check once credentials are configured. |
| Firebase Spark limits | Known | Cloud Functions and Storage require Blaze; free mode uses Vercel functions + Firestore storage. |
| Vercel Hobby cron | Known | Once per day; manual sweep available to Admins. |
