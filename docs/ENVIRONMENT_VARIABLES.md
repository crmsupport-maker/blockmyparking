# Environment Variables

Every variable BMP reads, where it is used, and where it belongs. Never commit real values.

---

## 1. Frontend (Vite - inlined at build time)

Set in `.env.local` for local development, and in **Vercel → Project → Settings → Environment
Variables** for production. `.env.example` documents placeholders; `.env.production` is committed
and forces production defaults.

| Variable | Required | Purpose |
| --- | --- | --- |
| `VITE_FIREBASE_API_KEY` | Yes | Firebase web API key (public identifier). |
| `VITE_FIREBASE_AUTH_DOMAIN` | Yes | `<project-id>.firebaseapp.com` |
| `VITE_FIREBASE_PROJECT_ID` | Yes | `blockmyparking-3b98a` |
| `VITE_FIREBASE_STORAGE_BUCKET` | Yes | `<project-id>.firebasestorage.app` |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | Yes | Firebase sender id. |
| `VITE_FIREBASE_APP_ID` | Yes | Firebase web app id. |
| `VITE_FIREBASE_MEASUREMENT_ID` | Optional | Enables Analytics in non-emulator builds when present. |
| `VITE_FUNCTIONS_REGION` | Yes | `asia-south1` (must match `REGION` in `functions/src/config.ts`). |
| `VITE_USE_EMULATORS` | Local only | `true` connects Auth/Firestore/Functions emulators. Never `true` in Vercel. |
| `VITE_VAPID_PUBLIC_KEY` | Optional | Enables the device-notification card (`public/sw.js`). Without it, in-app notifications and email still work and the card explains push is unconfigured. The matching private key stays server-side and is never committed. |

`.env.production` (committed):

```dotenv
VITE_USE_EMULATORS=false
VITE_FUNCTIONS_REGION=asia-south1
```

Production builds load `.env.production` **over** `.env.local`, so emulator mode cannot leak
into a deployed bundle. Provide the `VITE_FIREBASE_*` values via Vercel or `.env.production.local`
(git-ignored).

```dotenv
# .env.example (template)
VITE_FIREBASE_API_KEY=your-api-key
VITE_FIREBASE_AUTH_DOMAIN=your-project-id.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=your-project-id
VITE_FIREBASE_STORAGE_BUCKET=your-project-id.firebasestorage.app
VITE_FIREBASE_MESSAGING_SENDER_ID=your-sender-id
VITE_FIREBASE_APP_ID=1:000000000000:web:0000000000000000000000
VITE_FIREBASE_MEASUREMENT_ID=G-XXXXXXXXXX
VITE_FUNCTIONS_REGION=asia-south1
VITE_USE_EMULATORS=false
```

---

## 2. Cloud Functions (server only)

Set as Function runtime environment variables (Google Cloud console / Firebase) or, for the
password, as a Firebase Functions secret. Locally they go in `functions/.env.local`
(git-ignored, loaded by the emulator).

| Variable | Required | Purpose |
| --- | --- | --- |
| `SMTP_HOST` | For SMTP | SMTP server host (e.g. `smtp.resend.com`, `smtp.sendgrid.net`, `smtp.gmail.com`). |
| `SMTP_PORT` | For SMTP | Usually `587` (STARTTLS) or `465` (implicit TLS). |
| `SMTP_SECURE` | Optional | `true` forces TLS (implied when port is 465). |
| `SMTP_USER` | For SMTP | SMTP username (often the API key id, e.g. `resend` or `apikey` for SendGrid). |
| `SMTP_PASS` | For SMTP | SMTP password / API key. **Set as a Functions secret.** |
| `SMTP_FROM_EMAIL` | Recommended | Sender address (must be verified by the SMTP provider). |
| `SMTP_FROM_NAME` | Optional | Sender display name. |
| `EMAIL_PROVIDER` | Optional | Fallback provider when SMTP is not configured: `console` (default), `resend`, `sendgrid`. |
| `EMAIL_FROM` | Optional | Fallback sender address for the provider path. |
| `EMAIL_FROM_NAME` | Optional | Fallback sender name. |
| `RESEND_API_KEY` | For Resend | Resend API key (provider path only). |
| `SENDGRID_API_KEY` | For SendGrid | SendGrid API key (provider path only). |
| `APP_BASE_URL` | Recommended | Public app URL used in invitation and verification links, e.g. `https://blockmyparking.vercel.app`. Falls back to `PUBLIC_APP_URL` / `VITE_APP_URL` / the Vercel alias. |
| `VAPID_PUBLIC_KEY` | For web push | VAPID public key (also exposed to the frontend as `VITE_VAPID_PUBLIC_KEY`). Never commit key material. |
| `VAPID_PRIVATE_KEY` | For web push | VAPID private key used when delivering push notifications. Set as a Functions secret. |
| `VAPID_SUBJECT` | Recommended with web push | Contact for the push service, e.g. `mailto:crmsupport@ratnacorp.com` (defaults to the support address). |

`functions/.env.example`:

```dotenv
EMAIL_PROVIDER=console
# SMTP_HOST=smtp.resend.com
# SMTP_PORT=587
# SMTP_SECURE=false
# SMTP_USER=resend
# SMTP_PASS=re_xxxxxxxx
# SMTP_FROM_EMAIL=parking@yourdomain.com
# SMTP_FROM_NAME=Block My Parking
# RESEND_API_KEY=re_xxxxxxxx
# SENDGRID_API_KEY=SG.xxxxxxxx
# APP_BASE_URL=https://blockmyparking.vercel.app
```

