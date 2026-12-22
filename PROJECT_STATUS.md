# BMP Project Status

_Last updated: 22 December 2026 · Branch `main`._

## Overall

BMP is a working residential parking platform with a server-authoritative backend, deployed on
Vercel with Firebase Auth + Firestore. The core resident, admin and developer workflows are
implemented and tested. Remaining work is mainly operational configuration, scale hardening and
advanced 3D/CAD capabilities. See `FEATURES.md` for the full catalogue and
`docs/SECURITY_AUDIT_REPORT.md` for security detail.

## Completed

- Four-role RBAC with dynamic Permission Management Centre, per-user overrides and presets.
- Resident portal: registration, invitation activation, live parking board, holds, requests,
  tracking, documents, notifications, profile and communication email.
- Admin console: booking approval/rejection/reassignment/revocation, inventory (CRUD, import,
  export, overrides, layout reference), projects/blocks/basements, unit configuration and
  automatic parking generation, customers, invitations, team, reports, messages, audit logs,
  settings and BHK eligibility.
- Developer console: user/role management, permission centre, full settings, audit logs and
  system health.
- PDF allotment letters with Ratna Corp. branding and staff attribution.
- Branded SMTP email pipeline with durable retry-safe delivery.
- 3D GLB viewer/mapping with Gemini assistance; universal layout importer with AI recognition.
- Vercel free-mode backend (callable dispatcher + cron) and Firebase Functions backend.
- Firestore/Storage rules, indexes, emulator seed, 69 unit tests, 22 rules tests, Playwright E2E.
- CI workflow, environment validation and the documentation set.

## Partially implemented

| Area | Missing piece |
| --- | --- |
| Cloudflare R2 | Code complete; bucket, token and Vercel env not configured. Production uses Firestore storage. |
| Universal layout importer | DWG/FBX/IFC/TIFF need conversion; synchronous processing; no drag-handle editing or global rotate/scale. |
| 3D model tools | GLB only, 3 MB cap, no `.gltf` sidecars; anchors are points, not editable meshes. |
| Static security headers | CSP verified locally; must be applied in Vercel Project Settings. |
| Email verification | Verification emails exist; registration does not require a verified email. |
| Gemini recognition | Verified on a real B-1/B-2 PDF; scanned/low-quality drawings not exhaustively tested. |

## Pending / planned

- Deploy the Phase-2 rules after running the claims backfill.
- Async job queue for large drawing imports; drag-handle 3D editing; ramp geometry.
- Multiple bays per booking request.
- MFA/SSO, push/SMS notifications, native mobile apps, payments/EV charging/visitor flows.
- Pagination and code splitting for large datasets.
- R2 activation and live connectivity test.

## Known bugs

No confirmed open functional bug at this time. Limitations are tracked above and in
`FEATURES.md`; report new bugs with reproduction steps.

## Security issues

Open (see the audit report for severity and exact remediation):

1. Static CSP/security headers not yet applied in Vercel.
2. Dev/build-tooling dependency advisories (`tar`, `@fastify/busboy`, `undici`).
3. `uuid@9` moderate advisory via `firebase-admin` (blocked by the Vercel ESM/CJS constraint).
5. Preview deployments are not in `ALLOWED_ORIGINS` unless added.

Fixed: viewer project/block scoping (code + rules + tests), Editor document downloads,
`xlsx` removal, callable dispatch allow-list, cron authentication, CORS allow-list, upload
signature validation, presigned provider checks, prompt-injection guards, API response headers.

## Technical debt

- Large components/modules (`booking.ts` ~1,650 lines, `CustomersCrm.tsx`, `LandingPage.tsx`,
  `InventoryManager.tsx`) could be split.
- No route-level code splitting (single production bundle) or Firestore pagination for large
  collections.
- The permission registry is mirrored between frontend and backend (guarded by a unit test).
- Duplicated server helpers between Firebase mode and the Vercel dispatcher (thin adapters).
- Synchronous AI/layout processing inside serverless requests.
- No structured log/metrics pipeline beyond the System Health dashboard and Cloud logs.

## Failed or skipped tests

- No failing test in the latest runs.
- E2E requires local emulators, a seeded database, Vite and Chrome; it is not part of CI (documented
  as local-only) and was last run successfully end-to-end.
- Rules tests require Java; they are wired into CI with Temurin 21.
- Live R2 tests are skipped until credentials exist.

## External configuration pending

- **Firebase:** Blaze (for Functions/Storage), or use the Vercel backend; Auth email templates.
- **Vercel:** apply security headers; confirm `ALLOWED_ORIGINS`, `CRON_SECRET`, SMTP, Gemini, R2.
- **Firestore backups:** PITR is DISABLED, no backup schedules exist, delete protection is DISABLED and version retention is 1 hour (verified 22 Dec 2026). Enable PITR + a daily backup schedule + delete protection and test a restore.
- **Cloudflare:** R2 bucket + API token (+ CORS) if R2 is enabled.
- **Backups:** Firestore exports/PITR, file mirroring, Auth export (`docs/BACKUP_RECOVERY.md`).
- **SMTP:** provider credentials and verified sender domain.
- **Gemini:** `GEMINI_API_KEY` (already configured) and `GEMINI_MODEL`.

## Recommended next tasks
1. Apply security headers in Vercel and verify the production CSP.
2. Run the claims backfill, deploy the scoped rules, then remove the old permissive rule.
3. Configure Firestore backups + PITR + delete protection and test a restore.
4. Activate R2 and run `npm run r2:check`.
5. Replace the remaining dev-tool dependency risks when upstream patches land.
6. Add route-level code splitting and Firestore pagination.
7. Add hostile-file test fixtures for the importer (malformed DXF/GLTF/PDF).
8. Split the largest backend/frontend modules.
9. Build the async layout-processing queue.
10. Add multi-residency support (one account per flat today).
