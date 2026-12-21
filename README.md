# BMP — Block My Parking

A production-oriented residential parking allocation and booking platform. Residents see a live,
BookMyShow-style parking board for their block, temporarily hold a bay, and submit an allotment
request. The society office reviews requests, approves and allots bays, issues PDF allotment
letters, manages inventory, customers, reports and audit logs — with four server-enforced roles.

**BMP - Block My Parking is Ratna Corp.'s residential parking platform.**

Built with **React 19 + TypeScript + Vite 8 + Tailwind CSS v4** on the frontend and
**Firebase (Auth, Firestore, Storage, Cloud Functions, Analytics)** on the backend.

---

## What is included

- **Public landing site** with live availability search, project showcase, contact form and
  forgot-password / registration flows, Ratna Corp. branding and the strict
  white/turquoise/deep-blue palette.
- **Resident portal** (`/portal`): interactive parking board (2D board and interactive 3D view)
  with legend and live statuses, atomic bay holds with countdown, request submission with terms
  acceptance, BHK entitlement summary, request history and detail view, in-app notifications,
  private document vault and profile editing with verified communication-email preferences.
- **Editor workspace** (`/editor`): request queue with review + internal notes (no approval
  rights), parking inventory management, customer directory, read-only reports and account
  permissions overview — all gated by Developer-controlled Editor permissions.
- **Admin console** (`/admin`): approval / rejection / allotment queue, parking inventory CRUD,
  Excel/CSV import & export, manual status overrides, basement layout reference images, project /
  block / basement catalog, BHK parking eligibility rules, customer CRM with document sharing and
  account controls, single-use customer invitations, Editor team management, reports & exports,
  contact enquiries, audit logs and settings.
- **Developer console** (`/developer`): system overview, user & role management (promote,
  demote, disable, delete), a dedicated **Permission Management Centre** (role-wide, per-user and
  preset permissions for every page/module/action), full system settings (including Editor
  permissions and all booking rules) and audit logs. Developers also use the Admin console at
  `/admin`.
- **Trusted backend** (Cloud Functions v2, region `asia-south1`): every business write is a
  callable that verifies the caller's Firestore profile + permissions, validates input, runs
  Firestore transactions where concurrency matters, writes audit logs and creates notifications.
- **Private file handling**: allotment letters (PDF generated with `pdfkit`), customer documents
  and layout reference images live in a fully private Storage bucket and are only reachable
  through authorised callables.
- **Scheduled / manual maintenance**: expired holds and unreviewed requests are swept every
  5 minutes in production (and on demand via the Admin "Run expiry sweep" action or the
  `runExpirySweep` callable). Expired holds release the bay and notify the resident.
- **Security rules and indexes**: `firestore.rules`, `storage.rules`, `firestore.indexes.json`.
- **Tests**: unit tests (36), Firestore rules tests (22), and a real-browser Playwright E2E flow.
- **Local demo world**: an idempotent emulator seed script with demo accounts, two projects,
  four basements, 60 bays, history and a real callable-driven workflow including a PDF letter.

---

## Tech stack

| Layer | Choice |
| --- | --- |
| UI | React 19, TypeScript 5.9, Vite 8, Tailwind CSS v4, Lucide React, Radix primitives |
| Charts / tables / exports | Recharts, `xlsx` (SheetJS) for Excel/CSV import & export |
| Routing | React Router 7 (role-guarded route trees) |
| Auth | Firebase Auth (email/password) + custom claims `{ role, status }` |
| Database | Cloud Firestore (modular SDK v13, live `onSnapshot` listeners) |
| Storage | Firebase Storage (private bucket, Admin SDK mediated) |
| Backend | Cloud Functions for Firebase v2 (Node 22, `firebase-functions` 7, `firebase-admin` 14, `pdfkit`) |
| Email | Central mail service: Nodemailer + SMTP, or `console` (default) / `resend` / `sendgrid` |
| Tests | Vitest, `@firebase/rules-unit-testing`, Playwright (headless Chrome) |
| Tooling | `firebase-tools` 16, Java 21+ (JDK 25 used locally for the Emulator Suite) |

---

