# Security

BMP — Block My Parking assumes a hostile browser: authorization is enforced on the server, and
the client is treated as untrusted decoration. This document describes the actual model, where
it is enforced, and its honest limitations.

---

## 1. Identity and role model

- Accounts are Firebase Auth email/password users.
- Custom claims carry `{ role, status }` (`role` ∈ `viewer | editor | admin | developer`,
  `status` ∈ `active | disabled`). Only Cloud Functions (and the operator script
  `scripts/set-role.mjs`) can set them; a client can never mint claims.
- The **authoritative** record is the Firestore profile `users/{uid}`. Every callable loads it
  through `getActor()` (`functions/src/guards.ts`) and rejects missing profiles
  (`failed-precondition`), disabled accounts (`permission-denied`) and unauthenticated calls.
- Claims are a fast path for Security Rules and UI routing, not the source of truth. A stale
  token cannot escalate: `getActor()` reads the current profile on every call.
- `registerCustomer` is the only self-service profile creation and it hard-codes
  `role: 'viewer'`, `status: 'active'`. Client-supplied roles are never read.
- `AuthContext` (client) force-refreshes the ID token once when claims and profile disagree,
  signs out disabled profiles, and the Auth account's `disabled` flag blocks sign-in.

---

## 2. Firestore rules (`firestore.rules`)

The rules are deny-by-default with an explicit catch-all:

```text
match /{document=**} { allow read, write: if false; }
```

What clients may do:

| Collection | Read | Write |
| --- | --- | --- |
| `users/{uid}` | staff (`developer/admin/editor`), or self | denied |
| `projects`, `blocks`, `basements` | staff, or any active user for `status == 'active'` nodes | denied |
| `parkingSlots` | staff, or active users for `isActive == true` bays | denied |
| `bookings`, `allocations`, `documents` | staff, or owner (`userId == uid`) | denied |
| `notifications` | owner only | **update only**: owner may change only `read` and `readAt`, and `read` must be a boolean; create/delete denied |
| `auditLogs` | Admin/Developer | denied |
| `systemSettings` | staff | denied |
| `contactMessages` | Admin/Developer | denied |
| `counters`, `rateLimits` | denied | denied |

Every mutation of business data is therefore performed by Cloud Functions with the Admin SDK,
which bypasses rules by design after its own authorization.

---

## 3. Storage rules (`storage.rules`)

Storage is completely closed to clients:

```text
match /{allPaths=**} { allow read, write: if false; }
```

Allotment letters, customer documents and layout reference images are only reachable through
callables that check ownership/role first (`getDocumentDownload`, `getLayoutReference`,
`uploadCustomerDocument`, `uploadLayoutReference`). Files are served as base64 over the callable
and turned into Blob downloads in the browser; no public download URLs exist.

---

## 4. Callable authorization

- Every callable is wrapped by `defineCallable()`, which pins the region and normalises errors
  into `HttpsError` (generic messages, no stack traces leaked to clients).
- Guards used:
  - `requirePermission(request, permission)` for staff operations against the RBAC matrix
    (`functions/src/permissions.ts`).
  - `requireViewer(request)` for resident-only actions.
  - `getActor(request)` where ownership is decided per record (downloads, cancel own booking).
  - `requireReviewAccess` and `requireEditorInventoryAccess` additionally consult the
    Developer-controlled Editor permission flags in `systemSettings/permissions`.
- Record ownership is checked against the Firestore document, e.g. `getDocumentDownload`
  returns `not-found` for someone else's document to avoid enumeration.
- `canManageUser()` / `assignableRoles()` prevent Admins from creating or modifying Admin or
  Developer accounts and prevent privilege escalation through `updateUser`.
- The frontend permission mirror (`src/lib/permissions.ts`) only shapes navigation; it is never
  trusted by the server.

---

## 5. Input validation and business invariants

- `functions/src/validate.ts` centralises checks: required strings with length bounds, enums,
  ids, emails, mobile numbers, booleans, base64 payloads, record shapes.