Priority: SMTP when `SMTP_HOST`, `SMTP_USER` and `SMTP_PASS` are set; otherwise the notification
provider (`systemSettings/notifications.emailProvider`, falling back to `EMAIL_PROVIDER`), and
finally the safe `console` logger.

---

## 3. Where to set what

| Location | Variables |
| --- | --- |
| `.env.local` (local dev, git-ignored) | All `VITE_*`, `VITE_USE_EMULATORS=true` |
| `functions/.env.local` (local dev, git-ignored) | `EMAIL_PROVIDER=console`, optional SMTP values |
| Vercel Environment Variables (Production) | `VITE_FIREBASE_*`, `VITE_FUNCTIONS_REGION` |
| Firebase Functions secrets | `SMTP_PASS` (`firebase functions:secrets:set SMTP_PASS`) |
| Functions runtime env (Google Cloud) | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_FROM_EMAIL`, `APP_BASE_URL`, optional provider keys |

### Setting the SMTP secret

```bash
npx firebase-tools login
npx firebase-tools functions:secrets:set SMTP_PASS
# paste the SMTP password / API key when prompted

npx firebase-tools deploy --only functions
```

The invitation and email-change callables declare the secret in their options
(`secrets: [SMTP_PASS_SECRET]`), so the runtime injects `SMTP_PASS` automatically.

Other values:

```bash
# Google Cloud console → Cloud Run functions → function → Edit → Runtime environment variables
# or via gcloud
gcloud run services update <function-name> --region asia-south1 --update-env-vars SMTP_HOST=smtp.resend.com,SMTP_PORT=587,SMTP_USER=resend,SMTP_FROM_EMAIL=parking@yourdomain.com,APP_BASE_URL=https://blockmyparking.vercel.app
```

---

## 4. Rules

- `VITE_*` values are **public** (they end up in the browser bundle). Never put SMTP or API
  secrets behind a `VITE_` name.
- `.env.local`, `functions/.env.local`, `.env.*.local`, `*.key`, `*.pem` and service-account JSON
  are git-ignored. Only `.env.example`, `.env.production` and `functions/.env.example` are
  committed.
- Rotate SMTP/API keys if they are ever pasted into chat, code or a commit.

---

## 5. Free-mode Vercel backend (Spark plan)

When the backend runs as Vercel serverless functions instead of Firebase Cloud Functions:

| Variable | Required | Purpose |
| --- | --- | --- |
| `FIREBASE_SERVICE_ACCOUNT` | Yes | Full service-account JSON used by the Admin SDK. Vercel Secret - never commit or paste it into chat. |
| `FILE_STORAGE` | Yes | `firestore` to store private files chunked in Firestore (no Cloud Storage on Spark). |
| `APP_BASE_URL` | Yes | Public site URL used in invitation / verification links. |
| `CRON_SECRET` | Yes | Random string; Vercel Cron sends it as `Authorization: Bearer <CRON_SECRET>`. |
| `FIREBASE_PROJECT_ID` | Optional | Defaults to `blockmyparking-3b98a`. |

Add them with the Vercel CLI:

```bash
vercel env add FIREBASE_SERVICE_ACCOUNT production --type secret   # paste the JSON
vercel env add FILE_STORAGE production                              # firestore
vercel env add APP_BASE_URL production                             # https://blockmyparking.vercel.app
vercel env add CRON_SECRET production                              # random string
```

`VITE_USE_EMULATORS` must be `false` in production. The frontend then posts callables to
`/api/callables` on the same origin.

---

## 6. Cloudflare R2 (server only)

Set these in the **Vercel** project (Production/Preview) or in `functions/.env.local` for local work.
Never prefix them with `VITE_`.

| Variable | Required | Purpose |
| --- | --- | --- |
| `FILE_STORAGE` | Yes for R2 | `r2` selects Cloudflare R2 (`firebase` / `firestore` keep the old backends). |
| `R2_ACCOUNT_ID` | Yes* | Cloudflare account ID (Dashboard → Account Home → Account ID). |
| `R2_ACCESS_KEY_ID` | Yes | R2 API token access key. |
| `R2_SECRET_ACCESS_KEY` | Yes | R2 API token secret (set as a Vercel Secret). |
| `R2_BUCKET_NAME` | Yes | Private BMP bucket name. |
| `R2_ENDPOINT` | Optional | Defaults to `https://<R2_ACCOUNT_ID>.r2.cloudflarestorage.com`. |
| `R2_PUBLIC_BASE_URL` | Optional | Only for genuinely public assets (e.g. a custom CDN domain). Never used for private documents. |

*`R2_ENDPOINT` can replace `R2_ACCOUNT_ID` when you prefer to set the full endpoint.

```bash
vercel env add FILE_STORAGE production            # r2
vercel env add R2_ACCOUNT_ID production
vercel env add R2_ACCESS_KEY_ID production
vercel env add R2_SECRET_ACCESS_KEY production --type secret
vercel env add R2_BUCKET_NAME production
vercel env add R2_ENDPOINT production             # optional
vercel --prod --yes
```

See [R2_STORAGE.md](R2_STORAGE.md) for the Cloudflare bucket, API token and CORS setup.

---

## 6. Gemini AI (3D bay auto-mapping)

| Variable | Required | Purpose |
| --- | --- | --- |
| `GEMINI_API_KEY` | For AI mapping | Google AI Studio API key. Server-side only (Vercel env), never `VITE_`. |
| `GEMINI_MODEL` | For AI mapping | Supported model id, e.g. `gemini-3.5-flash-lite`. |

The Developer/Admin "Suggest mapping" action in the 3D parking model viewer sends the model's node names and unmapped bay numbers to Gemini and returns validated matches only. Without the key, the action shows a clear "AI assistance is not configured" message and manual mapping keeps working.