## Quick start (local, Firebase Emulator Suite)

### Prerequisites

- **Node.js 22+** (verified on Node 24.13) and npm.
- **Java 21+** on `PATH` (or `JAVA_HOME`) — required by the Firebase Emulator Suite
  (verified with Temurin JDK 25).
- **Google Chrome** installed at the default location (only needed for the Playwright E2E test).
- No Firebase login or cloud project access is needed for local development.

### 1. Install dependencies

```bash
npm install
npm --prefix functions install
```

### 2. Configure environment files

No secrets are committed. Copy the examples and fill in your Firebase web app config:

```bash
cp .env.example .env.local              # Windows: copy .env.example .env.local
copy functions\.env.example functions\.env.local
```

`.env.local` must contain your Firebase web app identifiers and, for local development:

```dotenv
VITE_USE_EMULATORS=true
VITE_FUNCTIONS_REGION=asia-south1
```

`.env.production` (committed) sets `VITE_USE_EMULATORS=false` and
`VITE_FUNCTIONS_REGION=asia-south1`. Firebase web config values are identifiers, not secrets;
API keys for email providers belong only in the Functions environment, never in the client.

### 3. Build the Cloud Functions and start the emulators

```bash
npm run functions:build
npm run emulators
```

The emulator loads the compiled `functions/lib` output, so rebuild Functions after changing
`functions/src`. Emulator ports:

| Service | Port |
| --- | --- |
| Auth | 9099 |
| Firestore | 8080 |
| Functions | 5001 |
| Storage | 9199 |
| Hosting (optional) | 5050 |
| Emulator UI | 4000 |

### 4. Seed the demo world (new terminal)

```bash
npm run seed
npm run dev
```

Open <http://127.0.0.1:5173>. The Emulator UI is at <http://127.0.0.1:4000>.

Or use the combined command (assumes dependencies are installed and Functions are built):

```bash
npm run demo
```

`npm run demo` starts the emulators, waits for them, runs the seed and launches Vite. The seed
wipes emulator data and recreates the demo world deterministically, so re-run `npm run seed`
whenever you want a clean slate.

> **Local maintenance note:** the emulators are started for `auth,firestore,storage,functions`
> only, so the scheduled `expireStaleHolds` Pub/Sub trigger does not fire automatically. Use
> **Admin → Settings → Maintenance → Run sweep now** (or call the `runExpirySweep` callable) to
> exercise the exact same sweep logic on demand. The Firestore trigger for email delivery
> (`onNotificationCreated`) does run locally; with `EMAIL_PROVIDER=console` emails are written
> to the Functions emulator log.

### Demo accounts

All demo accounts use the password **`BmpDemo#2026`**. When `VITE_USE_EMULATORS=true`, the login
page shows one-click quick-fill buttons for these accounts; they are hidden in production builds.

| Role | Email | Name | Lands on |
| --- | --- | --- | --- |
| Developer | `developer@blockmyparking.test` | Aarav Mehta | `/developer` (and `/admin`) |
| Admin | `admin@blockmyparking.test` | Meera Nair | `/admin` |
| Editor | `editor@blockmyparking.test` | Rohan Iyer | `/editor` |
| Resident (Viewer) | `resident@blockmyparking.test` | Kavya Reddy | `/portal` |
| Resident | `priya@blockmyparking.test` | Priya Sharma | `/portal` |
| Resident | `arjun@blockmyparking.test` | Arjun Nair | `/portal` |
| Resident | `neha@blockmyparking.test` | Neha Kulkarni | `/portal` |
| Resident | `sana@blockmyparking.test` | Sana Qureshi | `/portal` |
| Resident | `vikram@blockmyparking.test` | Vikram Deshpande | `/portal` |

The seed also leaves a live workflow in place: Priya's request is `submitted`, Neha's is
`pending_review` (with an Editor note), and Arjun's request was approved, a PDF allotment letter
was generated, and bay A-105 was handed over (`occupied`). Bays A-103, A-104 and A-105 are held
by those requests, A-106 is temporarily locked by a demo resident, and A-107 is blocked as
unavailable.

