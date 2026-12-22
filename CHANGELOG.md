# Changelog

Chronological record of significant changes. Entries are grouped by development phase; commit
hashes refer to `main`.

## Unreleased — Enterprise readiness pass
- Developer **System health** dashboard (`/developer/health`) backed by a Developer-only
  `getSystemHealth` callable: environment configuration (backend, region, storage, SMTP, Gemini,
  R2), data volumes, email queue/failures, failed layout imports and last maintenance sweep.
- GitHub Actions **CI** (typecheck, unit tests, production build, critical-only dependency audit,
  Firestore rules tests with Java).
- **Environment validation** script (`npm run check:env`) that prints variable names/status only.
- Documentation set completed: `API_DOCUMENTATION.md`, `DATABASE_SCHEMA.md`,
  `BACKUP_RECOVERY.md`, `CHANGELOG.md`, `PROJECT_STATUS.md`.
- Production readiness gate: removed the temporary `sendTestEmail` diagnostic; verified CSP on
  Admin and Developer pages; added the claims migration checklist; recorded Firestore backup/PITR
  status (disabled) and R2 status (not configured).

## Security remediation phase 2 (`a6c08c5`)
- Viewer parking reads scoped to the resident's project/block via trusted custom claims,
  Firestore rules, token refresh and a safe claim-backfill migration script.
- Editors can only download documents they uploaded (byte downloads and signed URLs);
  Admins/Developers keep full access.
- Removed the vulnerable `xlsx` dependency in favour of maintained browser spreadsheet
  libraries; CSV parsing implemented locally.
- CSP and browser security headers defined and verified locally (applied via Vercel settings).
- `@vercel/node` upgraded and scoped overrides for `undici@5` / `path-to-regexp@6`; remaining
  advisories documented.

## Security audit phase 1 (`6cd05b1`)
- Callable dispatch restricted by firebase-functions endpoint metadata.
- Cron endpoint fails closed without `CRON_SECRET`, constant-time comparison, GET only.
- `ALLOWED_ORIGINS` CORS allow-list.
- Content-signature validation for uploaded PDF/PNG/JPEG/WEBP/GLB files.
- Presigned downloads require the recorded R2 storage provider.
- Prompt-injection guards for Gemini; API responses set `nosniff`/`no-store`.
- Full audit report and dependency review.

## Documentation (`84affa4`)
- `FEATURES.md`: complete feature catalogue with per-feature status.

## Universal layout importer (`1c19149`)
- Modular parsers for DXF, SVG, OBJ, STL, GLTF, GLB; Gemini multimodal recognition for
  PDF/images; conversion guidance for DWG/FBX/IFC/TIFF.
- Editable 3D reconstruction, bay mapping to inventory and publishing with audit logs.

## 3D/AI parking tools (`1e92eb5`, `3438173`, `f49f918`)
- GLB model upload/viewer, manual bay anchoring and Gemini-assisted matching with per-row review.
- `GEMINI_MODEL` is required from the environment.

## Allotment letter staff attribution (`1cc7f40`)
- The letter shows “Allotted by” with the staff full name and allocation date; request details
  label the approver.

## Approval/rejection email automation (`7383b0e`)
- Branded decision emails with plain-text fallbacks, transactional delivery claims, retry/backoff
  and failure recording.

## Landing page
- `14a2653` cinematic 3D scroll landing with Ratna Corp. header branding.
- `c0d7ef4` resident-focused landing and temporary SMTP test email.
- `1e7a0ad` Ratna Corp. rebrand for the internal platform.

## Residential units & automatic parking generation (`a988e06`)
- Per-block unit mix, basement capacity, preview/distribution, transactional generation with
  duplicate prevention and unit-number assignment.

## Cloudflare R2 storage backend (`7019706`)
- R2 service with presigned URLs, `blobStore` R2 mode, provider-aware reads, metadata provider
  fields, docs and tests.

## Free-mode backend (`de00a3d`, `e2f666c`)
- Vercel serverless callable dispatcher, cron maintenance endpoint, Firestore file storage and
  inline email draining; deployment config moved to environment variables.

## Branding & platform (`f49a601`, `72166cb`, `4f60b68`, `f49a601`)
- Ratna Corp. visual identity, dynamic Permission Management Centre,
  BHK eligibility, customer invitations, SMTP mail service, seeded Developer account, social
  links, hidden role labels.

## Initial platform (`ad36744`)
- Full-stack BMP: React 19 + Vite 8 frontend, Firebase Auth/Firestore/Storage/Functions v2,
  four-role RBAC, live parking board, transactional holds, booking review/approval, PDF
  allotment letters, inventory import/export, CRM, reports, audit logs, rules, indexes,
  emulator seed, unit/rules/E2E tests and documentation.