- Uploads are restricted by MIME allow-list and size on the server: documents PDF/JPEG/PNG/WebP
  ≤ 3 MB, layout images JPEG/PNG/WebP ≤ 2 MB.
- Bulk import is capped at 2000 rows and every row is re-validated server-side.
- State transitions are checked server-side (e.g. a bay must be `available` and active to be
  held; only `submitted`/`pending_review` can be rejected; revoke requires an active allocation).
- All concurrency-sensitive operations run in Firestore transactions (holds, submit, approve,
  reject, cancel, reassign, revoke, counters, rate limits).
- Reference numbers come from transactional counters, preventing collisions.

---

## 6. Rate limiting and abuse controls

`consumeRateLimit()` is a Firestore-transaction sliding window in the server-only
`rateLimits` collection:

| Action | Limit |
| --- | --- |
| `lockSlot` | 40 / 10 minutes per user |
| `createBooking` | 20 / hour per user |
| `registerCustomer` | 10 / hour per uid |
| `createStaffUser` | 30 / hour per actor |
| `submitContactMessage` | 5 / 10 minutes per hashed IP and 8 / hour per hashed email |

The public contact form stores a SHA-256 prefix of the IP, never the raw address. Additional
business limits: one hold per resident, `maxActiveRequestsPerUser` (default 1), and hold/pending
expiry windows.

---

## 7. Privacy

- Residents can read only their own bookings, allocations, documents, notifications and profile.
- Customer documents are shared with the owning resident, not publicly.
- Contact enquiries are visible only to Admin/Developer.
- Emails are only stored in the notification email payload server-side; the browser receives
  notifications through its own authenticated listener.
- No analytics runs in emulator/local mode; production analytics is optional and only enabled
  when `VITE_FIREBASE_MEASUREMENT_ID` exists.

---

## 8. Secrets

- `.env.local`, `functions/.env.local`, `.env.*.local`, `*.key`, `*.pem`, service-account JSON,
  build output and logs are git-ignored.
- Only placeholders are committed (`.env.example`, `functions/.env.example`,
  `.env.production`).
- Email provider API keys live only in the Functions environment / Secret Manager and are never
  written to Firestore or shipped to the client.

---

## 9. Audit trail

`auditLogs` is append-only (rules deny writes) and written by Functions for security-relevant
actions such as catalog changes, bay overrides, role/status changes, booking decisions,
allocations, document generation/upload, settings changes, contact handling and sweeps. Entries
record the actor (uid, name, role), action, entity, summary, metadata and timestamp. Only
Admin/Developer can read them.

---

## 10. Limitations and operational notes

- **Cloud deployment was not verified**: the target project has Auth/Firestore/Storage disabled
  and there was no CLI login. Security behaviour was verified against the Emulator Suite (rules
  tests + real-browser flows).
- **No MFA or SSO**: only email/password. Passwords are checked for at least 8 characters with a
  letter and a number (server-side in `createStaffUser`, client-side guidance on registration),
  plus whatever Firebase Auth password policy the project enforces. Email verification is not
  enforced before a resident can hold bays.
- **Password reset** relies on Firebase Auth's `sendPasswordResetEmail` default templates.
- **PDF generation** happens in a 512 MiB / 120 s function; very large letters are not expected.
- **Uploads** are checked against a MIME allow-list and size limits on the server, but file bytes
  are not re-encoded or signature-verified. Layout images are rendered only inside the Admin app,
  and customer documents are downloaded by their owner/staff rather than rendered inline. If you
  need stricter guarantees, add magic-byte validation or a malware scan in the callables.
- **The seed script** intentionally creates demo accounts with a known password. It is for
  emulators only, refuses remote wipes, requires `ALLOW_REMOTE_SEED=1` for remote use, and demo
  accounts must never be used in production.
- **The untracked `logo.png`** in the repo root is a third-party logo unrelated to BMP; it is not
  referenced by the app and should not be published.
- Review Firebase Auth's authorized domains and the Storage/Firestore locations before going
  live; keep the project on a paid plan and enable budget alerts.
