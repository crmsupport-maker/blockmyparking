# Roles & Permissions (RBAC)

Four roles exist: **Viewer** (resident), **Editor**, **Admin** and **Developer**. The matrix is
defined once on the server in `functions/src/permissions.ts` and mirrored on the client in
`src/lib/permissions.ts` for navigation only. Every callable re-checks the server matrix and the
caller's Firestore profile; the client is never trusted.

---

## 1. Role summary

| Role | Who | Home | Summary |
| --- | --- | --- | --- |
| **Viewer** | Resident / customer | `/portal` | Own data only: holds bays, submits requests, cancels pending requests (when allowed), views own bookings/documents/notifications, edits own contact details. |
| **Editor** | Society staff with limited duties | `/editor` | Reviews requests and adds notes (if enabled), manages inventory (if enabled), manages customer profiles and uploads documents (if enabled), views reports (if enabled). Cannot approve/reject/reassign/revoke, override bay status or delete bays. |
| **Admin** | Society office manager | `/admin` | Day-to-day operations: approve/allot/reject/reassign/revoke, catalog (except project delete), full inventory incl. delete/import/override, customers, Editors, reports, messages, audit logs, most settings. |
| **Developer** | Platform owner | `/developer` (plus `/admin`) | Everything an Admin can do, plus project deletion, managing Admins and Developers, deleting accounts, Editor permissions and full booking rules. |

Self-registration always creates a **Viewer** with `status: active`. Staff accounts are created by
staff callables (`createStaffUser`) or the `set-role.mjs` script.

---

## 2. Permission matrix

Server permissions and the roles that hold them (X = allowed):

| Permission | Viewer | Editor | Admin | Developer |
| --- | :-: | :-: | :-: | :-: |
| `inventory.manage` | | X | X | X |
| `inventory.delete` | | | X | X |
| `inventory.import` | | | X | X |
| `slot.override` | | | X | X |
| `bookings.review` | | X | X | X |
| `bookings.decide` | | | X | X |
| `bookings.reassign` | | | X | X |
| `allocations.revoke` | | | X | X |
| `users.view` | | X | X | X |
| `users.manageCustomers` | | X | X | X |
| `users.manageEditors` | | | X | X |
| `users.manageAdmins` | | | | X |
| `users.delete` | | | | X |
| `projects.manage` | | | X | X |
| `projects.delete` | | | | X |
| `catalog.manage` | | | X | X |
| `settings.general` | | | X | X |
| `settings.notifications` | | | X | X |
| `settings.booking.limited` | | | X | X |
| `settings.booking` | | | | X |
| `settings.permissions` | | | | X |
| `audit.view` | | | X | X |
| `reports.view` | | X | X | X |
| `reports.export` | | | X | X |
| `documents.generate` | | | X | X |
| `documents.upload` | | X | X | X |
| `contact.view` | | | X | X |
| `maintenance.run` | | | X | X |

Role inheritance on the server is cumulative: `EDITOR ⊂ ADMIN ⊂ DEVELOPER`, and Viewer holds
none of these permissions.

### Resident actions (not permission-gated, ownership-gated)

| Action | Callable | Rule |
| --- | --- | --- |
| Hold a bay | `lockSlot` | Active Viewer, bay available + active, one hold per resident |
| Release own hold | `releaseLock` | Holder or staff |
| Submit request | `createBooking` | Active Viewer, own unexpired hold, terms accepted, active-request limit |
| Cancel own pending request | `cancelBooking` | Owner, only while pending, and only if `allowCustomerCancelPending` |
| Download own document | `getDocumentDownload` | Owner of an `active` document |
| Edit own profile | `updateMyProfile` | Name, mobile, flat number only |
| Mark own notifications read | direct Firestore update | Only `read`/`readAt` fields |

---

## 3. Editor permission toggles

Developer-controlled flags in `systemSettings/permissions` (defaults all `true`):

