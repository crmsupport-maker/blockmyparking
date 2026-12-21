# Firebase Setup

This guide covers how BMP — Block My Parking is wired to Firebase, how to run everything locally
against the Firebase Emulator Suite, and what still has to be enabled in the cloud project
`blockmyparking-3b98a` before a remote deployment can succeed.

---

## 1. Firebase services used

| Service | Purpose in BMP |
| --- | --- |
| **Firebase Authentication** | Email/password accounts for residents and staff. Password reset emails come from Firebase Auth itself. |
| **Cloud Firestore** | Primary datastore (`users`, `projects`, `blocks`, `basements`, `parkingSlots`, `bookings`, `allocations`, `documents`, `notifications`, `auditLogs`, `systemSettings`, `contactMessages`, counters and rate-limit buckets). |
| **Cloud Storage** | A single private bucket holding generated allotment-letter PDFs, uploaded customer documents and basement layout reference images. No client SDK access. |
| **Cloud Functions for Firebase (2nd gen, Node 22, `asia-south1`)** | All business writes (callables) plus two triggers: a 5-minute scheduled expiry sweep and a Firestore trigger that delivers notification emails. |
| **Cloud Scheduler / Pub/Sub / Eventarc / Artifact Registry** | Provisioned automatically by Functions v2 on the Blaze plan (required for `onSchedule` and callable deployments). |
| **Firebase Hosting** | Configured in `firebase.json` to serve the built SPA from `dist/` with rewrites to `index.html`. |
| **Google Analytics for Firebase** | Optional. Initialised only in non-emulator builds when `VITE_FIREBASE_MEASUREMENT_ID` is present. |

The web app config values (`VITE_FIREBASE_*`) are client-side identifiers, not secrets. Access is
controlled by the security rules and Cloud Functions.

---

## 2. Current cloud project status (important)

The committed `.firebaserc` points at `blockmyparking-3b98a`, but at the time of writing:

- **Firebase Auth, Cloud Firestore and Cloud Storage are not enabled** on that project. The
  Firebase/Google APIs report them as disabled, so rules, indexes, functions, Storage and Hosting
  could not be deployed or verified remotely.
- The environment used for development had **no Firebase CLI login**, and no confirmation that
  the project is on the **Blaze** plan (required for Functions v2 / Cloud Scheduler).
- As a result, every verification in this repository (unit tests, rules tests, the Playwright
  end-to-end booking flow and manual live-write checks) ran against the **local Firebase
  Emulator Suite**, not the cloud project.

Nothing in the repository hides this: `.env.local` is git-ignored, `.env.production` forces
`VITE_USE_EMULATORS=false`, and no credentials or API keys are committed.

---

## 3. Enabling the cloud project (owner checklist)