New residents can self-register on `/register`; self-registration always creates a `viewer`
profile with an `active` account.

---

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Vite dev server on `http://127.0.0.1:5173` |
| `npm run build` | Type-check everything, then production build to `dist/` |
| `npm run build:app` | Production Vite build only (`--mode production`) |
| `npm run preview` | Preview the production build |
| `npm run typecheck` | TypeScript check for app, Vite config and Functions |
| `npm run functions:build` | Compile `functions/src` to `functions/lib` |
| `npm run emulators` | Start Auth, Firestore, Storage and Functions emulators |
| `npm run seed` | Wipe and seed already-running emulators, then run the live callable workflow |
| `npm run emulators:seed` | Start emulators, run the seed, shut down |
| `npm run demo` | Emulators + seed + Vite dev server in one command |
| `npm run set-role -- --email … --role …` | Bootstrap/repair roles and account status (claims + profile) |
| `npm test` | Vitest unit tests (`tests/unit`) |
| `npm run test:rules` | Firestore rules tests inside a Firestore emulator |
| `npm run test:e2e` | Real-browser booking-flow E2E (`tests/e2e/booking-flow.mjs`) |
| `npm run deploy` | Type-check/build app + Functions, then `firebase deploy` |
| `npm run deploy:hosting` | Build app and deploy Hosting only |
| `npm run deploy:rules` | Deploy Firestore rules/indexes and Storage rules |

### Test notes

- **Unit tests** (`npm test`): permissions, validation, import/export parsing and utility helpers.
- **Rules tests** (`npm run test:rules`): boots a temporary Firestore emulator. It needs
  `firebase-tools` (v16 is installed) and Java on `PATH`.
- **E2E** (`npm run test:e2e`): requires running emulators (`npm run emulators`), fresh seeded
  data (`npm run seed`), the Vite dev server (`npm run dev`), and Chrome. The script drives a real
  registration → hold → submit → Editor review → Admin approval + PDF download → resident
  documents/notifications → second resident → reject + auto-release flow, and fails on any
  browser console error. Optional environment variables: `BMP_BASE_URL` (default
  `http://127.0.0.1:5173`), `BMP_CHROME_PATH`, `BMP_HEADED=1`, `BMP_E2E_ARTIFACTS` (screenshot
  directory on failure).

---

## Project structure

```text
blockmyparking/
├─ src/                        # React app (feature-first)
│  ├─ pages/                   # Landing/auth + portal, editor, admin, developer pages
│  ├─ components/              # AppShell, feature views, UI primitives, layout map
│  ├─ context/                 # AuthContext (claims + profile), ToastContext
│  ├─ hooks/                   # Firestore live-listener hooks (catalog, slots, bookings, …)
│  ├─ lib/                     # firebase init, callable api client, permissions, validation,
│  │                           #   import/export, constants, documents download, utils
│  └─ types/                   # Shared document & view-model types
├─ functions/                  # Cloud Functions (TypeScript)
│  ├─ src/
│  │  ├─ index.ts              # Public callable/trigger exports
│  │  ├─ booking.ts            # Lock, submit, review, approve, reject, cancel, reassign, revoke
│  │  ├─ catalog.ts            # Projects / blocks / basements + public catalog
│  │  ├─ inventory.ts          # Slot CRUD, bulk import, override, layout references
│  │  ├─ documents.ts          # PDF allotment letters + private downloads + uploads
│  │  ├─ users.ts              # Registration, profile updates, staff/role management
│  │  ├─ settingsFns.ts        # System settings with per-section RBAC
│  │  ├─ triggers.ts           # Scheduled sweep + runExpirySweep callable
│  │  ├─ email.ts              # Notification-created trigger + provider delivery
│  │  ├─ notifications.ts      # Notification/email builder
│  │  ├─ guards.ts             # Actor resolution from token + Firestore profile
│  │  ├─ permissions.ts        # Authoritative RBAC matrix
│  │  ├─ settings.ts           # Defaults-merged settings readers
│  │  ├─ rateLimit.ts          # Firestore-backed sliding-window limiter
│  │  ├─ validate.ts, errors.ts, audit.ts, misc.ts, types.ts, config.ts
│  │  └─ …
│  ├─ .env.example             # Functions environment template (copy to .env.local)
│  └─ package.json
├─ scripts/
│  ├─ seed.mjs                 # Wipe + deterministic emulator seed + live workflow
│  └─ set-role.mjs             # Claims + profile role/status bootstrap & repair
├─ tests/
│  ├─ unit/                    # Vitest unit tests
│  ├─ rules/                   # Firestore rules tests
│  └─ e2e/booking-flow.mjs     # Playwright booking-flow E2E
├─ docs/                       # Setup, architecture, deployment, security, RBAC
├─ firebase.json, .firebaserc  # Firebase project config + emulator ports
├─ firestore.rules, storage.rules, firestore.indexes.json
├─ .env.example, .env.production, index.html, vite.config.ts, vitest*.ts
└─ …
```

