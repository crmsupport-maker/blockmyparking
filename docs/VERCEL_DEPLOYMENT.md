# Vercel Deployment

The BMP frontend is deployed on Vercel; Cloud Functions, Firestore rules and indexes are deployed
separately with the Firebase CLI.

Live project: `blockmyparking` (scope `patelhet0507s-projects`)
Production aliases: <https://blockmyparking.vercel.app>,
<https://blockmyparking-patelhet0507s-projects.vercel.app>

---

## 1. What Vercel builds

Vercel must build **only the Vite frontend**. `vercel.json` pins this:

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "framework": "vite",
  "buildCommand": "npm run build:app",
  "outputDirectory": "dist",
  "installCommand": "npm install",
  "rewrites": [{ "source": "/(.*)", "destination": "/index.html" }]
}
```

Why not `npm run build`? The root build also type-checks `functions/`, and Vercel installs only the
root dependencies (no `pdfkit`, `firebase-functions`, …), which produced errors such as:

```text
src/documents.ts(1,25): error TS2307: Cannot find module 'pdfkit'
src/email.ts(1,35): error TS2307: Cannot find module 'firebase-functions/v2/firestore'
```

`build:app` runs `vite build --mode production` only. Functions are deployed by Firebase.

The rewrite makes client-side routes (`/invite/...`, `/portal/...`) work on refresh; Vercel still
serves real static assets first.

---

## 2. Environment variables (Production)

Set these in Vercel → Project → **Settings → Environment Variables** (Production, and Preview if
desired):

```text
VITE_FIREBASE_API_KEY
VITE_FIREBASE_AUTH_DOMAIN
VITE_FIREBASE_PROJECT_ID
VITE_FIREBASE_STORAGE_BUCKET
VITE_FIREBASE_MESSAGING_SENDER_ID
VITE_FIREBASE_APP_ID
VITE_FIREBASE_MEASUREMENT_ID        # optional
VITE_FUNCTIONS_REGION=asia-south1
```

Do **not** set `VITE_USE_EMULATORS=true` in Vercel. `.env.production` already forces
`VITE_USE_EMULATORS=false`.

Note: Vercel flags names containing `API_KEY`; when adding `VITE_FIREBASE_API_KEY` choose
**Config** (it is a public Firebase web identifier, not a secret). Server secrets (SMTP, Resend,
SendGrid) belong to Firebase Functions, never Vercel.

CLI alternative:

```bash
vercel link --project blockmyparking --scope patelhet0507s-projects
vercel env add VITE_FIREBASE_API_KEY production --type config
# ... repeat for each variable
```

---

## 3. Deploy

### Option A - Git integration (auto deploy)

1. Vercel → **Add New → Project** → import `crmsupport-maker/blockmyparking`.
2. Root Directory: `./`. Framework: Vite (or "Other" - `vercel.json` decides).
3. Add the environment variables above.
4. Deploy. Every push to `main` then deploys Production.

If pushes do not trigger deployments, the project is not connected to the repo: Project →
Settings → Git → connect it and set the Production Branch to `main`.

### Option B - CLI (used here)

```bash
vercel login
vercel link --yes --project blockmyparking --scope patelhet0507s-projects
vercel --prod --yes
```

The CLI prints the deployment URL and aliases it to the production domains.

### Custom domains

Vercel → Project → **Domains** → add the domain and configure the DNS records Vercel shows.
Then add the same domain to Firebase Auth → Settings → **Authorized domains**, otherwise sign-in
and password reset emails will be rejected.

---

## 4. Pairing Vercel with Firebase

The frontend on Vercel talks to the Firebase project. Deploy the backend separately:

```bash
npm run functions:build
npx firebase-tools login
npx firebase-tools deploy --only firestore:rules,firestore:indexes,storage
npx firebase-tools deploy --only functions
```

Until Auth/Firestore/Storage are enabled on `blockmyparking-3b98a`, the Vercel site loads but
sign-in and data calls will fail. See [FIREBASE_SETUP.md](FIREBASE_SETUP.md).

---

## 5. Verification checklist

- Landing page loads at the production URL.
- Browser console has no Firebase config warnings.
- `/login` works and redirects to the right workspace.
- A deep link such as `/portal` works on refresh (rewrite).
- Password-reset email arrives and its link returns to the Vercel domain.
- Invitation link `/invite/<token>` opens on the Vercel domain.

---

## 6. Troubleshooting

| Symptom | Cause / fix |
| --- | --- |
| `TS2307` for `pdfkit` / `firebase-functions` | Vercel ran the full `npm run build`. Set the build command to `npm run build:app` (or keep `vercel.json`). |
| 404 on refresh of `/portal` | Missing SPA rewrite. Keep the `rewrites` entry in `vercel.json`. |
| App loads but Firebase says "configuration missing" | Env vars missing at build time. Add them and redeploy (Vite inlines them at build). |
| `auth/unauthorized-domain` on sign-in/reset | Add the Vercel domain (and custom domain) to Firebase Auth authorized domains. |
| Deployment Protection blocks the URL | Vercel → Settings → Deployment Protection → disable Vercel Authentication for a public site. |
| Push to GitHub does not deploy | Git integration not connected, wrong Production Branch, or the GitHub app lacks repo access. |
| Old bundle after deploy | Hard refresh; hashed assets are immutable, `index.html` is no-store. |
| Build fails on Node version | Project uses Node 26.x on Vercel; `package.json` requires `>=22`, so 22/24/26 all work. |

---

## 7. Free mode: Firebase Spark + Vercel serverless backend

When the Firebase project stays on the free **Spark** plan (Cloud Functions and Cloud
Storage are Blaze-only), BMP runs its trusted backend on **Vercel Hobby** instead:

- `api/callables.ts` dispatches the existing callables. The browser posts
  `{ "name": "approveBooking", "data": { ... } }` to `/api/callables` with its Firebase ID
  token; the function verifies the token through the Admin SDK and calls the same
  `firebase-functions` handler. No business logic is duplicated.
- `api/cron/sweep.ts` runs the expiry sweep + drains queued emails. On Hobby, Vercel Cron is
  limited to once per day (`0 3 * * *` in `vercel.json`); Admins can still run the sweep on
  demand from the UI.
- Private files (allotment letters, customer documents, layout images) are stored chunked in
  Firestore when `FILE_STORAGE=firestore`. `firestore.rules` denies all client access to the
  `fileBlobs` collection; files move only through callables.
- Firestore triggers (`onNotificationCreated`) do not exist on Vercel, so queued notification
  emails are drained inline after each callable request (and by the cron).

Required Vercel environment variables for this mode:

| Variable | Value |
| --- | --- |
| `FIREBASE_SERVICE_ACCOUNT` | Full service-account JSON (Secret; never commit it) |
| `FILE_STORAGE` | `firestore` |
| `APP_BASE_URL` | `https://blockmyparking.vercel.app` |
| `CRON_SECRET` | Random string; Vercel sends it to cron endpoints as a Bearer token |
| `VITE_USE_EMULATORS` | `false` (must not be `true` in production) |
| `SMTP_*` | Optional; add when real email delivery is configured |

Deploy:

```bash
vercel --prod --yes
```

Limitations of free mode (documented deliberately):

- Vercel Hobby is intended for non-commercial use; review Vercel's terms for a commercial deployment.
- The scheduled sweep runs daily, not every 5 minutes. Holds also expire lazily and can be swept on demand.
- Firestore free quotas (50k reads / 20k writes / 1 GiB per day-ish limits) apply to files stored in Firestore.
- Vercel functions have execution time and size limits; the dispatcher bundles the backend into one function.