Do these once in the [Firebase Console](https://console.firebase.google.com/) for
`blockmyparking-3b98a` (or your own project):

1. **Billing** — upgrade the project to the **Blaze (pay as you go)** plan. Functions v2 callables
   and the scheduled sweep cannot be deployed on Spark.
2. **Authentication** — *Build → Authentication → Get started*, then enable the **Email/Password**
   sign-in provider. Add your production domain under *Settings → Authorized domains*.
3. **Cloud Firestore** — *Build → Firestore Database → Create database*. Choose **Production
   mode**, region **`asia-south1`** (Mumbai) to match the Functions region, and leave rules/indexes
   to `npm run deploy:rules` (or paste `firestore.rules` / `firestore.indexes.json`).
4. **Cloud Storage** — *Build → Storage → Get started*. The web config's
   `VITE_FIREBASE_STORAGE_BUCKET` should be your bucket (for new projects typically
   `<project-id>.firebasestorage.app`). The Functions code resolves the bucket from
   `FIREBASE_STORAGE_BUCKET` / `FIREBASE_CONFIG` via `defaultBucket()` in
   `functions/src/firebase.ts`.
5. **Web app registration** — *Project settings → Your apps → Web (`</>`)*. Copy the generated
   config values into `.env.local` (or CI secrets / `.env.production.local`) as `VITE_FIREBASE_*`.
   Enable Google Analytics only if you want the optional `VITE_FIREBASE_MEASUREMENT_ID`.
6. **CLI login** — `npx firebase-tools login` (or set `GOOGLE_APPLICATION_CREDENTIALS` to a
   service-account key stored outside the repo).
7. Deploy rules, indexes, Functions and Hosting as described in [DEPLOYMENT.md](DEPLOYMENT.md).

Verify the state of the cloud project at any time with:

```bash
npx firebase-tools projects:list
npx firebase-tools apps:list
```

---

## 4. Environment files

| File | Committed? | Purpose |
| --- | --- | --- |
| `.env.example` | Yes | Template for the web app — placeholders only. |
| `.env.local` | **No** (git-ignored) | Your local Firebase web config. For local development it sets `VITE_USE_EMULATORS=true`. |
| `.env.production` | Yes | Production build defaults: `VITE_USE_EMULATORS=false`, `VITE_FUNCTIONS_REGION=asia-south1`. Loaded by `vite build --mode production` and **takes precedence over `.env.local`**. |
| `.env.production.local` | **No** (git-ignored) | Optional place to give the production build real `VITE_FIREBASE_*` values without touching `.env.local`. |
| `functions/.env.example` | Yes | Template for server-side email provider variables. |
| `functions/.env.local` | **No** (git-ignored) | Loaded by the Functions emulator; never uploaded in deploys (`firebase.json` ignores `.env*`). |

Web app variables (`.env.local`):

```dotenv
VITE_FIREBASE_API_KEY=...
VITE_FIREBASE_AUTH_DOMAIN=<project-id>.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=<project-id>
VITE_FIREBASE_STORAGE_BUCKET=<project-id>.firebasestorage.app
VITE_FIREBASE_MESSAGING_SENDER_ID=...
VITE_FIREBASE_APP_ID=...
VITE_FIREBASE_MEASUREMENT_ID=G-...        # optional
VITE_FUNCTIONS_REGION=asia-south1
VITE_USE_EMULATORS=true                    # local only
```

> The Functions region is hard-coded to `asia-south1` in `functions/src/config.ts` (`REGION`).
> Keep `VITE_FUNCTIONS_REGION` in sync with it.

Functions email variables (`functions/.env.local` locally, or Cloud Functions runtime
environment / Secret Manager in the cloud):

```dotenv
EMAIL_PROVIDER=console        # console | resend | sendgrid
EMAIL_FROM=notifications@yourdomain.com
EMAIL_FROM_NAME=Block My Parking
# RESEND_API_KEY=re_...
# SENDGRID_API_KEY=SG....
```

Resolution order in `functions/src/email.ts`:

1. The `emailProvider` field saved in `systemSettings/notifications` (Developer-configurable).
2. If that setting is left at the safe `console` default and `EMAIL_PROVIDER` is `resend` or
   `sendgrid`, the environment variable wins.
3. Provider API keys and `EMAIL_FROM` are read **only** from the Functions environment. They are
   never stored in Firestore or sent to the browser.

With `console`, every outbound email is written as a structured `[email:console]` log line and the
notification is marked as sent with a `console-…` id. Delivery failures are recorded on the
notification (`email.status = 'failed'`, `email.error`) and never block the in-app notification.

---

## 5. Local development with the Emulator Suite

### Prerequisites

- **Node.js 22 or newer** (verified on Node 24) and npm.
- **Java 21 or newer** for the Firebase Emulator Suite (verified with Eclipse Temurin JDK 25).
  If `java` is not on `PATH`, point `JAVA_HOME` at the JDK for the terminal session.
- **Google Chrome** in its default location (only for `npm run test:e2e`).
- No Firebase login or network access is needed for local development.

### Emulator ports

Configured in `firebase.json`:

| Emulator | Port |
| --- | --- |
| Auth | 9099 |
| Firestore | 8080 (WebChannel 9150) |
| Functions | 5001 |
| Storage | 9199 |
| Hosting | 5050 |
| Emulator UI | 4000 |
| Hub | 4400 |
| Logging | 4500 |

### Steps

```bash
npm install
npm --prefix functions install
npm run functions:build      # tsc -> functions/lib (emulator loads compiled JS)
npm run emulators            # terminal 1: auth, firestore, storage, functions
npm run seed                 # terminal 2: wipes emulator data + demo world + live workflow
npm run dev                  # terminal 2: Vite on http://127.0.0.1:5173
```

`npm run demo` runs emulators, waits for them, seeds and starts Vite in one command (Functions
must already be built).

- App: <http://127.0.0.1:5173>
- Emulator UI: <http://127.0.0.1:4000>
- Demo accounts and password: see [README.md](../README.md#demo-accounts)
  (`BmpDemo#2026`; quick-fill buttons are shown on `/login` only when
  `VITE_USE_EMULATORS=true`).

### Emulator behaviour notes

- **Data is in-memory.** The emulators are started without `--import`/`--export-on-exit`, so
  stopping them discards all data. Run `npm run seed` again after every restart. The seed wipes
  Auth (accounts), Firestore (collections), and Storage (files) in the running emulators before
  writing deterministic demo data and running a real callable workflow (hold → submit → review →
  approve → PDF letter → handover).
- **Scheduled sweep is not automatic locally.** `npm run emulators` starts only
  `auth,firestore,storage,functions` (no Pub/Sub emulator), so the `expireStaleHolds` schedule
  trigger is not loaded. The exact same `runSweep()` logic is exposed through the
  `runExpirySweep` callable and the **Admin → Settings → Maintenance → Run sweep now** button.
  In production the schedule fires every 5 minutes (Asia/Kolkata).
- **Email trigger works locally.** `onNotificationCreated` is a Firestore trigger, so it runs in
  the Functions emulator whenever a notification with `email.status === 'pending'` is created;
  with the default `console` provider the email preview appears in the emulator log.
- **Storage emulator host bridge.** The Functions emulator exports
  `FIREBASE_STORAGE_EMULATOR_HOST`; `functions/src/firebase.ts` copies it to `STORAGE_EMULATOR_HOST`
  so the Admin SDK Storage client talks to port 9199.
- **`npm run seed` vs `npm run emulators:seed`.** `seed` targets already-running emulators.
  `emulators:seed` boots emulators, runs the seed and shuts them down (useful for CI). Pointing
  the seed at a real project requires `ALLOW_REMOTE_SEED=1` and it never wipes remote data.

---

## 6. Bootstrapping the first Developer

Self-registration (`/register` → `registerCustomer`) can only ever create a `viewer` profile with
`status: active`. Staff roles are assigned with `scripts/set-role.mjs`, which updates **both**
the Firebase Auth custom claims (`{ role, status }`) and the authoritative `users/{uid}` profile:

```bash
# 1. Create the account (Firebase Console → Authentication → Users → Add user,
#    or register through /register and then promote it).

# 2. Local emulators: promote an existing emulator account
npm run set-role -- --email you@example.com --role developer --status active --emulators

# Remote project: uses Application Default Credentials (gcloud auth application-default login)
# or a service-account key kept outside the repo
npm run set-role -- --email you@example.com --role developer --status active
npm run set-role -- --email you@example.com --role developer --service-account C:\keys\bmp.json

# Disable / re-enable an account
npm run set-role -- --email former@example.com --status disabled --emulators

# Preview without writing
npm run set-role -- --email you@example.com --role admin --dry-run
```

Once a Developer exists, additional roles are managed from **Developer → Users & roles** or
**Admin → Team** in the app.

> Role or status changes take effect for the user on their next token refresh. `AuthContext`
> force-refreshes the ID token when the Firestore profile and claims disagree and signs out
> disabled accounts; the server always re-reads `users/{uid}` on every callable, so a stale token
> can never grant access.

---

## 7. Data model, rules and indexes

- Collections: flat top-level `users`, `projects`, `blocks`, `basements`, `parkingSlots`,
  `bookings`, `allocations`, `documents`, `notifications`, `auditLogs`, `systemSettings`,
  `contactMessages`, plus server-only `counters` and `rateLimits`.
- Security rules live in `firestore.rules` and `storage.rules`. Storage denies all direct access;
  Firestore denies all business writes and only allows a resident to flip `read`/`readAt` on their
  own notifications.
- Composite indexes required by dashboard, queue and sweep queries are declared in
  `firestore.indexes.json` (slot status/lock expiry, slots by project/block/basement, bookings by
  status/expiresAt, bookings by user, notifications by user/createdAt).
- Deploy them with `npm run deploy:rules` (see [DEPLOYMENT.md](DEPLOYMENT.md)).

---

## 8. Troubleshooting

| Symptom | Cause / fix |
| --- | --- |
| `firebase emulators:start` errors about Java or exits immediately | Java 21+ is missing from `PATH` / `JAVA_HOME`. Set `JAVA_HOME` to a JDK 21+ folder and prepend `%JAVA_HOME%\bin` to `PATH`. |
| Callables fail with `not-found` or internal errors about functions | `functions/lib` is missing or stale. Run `npm run functions:build` and restart the emulators. |
| App shows "Missing Firebase configuration" | `.env.local` is absent or lacks `VITE_FIREBASE_*`. Restart `npm run dev` after editing env files. |
| Production URL talks to emulators or local URL talks to the cloud | `VITE_USE_EMULATORS` — `.env.production` forces `false` for production builds; `.env.local` should be `true` for local work. |
| Cloud deploy fails with "Firebase Auth / Firestore / Storage has not been used" or billing errors | The service is not enabled on the project or the project is not on Blaze. Complete section 3. |
| Scheduled sweep never runs in production | Check Cloud Scheduler / Pub/Sub in Google Cloud for the `expireStaleHolds` job, or run **Run sweep now** as Admin/Developer. |
| Emails stay `pending` / `failed` in notifications | Check `EMAIL_PROVIDER`, provider API key, and the `emailFrom` domain verification (Resend/SendGrid). Delivery failures are recorded in `notifications.email.error`. |
| Login works but every callable returns permission denied | Custom claims and the `users/{uid}` profile are out of sync. Run `npm run set-role -- --email … --role … --status active`. |

---

## 9. SMTP, secrets and the newer modules

### Email delivery (Nodemailer + SMTP)

`functions/src/mail.ts` is the single mail service. When `SMTP_HOST`, `SMTP_USER` and
`SMTP_PASS` are configured it sends through Nodemailer; otherwise it falls back to the
notification provider (`console` by default, or `resend`/`sendgrid`).

Set the SMTP password as a Functions secret (declared by the invitation and email-change
callables):

```bash
npx firebase-tools functions:secrets:set SMTP_PASS
```

Set the non-secret values as Functions runtime environment variables:

```text
SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_FROM_EMAIL, SMTP_FROM_NAME, APP_BASE_URL
```

`APP_BASE_URL` is the public site URL used inside invitation and verification emails
(e.g. `https://blockmyparking.vercel.app`). See [ENVIRONMENT_VARIABLES.md](ENVIRONMENT_VARIABLES.md).

### New Firestore collections

| Collection | Purpose | Client access |
| --- | --- | --- |
| `customerInvitations` | Invitation records (hashed token, customer snapshot, status, email logs) | Admin read only; writes via callables |
| `permissionPresets` | Reusable permission bundles for the Developer centre | None (callable only) |
| `systemSettings/rolePermissions` | Role permission matrix | Staff read; callable writes |
| `systemSettings/eligibility` | Global BHK fallback policy | Staff read; callable writes |
| `users/{uid}.permissionOverrides` | Per-user grants/denies | Read by self/staff; callable writes |

Project-specific BHK policies live on `projects/{id}.parkingPolicy`.

### New callables

```text
getPermissionCentre, getMyPermissions, saveRolePermissions, saveUserPermissions,
savePermissionPreset, deletePermissionPreset, applyPermissionPreset,
saveParkingPolicy,
createCustomerInvitation, resendCustomerInvitation, revokeCustomerInvitation,
getCustomerInvitationByToken, activateCustomerInvitation,
requestEmailChange, confirmEmailChange, cancelEmailChange
```

`getCustomerInvitationByToken` and `activateCustomerInvitation` are public (token-authenticated)
and rate-limited; the rest require an active account with the matching permission.

### 3D layout

The parking board has a 3D view toggle (CSS-3D projection of the live inventory with zoom,
rotate, pan and click-to-select). It uses the existing `parkingSlots` data and the layout
reference image upload described above - no extra Firebase service is required.

### Enabling the cloud services

Nothing in this section changes the earlier requirement: the cloud project must have Auth,
Firestore, Storage and Blaze billing enabled before any of it can be deployed remotely.