| Flag | Effect when `true` | Effect when `false` |
| --- | --- | --- |
| `editorCanManageInventory` | Editor can add/edit bays and upload layout references | Inventory actions rejected server-side; Editor inventory UI becomes read-only |
| `editorCanReviewBookings` | Editor can start review and add notes | Review actions rejected; review modal read-only ("Booking review is disabled for Editors") |
| `editorCanUploadDocuments` | Editor can upload customer documents | Upload rejected |
| `editorCanViewReports` | `/editor/reports` visible and usable | Reports nav hidden and route disabled |

These are enforced in Functions (`requireEditorInventoryAccess`, `requireReviewAccess`, the
document upload check) and reflected in the UI. Changes apply on the next request, no re-login.
Editors are read-only on the account page, which shows the current flags.

---

## 4. Route guards

| Route tree | Allowed roles |
| --- | --- |
| `/`, `/login`, `/register`, `/forgot-password` | Anyone |
| `/portal/*` | `viewer` |
| `/editor/*` | `editor` |
| `/admin/*` | `admin`, `developer` |
| `/developer/*` | `developer` |

`RequireRole` (`src/App.tsx`) redirects signed-out users to `/login` (remembering the target),
incomplete profiles to `/register?complete=1`, and users without the role to their own home path.
These guards are UX only; Firestore rules and callables enforce the same boundaries. A
Developer's home is `/developer`, and the Developer sidebar also exposes the `/admin` console.

---

## 5. Account-management rules

| Actor | Can manage |
| --- | --- |
| Developer | Everyone: promote/demote any role, create Admins/Developers/Editors, disable, delete users |
| Admin | Viewers and Editors: create Editors, edit profiles, reassign project/block/flat, disable/enable, but **not** Admins or Developers |
| Editor | Viewers (customer profiles) only, e.g. CRM edits and document uploads |
| Viewer | Only their own profile (name/mobile/flat) |

- Roles assignable by `createStaffUser`/`updateUser`: Developer → `editor, admin, developer`;
  Admin → `editor`; Editor → none.
- Admins and Developers cannot be modified by Admins (`canManageUser`).
- Disabling an account sets `status: disabled` claims and the Firebase Auth `disabled` flag,
  signs out active sessions on reload, and blocks sign-in until re-enabled.
- Deleting an account is Developer-only and is refused while the user still has active
  booking/allocation records.

---

## 6. Where each check lives

| Layer | File | Purpose |
| --- | --- | --- |
| Server RBAC matrix | `functions/src/permissions.ts` | Authoritative permissions, `assignableRoles`, `canManageUser` |
| Actor resolution | `functions/src/guards.ts` | Loads `users/{uid}`, rejects disabled/missing profiles |
| Security Rules | `firestore.rules`, `storage.rules` | Read scoping; all business writes denied |
| Client mirror | `src/lib/permissions.ts` | `hasPermission` for nav/buttons/route content |
| Route guards | `src/App.tsx` | Role-based routing and redirects |
| Editor flags | `systemSettings/permissions` + `settingsFns.ts` | Fine-grained Editor capabilities |

To change a permission, update the server matrix **and** the client mirror, then re-run
`npm test` (the permissions unit tests cover both).

---

## 7. Permission Management Centre (dynamic permissions)

Beyond the static role matrix above, the Developer can configure every page/module/action at
runtime from `/developer/permissions` (see [ADMIN_ACCOUNT_SETUP.md](ADMIN_ACCOUNT_SETUP.md)):

- **Role tabs** (All Admins / Editors / Viewers) edit the role matrix.
- **Individual Users** adds per-account grants and denies. Explicit deny wins; a Viewer can never
  receive staff permissions.
- **Presets** are reusable bundles applied to a role or a user.
- Every callable checks the resulting effective permission set, and every change is audited.

The static tables in this document describe the built-in defaults; the Developer can narrow or
widen them (within mandatory restrictions) without a code change.
