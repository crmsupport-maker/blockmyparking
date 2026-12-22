# Deployment

How to build and ship BMP — Block My Parking to Firebase Hosting, Cloud Functions,
Firestore and Storage. Read [FIREBASE_SETUP.md](FIREBASE_SETUP.md) first for project
configuration and the current cloud project gaps.

---

## 1. Prerequisites

| Requirement | Notes |
| --- | --- |
| Node.js **22+** (verified 24) and npm | `package.json` declares `"engines": { "node": ">=22" }`; Functions run on `nodejs22`. |
| Firebase CLI | Installed as a dev dependency (`firebase-tools` 16), use `npx firebase-tools` or `npm run …` scripts. |
| Firebase login | `npx firebase-tools login` or `GOOGLE_APPLICATION_CREDENTIALS` pointing to a service-account key stored **outside** the repo. |
| Blaze plan | Required for Functions v2 (Cloud Scheduler, Eventarc, Artifact Registry, Pub/Sub). |
| Enabled services | Auth (Email/Password), Firestore, Storage on `blockmyparking-3b98a` (or your project) — see FIREBASE_SETUP.md §3. |
| Java 21+ | Only for running the Emulator Suite locally / rules tests, not for deployment. |

The project id is read from `.firebaserc` (default `blockmyparking-3b98a`). Override per command
with `--project <id>`.

---

## 2. Pre-deploy checks

Run everything locally first:

```bash
npm install
npm --prefix functions install
npm run typecheck      # app + vite config + functions
npm run build:app      # production Vite build (VITE_USE_EMULATORS=false)
npm test               # unit tests
npm run test:rules     # Firestore rules tests (needs Java)
npm run test:e2e       # optional: real-browser flow against emulators
```

`npm run build` runs `typecheck` and then the production build, so the full `npm run deploy`
cannot ship type errors or a broken bundle.

---

## 3. Environment for the production build

- `.env.production` (committed) sets `VITE_USE_EMULATORS=false` and
  `VITE_FUNCTIONS_REGION=asia-south1`. It is loaded by `vite build --mode production` and takes
  precedence over `.env.local`.
- The production bundle still needs real `VITE_FIREBASE_*` values. Provide them via
  `.env.production.local` (git-ignored) or CI environment variables before building.
- Functions email settings are runtime configuration, not build-time: set
  `EMAIL_PROVIDER`, `EMAIL_FROM`, `EMAIL_FROM_NAME` and (when used) `RESEND_API_KEY` /
  `SENDGRID_API_KEY` in the Functions environment (see §5). Never put these in the web app env.

---

## 4. Deploy

### Everything

```bash
npm run deploy
# = npm run build && npm --prefix functions run build && firebase deploy
```

`firebase.json` deploys Firestore rules + indexes, Storage rules, Functions (predeploy compiles
`functions`), and Hosting from `dist/`.

### Incremental

```bash
npm run deploy:rules      # firestore rules, indexes, storage rules
npm run deploy:hosting    # app build + hosting only
npm --prefix functions run build && npx firebase-tools deploy --only functions
```

### Recommended order on a fresh project

1. `npm run deploy:rules` (creates indexes; Firestore will start building them).
2. `npm --prefix functions run build && npx firebase-tools deploy --only functions`.
3. Bootstrap the first Developer (see below).
4. `npm run deploy:hosting`.
5. Optionally seed demo/directory data with `ALLOW_REMOTE_SEED=1 node scripts/seed.mjs`
   (upsert only, never wipes remote data) or create content through the UI.

### Hosting details

- Serves `dist/`, rewrites every path to `/index.html` (SPA routing).
- Hashed assets get `Cache-Control: public, max-age=31536000, immutable`; `index.html` is
  `no-cache, no-store, must-revalidate`.
- Custom domain: Firebase Console → Hosting → Add custom domain (also add it to Auth
  authorized domains).

### Functions details

- Region **`asia-south1`** is fixed in `functions/src/config.ts` and applied by
  `defineCallable()` to every callable, and by the triggers themselves.
- Runtime `nodejs22`, memory defaults to 256 MiB except approval/reassignment/sweep callables
  (512 MiB / 120 s timeouts).
- `firebase.json` excludes `node_modules`, logs and `.env*` from the Functions source upload.
- Keep `VITE_FUNCTIONS_REGION` equal to the deployed region.

---

## 5. Functions environment & secrets

The Functions runtime reads email configuration from environment variables:

```dotenv
EMAIL_PROVIDER=console        # console | resend | sendgrid
EMAIL_FROM=notifications@yourdomain.com
EMAIL_FROM_NAME=Block My Parking
RESEND_API_KEY=re_...         # only for resend
SENDGRID_API_KEY=SG....       # only for sendgrid
```

Ways to set them:

- **Google Cloud Console** → Cloud Run functions → function → Edit → Runtime environment
  variables (applies to new deployments).
- **Secret Manager** for API keys (recommended), then reference them from the Functions config
  or environment.
- A local `functions/.env.local` is loaded by the emulator only and is never uploaded
  (`firebase.json` ignores `.env*`).