---

## Routes at a glance

| Area | Routes | Allowed roles |
| --- | --- | --- |
| Public | `/`, `/login`, `/register`, `/forgot-password`, `/invite`, `/invite/:token`, `/verify-email/:token` | Anyone |
| Resident portal | `/portal`, `/portal/find`, `/portal/bookings`, `/portal/bookings/:bookingId`, `/portal/documents`, `/portal/notifications`, `/portal/profile` | `viewer` |
| Editor workspace | `/editor`, `/editor/bookings`, `/editor/inventory`, `/editor/customers`, `/editor/reports`, `/editor/account` | `editor` |
| Admin console | `/admin`, `/admin/bookings`, `/admin/inventory`, `/admin/projects`, `/admin/eligibility`, `/admin/customers`, `/admin/invitations`, `/admin/team`, `/admin/reports`, `/admin/messages`, `/admin/audit-logs`, `/admin/settings` | `admin`, `developer` |
| Developer console | `/developer`, `/developer/users`, `/developer/permissions`, `/developer/settings`, `/developer/audit-logs` | `developer` |

Route guards are a UX convenience only; every backend callable and Firestore rule re-checks
the caller's role and status.

---

## Roles at a glance

| Role | Summary |
| --- | --- |
| **Developer** | Top-level operator. Everything an Admin can do, plus project deletion, user/role management (including Admins and other Developers), account deletion, Editor permissions, and full booking rules. |
| **Admin** | Day-to-day society operator. Approves/allots/revokes/reassigns bookings, manages catalog (create projects/blocks/basements, delete blocks/basements), inventory (add/edit/delete/import/override), customers, invitations, BHK eligibility policies, Editors, reports, messages, audit logs and most settings. Cannot create or modify Admins/Developers, delete projects, or change Editor permissions. |
| **Editor** | Limited staff role. Reviews requests and adds notes (subject to `editorCanReviewBookings`), manages inventory (subject to `editorCanManageInventory`), manages customer profiles and uploads documents (subject to `editorCanUploadDocuments`), and views reports (subject to `editorCanViewReports`). Cannot approve, reject, reassign, revoke, override bay status or delete bays. |
| **Viewer (Customer)** | Resident account. Sees only their own bookings, allocations, documents and notifications, plus active catalog/slots. Holds bays, submits requests, cancels pending requests when allowed, edits own contact details and marks own notifications read. Cannot self-assign any staff role. |

See [docs/RBAC.md](docs/RBAC.md) for the full permission and route matrices.

---

## Booking lifecycle

```text
available ──lockSlot──▶ locked ──createBooking──▶ submitted ──startBookingReview──▶ pending_review
                           │                           │                                  │
                     (lock expires)                cancel/reject                      approveBooking
                           ▼                           ▼                                  ▼
                      available              cancelled / rejected          approved (letter failed)
                                                                                               │
                                                                       letter generated ──▶ allocated ──▶ occupied
```

- Bay statuses: `available`, `locked`, `pending`, `approved`, `allocated`, `occupied`, `reserved`,
  `unavailable`. Legend colours: green = available, yellow = temporarily locked, blue = pending
  approval, red = allocated/unavailable, grey = reserved.
- Request statuses: `submitted`, `pending_review`, `approved`, `rejected`, `expired`, `cancelled`,
  `allocated`, `occupied`.
