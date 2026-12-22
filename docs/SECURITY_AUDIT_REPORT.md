# BMP Security Audit Report

Audit date: 22 December 2026 · Repository: `crmsupport-maker/blockmyparking` · Scope: frontend,
Vercel serverless backend, Firestore/Storage rules, callables, file storage, email, Gemini,
deployment configuration and dependencies.

No credentials are reproduced in this report.

---

## A. Executive Summary

BMP already has a strong server-authoritative model: the browser cannot write business data,
every mutation runs through a callable that resolves the caller's role/status from Firestore, and
files are private. During this pass I found **no confirmed Critical access-control bypass** and no
way for a Viewer, Editor or Admin to escalate to a higher role through the audited code paths.

Six concrete weaknesses were fixed (open CORS, a fail-open maintenance endpoint, a fragile
public-dispatch allow-list, MIME-only upload validation, an unscoped presign path and missing API
response headers). The most important remaining risks are:

1. Firestore rules allow any active Viewer to read every active parking slot (cross-project
   enumeration, including staff UIDs). **Medium** – remediation needs project/block claims.
2. The `xlsx` library has unpatched high-severity advisories. **High advisory**, staff-only input.
3. Editors can download every resident's private documents by default. **Medium** – by design,
   but broader than least privilege.
4. No CSP / static security headers on the Vercel frontend. **Medium**.

Dependencies currently report 23 advisories (6 high, 17 moderate), mostly transitive build/dev
packages plus `xlsx`.

---

## B. Vulnerabilities Found

| # | Vulnerability | Severity | Affected component | Exploitation | Impact |
|---|---|---|---|---|---|
| 1 | Permissive CORS on callables | Medium | `functions/src/https.ts`, firebase-functions `onCall` defaults | Any website can call the API from a browser; it still needs a victim's Firebase ID token (not sent to third parties) | Limited token-relay surface, confusing error behaviour |
| 2 | Maintenance endpoint fails open without a secret | Medium | `api/cron/sweep.ts` | If `CRON_SECRET` were unset, anyone could invoke the sweep repeatedly | Resource/cost abuse, lock-release churn; no data disclosure |
| 3 | Public dispatcher relied on a hand-maintained deny-list | Medium | `api/callables.ts` | A future non-callable export (helper/trigger) could become publicly invokable if forgotten in the list | Depends on the export; potentially data/action exposure |
| 4 | Upload validation trusted the declared MIME type | Medium | `functions/src/documents.ts`, `inventory.ts` | A staff user could label non-PDF/PNG content as an allowed type | Malware distribution to residents via document downloads |
| 5 | Presigned download did not check the record's storage provider | Low | `functions/src/documents.ts` | A legacy document stored elsewhere would request a presign for a non-existent R2 key | Failed downloads; no data exposure |
| 6 | Prompt injection through drawing text / node names | Low | `functions/src/layoutParsers.ts`, `threeDMapping.ts`, Gemini calls | Text inside a drawing or model could try to instruct the model | Model output manipulated; server validation + mandatory human confirmation limit impact |
| 7 | API responses lacked `no-store`/`nosniff` | Low | `api/_backend.ts` | Cached sensitive API responses; MIME sniffing | Information caching, low XSS surface |
| 8 | Viewer can read all active parking slots | Medium | `firestore.rules` (`parkingSlots`) | Any active customer issues `where('isActive','==',true)` from the client SDK | Cross-project privacy leak (bay states, `lockedBy`/`pendingUserId`/`allocatedTo` UIDs, notes) |
| 9 | Editors can download every resident's private documents | Medium | `functions/src/permissions.ts` (Editor grants), `getDocumentDownload` | An Editor account downloads another resident's KYC/letters by document id | Privacy/least-privilege issue; IDs are not guessable but are readable to staff |
| 10 | `xlsx@0.18.5` prototype pollution / ReDoS advisories | High (advisory) | `src/lib/importExport.ts`, inventory import/export | A malicious spreadsheet processed by a staff browser | Client-side prototype pollution / denial of service in staff sessions |
| 11 | No static CSP / anti-framing headers | Medium | Vercel frontend hosting | Clickjacking; reduced XSS containment | UI redress, weaker defence in depth |
| 12 | Account existence disclosure | Low | `requestEmailChange` | An authenticated user tests whether an email has an account | Minor privacy leak |
| 13 | Diagnostic `sendTestEmail` remains in production | Low | `functions/src/misc.ts`, Developer settings | An Admin/Developer can send arbitrary test mail | Abuse/mail-reputation risk if an admin account is compromised |
| 14 | Transitive dependency advisories | Moderate/High | `@vercel/node`, `tar`, `undici`, `@fastify/busboy`, `path-to-regexp` | Build-time/dev tooling or server dependencies | Depends on the package; mostly tooling |

---

## C. Vulnerabilities Fixed