The provider can also be switched at runtime from **Developer/Admin → Settings → Notifications**
(`systemSettings/notifications.emailProvider`). A non-`console` setting wins; the env var is the
fallback when the setting is left on `console`. Provider API keys always come from the
environment.

---

## 6. First Developer bootstrap (required after deploy)

Fresh deployments have no staff. Either:

1. Register a resident account at `/register` (creates a `viewer`), then promote it:

   ```bash
   npm run set-role -- --email you@example.com --role developer --status active
   ```

   This needs Application Default Credentials (`gcloud auth application-default login`) or
   `--service-account <path-to-json>` (kept outside the repo).

2. Or create the account in the Firebase Console → Authentication, then run the same command.

Sign out and in again (or reload) so the new custom claims reach the client. After that,
additional staff are managed from **Developer → Users & roles** / **Admin → Team**.

---

## 7. Post-deploy verification

1. Open the Hosting URL → landing page loads, catalog section shows seeded/created projects.
2. Log in as Developer → `/developer` overview loads.
3. Resident flow: register → Find parking → hold → submit → no console errors.
4. Admin approves the request → PDF letter generated → resident downloads it from
   `/portal/documents`.
5. Contact form on the landing page → message appears in Admin → Messages.
6. Admin → Settings → Maintenance → **Run sweep now** → succeeds.
7. Check Cloud Logging for Functions errors (`[sweep]`, `[email]`, `[bmp]` prefixes) and that
   `onNotificationCreated` marks notification emails `sent` (or `failed` with a reason).

---

## 8. Rollback and operations

- **Hosting**: `npx firebase-tools hosting:rollback` (or redeploy the previous build).
- **Functions**: redeploy the previous commit (`git checkout <sha> -- functions && npm run …`).
  Deleted callables can be removed with `npx firebase-tools functions:delete <name> --region asia-south1`.
- **Rules**: redeploy from a previous commit; rules are versioned in the Firebase Console.
- **Data**: Firestore backups (scheduled exports) are recommended before destructive changes.
  The seed script never wipes remote data.
- **Monitoring**: Cloud Logging (Functions), Error Reporting, Firestore usage, and Auth user
  list. Scheduled sweep health can be checked in Cloud Scheduler.

---

## 9. Known blockers for this repository

- The cloud project `blockmyparking-3b98a` currently has **Auth, Firestore and Storage disabled**,
  so `firebase deploy` of rules/indexes/functions/hosting cannot complete until the project owner
  enables them (FIREBASE_SETUP.md §3).
- There was **no Firebase CLI login** in the development environment, so no remote deployment
  was performed or verified. Everything was validated against the local Emulator Suite.
- Functions v2 requires the **Blaze** plan; confirm billing before deploying.

Once those are resolved, `npm run deploy` is the single command that ships the full stack.

---

## 9. Production readiness gate & rollback

Do not deploy the pending scoped-rules migration without completing this gate.
Current gate verdict: **NO-GO** until backups and security headers are in place
(`docs/SECURITY_AUDIT_REPORT.md`, `PROJECT_STATUS.md`).

### Pre-deployment checklist
- [ ] Firestore PITR enabled + a recent export/backup exists, and a restore was tested
      (`docs/BACKUP_RECOVERY.md`).
- [ ] Security headers configured in Vercel (`docs/VERCEL_SECURITY_HEADERS.md`) and the
      production CSP smoke-tested on a preview deployment.
- [ ] `npm run typecheck && npm test && npm run build:app && npm run test:rules` pass.
- [ ] Full E2E passed on the final commit.
- [ ] `npm run backfill-claims -- --service-account <key> --dry-run` reviewed.
- [ ] Current Firestore rules version noted; current Vercel deployment URL saved.
- [ ] R2 (if used) configured and `npm run r2:check` passed.

### Recommended deployment order (requires authorization)
1. **Backup first** - export Firestore; note the rules version.
2. **Vercel headers** - apply in Project Settings; smoke-test on a preview deployment.
3. **Claims backfill** - `npm run backfill-claims -- --service-account <key>` (see checklist).
4. **Frontend** - `vercel --prod --yes` (contains the claim-refresh logic).
5. **Rules** - `npx firebase-tools deploy --only firestore:rules --project blockmyparking-3b98a`.
6. **Verify** - resident board, cross-project denial, admin inventory, booking hold/submit,
   invitation activation, document download, email send.

### Rollback
- **Rules:** Firebase Console → Firestore → Rules → version history → restore the previous
  version (or `git show <prev>:firestore.rules` and deploy). Takes effect immediately.
- **Frontend:** Vercel → Deployments → previous deployment → **Promote / Instant Rollback**.
- **Functions/API:** redeploy the previous git commit (`vercel --prod` after checking it out, or
  Vercel rollback).
- **Claims:** extra claims are harmless; if an account is wrong, re-run
  `npm run set-role -- --email <email> --service-account <key>` or the backfill.
- **Environment variables:** restore from the password manager; never from chat history.
- **Data:** do not overwrite production data during a rollback; restore to a scratch project
  first.

### Emergency stop
If residents lose access after the rules deploy: roll back the rules immediately (step above),
then investigate claims before redeploying.