- Holds use Firestore transactions with a configurable duration (`lockDurationMinutes`, default
  15). Duplicate active requests are blocked by `maxActiveRequestsPerUser` (default 1).
- Approving runs the allotment transaction and generates a versioned PDF allotment letter. If
  letter generation fails, the request stays `approved` and the sweep (or a manual retry)
  recovers it — the approval itself is never lost.
- References: bookings `BMP-YYYY-NNNNNN`, allocations `ALC-YYYY-NNNNNN`, letters
  `PREFIX/PROJECT/YEAR/NNNNN/Vn` and documents `BMP/DOC/YYYY/NNNNN`, issued from transactional
  server counters.

---

## Documentation

- [docs/FIREBASE_SETUP.md](docs/FIREBASE_SETUP.md) — Firebase project setup, services, env
  vars, emulators, first Developer bootstrap, SMTP secrets and the current cloud project gaps.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — data model, callable catalogue, booking engine,
  notifications/email, PDF letters, frontend structure.
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) — production build, deployment order, Functions
  environment variables, post-deploy checks, rollback and known blockers.
- [docs/SECURITY.md](docs/SECURITY.md) — identity/claims model, Firestore & Storage rules,
  callable authorization, validation, rate limits, privacy and honest limitations.
- [docs/RBAC.md](docs/RBAC.md) — roles, permission matrix, Editor permission toggles, route
  guards and account-management rules.
- [docs/ADMIN_ACCOUNT_SETUP.md](docs/ADMIN_ACCOUNT_SETUP.md) — first Developer, Admin/Editor
  accounts, permission centre, BHK rules, invitations, SMTP.
- [docs/ENVIRONMENT_VARIABLES.md](docs/ENVIRONMENT_VARIABLES.md) — every env var and where it
  belongs.
- [docs/GITHUB_SETUP.md](docs/GITHUB_SETUP.md) — repository workflow (including the SHA-256
  remote note).
- [docs/VERCEL_DEPLOYMENT.md](docs/VERCEL_DEPLOYMENT.md) — Vercel build, env, domains and
  troubleshooting.

---

## Deployment status (honest note)

The application is fully developed and verified locally against the **Firebase Emulator Suite**
(Auth, Firestore, Storage, Functions) with unit tests, rules tests and real-browser end-to-end
flows.

The cloud Firebase project `blockmyparking-3b98a` is **not yet ready for deployment**:

- **Firebase Auth, Cloud Firestore and Cloud Storage are not enabled** on the cloud project (the
  console/API reports them as disabled), so rules, indexes, functions and hosting could not be
  deployed or verified remotely.
- The environment had **no Firebase CLI login**, and no billing/Blaze plan confirmation for
  Functions v2 (Eventarc, Pub/Sub Scheduler, Artifact Registry).

Everything needed to finish the cloud rollout once the project owner enables those services is
documented in [docs/FIREBASE_SETUP.md](docs/FIREBASE_SETUP.md) and
[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). No credentials or environment files are committed.

---

## Deployment modes

BMP supports two backend deployments from the same codebase:

| Mode | Backend | Requirements | Use when |
| --- | --- | --- | --- |
| **Firebase mode** | Cloud Functions v2 + Firebase Storage | Blaze plan | You want triggers, 5-minute sweeps and Firebase-native deployment |
| **Free mode** | Vercel serverless functions (`api/`) + Firestore file storage | Spark plan + Vercel Hobby | You want zero billing; the callables run on Vercel, files are stored in Firestore |

In free mode the frontend posts to `/api/callables` on Vercel with a Firebase ID token; the
same callable handlers run there with the Admin SDK. A daily Vercel Cron runs the expiry sweep.
Set `FILE_STORAGE=firestore`, `FIREBASE_SERVICE_ACCOUNT`, `APP_BASE_URL` and `CRON_SECRET` in
Vercel (see [docs/VERCEL_DEPLOYMENT.md](docs/VERCEL_DEPLOYMENT.md) and
[docs/ENVIRONMENT_VARIABLES.md](docs/ENVIRONMENT_VARIABLES.md)).
