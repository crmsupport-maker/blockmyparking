# Vercel Security Headers

`vercel.json` uses `routes` for SPA + API routing, and Vercel does not allow `routes` to be
combined with `headers`. Because routing correctness is more critical than duplicating it here,
the security headers are configured in the Vercel project settings instead:

**Vercel → Project `blockmyparking` → Settings → Headers** (apply to `/(.*)`).

| Header | Value |
| --- | --- |
| `X-Content-Type-Options` | `nosniff` |
| `X-Frame-Options` | `DENY` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=(), payment=()` |
| `Strict-Transport-Security` | `max-age=63072000; includeSubDomains` |
| `Content-Security-Policy` | see below |

```text
default-src 'self';
script-src 'self';
style-src 'self' 'unsafe-inline';
img-src 'self' data: blob: https:;
font-src 'self' data:;
connect-src 'self' https://*.googleapis.com https://*.firebaseio.com wss://*.firebaseio.com https://*.cloudfunctions.net https://*.r2.cloudflarestorage.com;
frame-src 'self' https://*.firebaseapp.com;
worker-src 'self' blob:;
object-src 'none';
base-uri 'self';
form-action 'self';
frame-ancestors 'none'
```

Notes:
- `style-src 'unsafe-inline'` is required by Tailwind/Radix inline styles.
- `connect-src` must include the Firebase Auth/Firestore endpoints and the R2 S3 endpoint used
  for presigned uploads. Add any new integration domain before shipping it.
- The policy was verified against the running app in Chrome with the header injected on every
  response (sign-in, Firestore listeners, admin pages) with no CSP violations.

Alternative (needs a routing retest): switch `routes` to `rewrites` and put `headers` in
`vercel.json`. That was deliberately not done in this pass because `vercel build` could not run in
the local environment and production routing must not be risked without verification.