| # | Fix | Files | Verification |
|---|---|---|---|
| 1 | Callables now apply an `ALLOWED_ORIGINS` allow-list when configured (production is configured with the two BMP domains); unset keeps permissive behaviour for local emulator development | `functions/src/https.ts` | Typecheck; production env configured; same-origin flows unaffected |
| 2 | Cron endpoint returns 503 when `CRON_SECRET` is missing, compares the Bearer token in constant time and only accepts GET | `api/cron/sweep.ts` | Typecheck; secret is configured in Vercel |
| 3 | Dispatch is allowed only when the function's firebase-functions metadata contains `callableTrigger` and no `eventTrigger`; the deny-list remains as defence in depth | `api/callables.ts` | Typecheck; production callable round-trip verified earlier |
| 4 | Content-signature validation for PDF/PNG/JPEG/WEBP/GLB before storing, and after downloading a presigned upload; stored size/type are derived from the actual bytes | `functions/src/fileSignatures.ts` (new), `documents.ts`, `inventory.ts`, `layoutParsers.ts` | New unit tests (`tests/unit/fileSignatures.test.ts`) |
| 5 | Presigned downloads reject documents whose recorded provider is not R2 | `functions/src/documents.ts` | Typecheck |
| 6 | Drawings and node names are explicitly marked untrusted in prompts; output is schema-validated, matched against supplied lists and requires human confirmation | `functions/src/layoutParsers.ts`, `threeDMapping.ts` | Prompt unit tests |
| 7 | API responses set `X-Content-Type-Options: nosniff` and `Cache-Control: no-store` | `api/_backend.ts` | Typecheck |

---

## D. Vulnerabilities Remaining

| # | Issue | Why it remains | Severity | Resolution |
|---|---|---|---|---|
| 8 | Viewer slot enumeration | Correct scoping needs `projectId`/`blockId` custom claims (or per-document rule reads that exceed Firestore query limits), a claims backfill for all users and rules-test updates | Medium | Add project/block to claims (`registerCustomer`, `updateUser`, `set-role`), backfill claims, update `parkingSlots` read rule to compare claim values, extend `tests/rules` for allowed/denied cross-project reads |
| 9 | Editor document breadth | Changing the default would break an existing operational workflow; needs a product decision | Medium | Remove `documents.download` from Editor defaults, or scope downloads to documents the Editor uploaded (requires an `uploadedBy` field) |
| 10 | `xlsx` advisories | No patched release on npm (SheetJS publishes elsewhere); replacing it touches import/export in several screens | High (advisory) | Move to the official SheetJS tarball or replace with a maintained parser; keep spreadsheet import restricted to staff until then |
| 11 | Static headers/CSP | `vercel.json` uses `routes` (cannot be combined with `headers`); changing routing risks API routing | Medium | In Vercel Project → Settings → Headers add: `Content-Security-Policy` (self + Firebase endpoints), `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `Strict-Transport-Security` |
| 12 | Account existence disclosure | Cosmetic; changing it reduces clarity for legitimate users | Low | Return a generic message and direct the user to sign in if the address belongs to them |
| 13 | `sendTestEmail` diagnostic | Was requested as a temporary tool | Low | Remove the callable + Developer settings card once SMTP is confirmed |
| 14 | Transitive advisories | Mostly build/dev chains; forcing upgrades could break the Vercel runtime | Moderate | Track upstream releases; run `npm audit` before each dependency update |

No existing security rule was weakened.

---

## E. Manual Actions Required

**Vercel**
- Confirm production variables: `ALLOWED_ORIGINS` (already set), `CRON_SECRET` (set), `FILE_STORAGE`, `FIREBASE_SERVICE_ACCOUNT`, `SMTP_*`, `GEMINI_API_KEY`, `GEMINI_MODEL`.
- Add the security headers listed in D-11 (Project → Settings → Headers).
- If preview deployments must call the API, add their origin to `ALLOWED_ORIGINS`.

**Firebase**
- Plan the claims backfill and rules change for D-8 (project/block claims).
- Optionally tighten Auth email templates and enable email verification policies.

**Cloudflare**
- Create the private R2 bucket and bucket-scoped API token when R2 is enabled; apply the CORS origins documented in `docs/R2_STORAGE.md`.

**Credentials**
- No real secret was found in tracked files. If the Firebase Admin service-account key or SMTP password was ever shared outside the trusted operator group, rotate them. Do not commit replacements.

**Dependencies**
- Decide on the `xlsx` replacement.

---

## F. Test Results

| Command | Result |
|---|---|
| `npm run typecheck` | ✅ Pass |
| `npm run build:app` | ✅ Pass |
| `npm test` | ✅ 68 passing (10 files) |
| Firestore rules tests (`vitest.rules.config.ts` against the emulator) | ✅ 22 passing |
| Full browser E2E (`npm run test:e2e`) | ✅ Passed before this pass; re-run in progress at report time |
| GLB / layout-import / Gemini live checks | ✅ Verified against the emulator and production earlier in the project |

Not tested in this pass: pen-testing of the Cloudflare R2 bucket (credentials not configured),
Vercel static-header behaviour (manual dashboard setting), and the `xlsx` advisories (documented,
not remediated).

---

## G. Residual Risk Assessment

The application's access-control core is sound, but the following risks remain, in priority
order:

1. **Parking-slot enumeration by any Viewer** (Firestore rules) – fix with project/block claims.
2. **`xlsx` advisories** – replace or isolate the parser; keep imports staff-only meanwhile.
3. **Editor access to all customer documents** – tighten the default permission.
4. **Missing CSP/anti-framing headers** – configure in Vercel.
5. **Transitive dependency advisories** – track upstream updates.

This audit does not certify the application as fully secure: live R2, static hosting headers and
the remaining dependency advisories still require the manual actions above.
