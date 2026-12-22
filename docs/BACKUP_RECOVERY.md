# Backup & Disaster Recovery

BMP's critical assets are **Firestore business records**, **private files** (allotment letters,
customer documents, layout/3D references) and **Firebase Auth accounts**. Losing any of them
breaks allotment history or resident access.

No backup settings are changed automatically by the application or this document. Everything
marked *(manual)* must be configured by the project owner in Firebase/Cloudflare.

---

## 1. Assets and where they live

| Asset | Location | Contains |
| --- | --- | --- |
| Business data | Firestore (default DB) | users, projects, blocks, basements, slots, bookings, allocations, documents metadata, notifications, audit logs, settings, invitations, imports |
| Private files | Firebase Storage, Firestore `fileBlobs`, or Cloudflare R2 (`FILE_STORAGE`) | PDFs, KYC documents, layout images, 3D models |
| Accounts | Firebase Authentication | email/password users, custom claims |
| Backend config | Vercel env, Google/Cloudflare consoles | service account, SMTP, Gemini, R2, CRON_SECRET |
| Code | GitHub `crmsupport-maker/blockmyparking` | application + docs |

---

## 2. Targets

| Metric | Target | Depends on |
| --- | --- | --- |
| **RPO** (max data loss) | 24 hours with daily exports; 5–10 minutes with Firestore PITR enabled | Backup/PITR configuration |
| **RTO** (time to restore) | 4–8 hours | Export size, operator availability, verification |

These are targets, not guarantees. They are only met once the manual backups below exist.

---

## 3. Backup plan

### Firestore *(manual)*
Choose one or both:

1. **Managed backups** – Firebase Console → Firestore → Backups (requires Blaze). Daily backups
   with a retention of 14 days are a reasonable minimum.
2. **Scheduled exports to a private Cloud Storage bucket** –
   ```bash
   gcloud firestore export gs://<private-backup-bucket>/firestore/$(date +%Y%m%d-%H%M) \
     --project blockmyparking-3b98a --database="(default)"
   ```
   Run it from a scheduled job (Cloud Scheduler / GitHub Actions with a service account) and add
   a lifecycle rule: keep daily exports 14 days, weekly 8 weeks, monthly 12 months.
3. **Point-in-time recovery (PITR)** – Firestore → Settings → Point-in-time recovery (7 days).
   This gives the smallest RPO but is not a substitute for exports.

### Files *(manual)*
- **Firebase Storage:** enable bucket versioning/retention if available and copy the bucket weekly:
  `gsutil -m rsync -r gs://<bucket> gs://<backup-bucket>/storage/`.
- **Firestore `fileBlobs`:** covered by the Firestore export above.
- **Cloudflare R2:** keep a second private bucket in another location and copy with
  `rclone sync r2:bmp-documents r2:bmp-documents-backup`, or enable object versioning +
  lifecycle rules. Never make the backup bucket public.

### Firebase Auth *(manual)*
```bash
firebase auth:export auth-backup.json --project blockmyparking-3b98a
```
Move the file (contains hashed passwords) to a private encrypted bucket. Do this monthly and
before major role migrations.

### Configuration
Keep an encrypted password-manager entry for Vercel env vars and the service-account key. The
repository already documents every variable name (`docs/ENVIRONMENT_VARIABLES.md`).

> Never commit backups, exports or service-account keys to Git.

---

## 4. Restore procedures

### 4.1 Firestore
Do **not** import directly over production without approval.

1. Create/choose a scratch Firebase project or a named database.
2. Import there first:
   ```bash
   gcloud firestore import gs://<backup-bucket>/firestore/<export-folder> \
     --project <scratch-project> --database="(default)"
   ```
3. Verify counts and spot-check records (see §5).
4. If production must be restored, schedule a maintenance window, take a fresh export of the
   current state first, then import into production. Prefer restoring only affected collections
   with the Firebase CLI / Admin SDK if the incident is scoped.
5. Re-run `npm run backfill-claims` so Auth claims match restored profiles.

### 4.2 Files
- Firebase Storage: `gsutil -m rsync -r gs://<backup-bucket>/storage/ gs://<bucket>`.
- Firestore blobs: restored with the Firestore import.
- R2: `rclone sync r2:bmp-documents-backup r2:bmp-documents`.
- File metadata (`documents.storagePath`, `basements.layoutReference.path`, `threeDModel.path`)
  must match the restored objects. Do not rename objects during a restore.

### 4.3 Auth accounts
```bash
firebase auth:import auth-backup.json --project blockmyparking-3b98a --hash-algo=...
```
The import needs the hash parameters from the export/Google console. Restore accounts before
running `backfill-claims`, then ask users to sign in again (refresh tokens are invalidated).

### 4.4 Application
Redeploy the known-good git commit with Vercel, and restore environment variables from the
password manager.

---

## 5. Verification checklist after a restore

- [ ] Counts match the backup (users, projects, blocks, basements, slots, bookings, documents).
- [ ] A sample booking has its slot, allocation and letter document linked consistently.
- [ ] A resident can sign in, see only their own data and download their allotment letter.
- [ ] An Admin can open the booking queue and the inventory.
- [ ] A Developer can run **System health** and sees expected counts.
- [ ] A file download works for each storage provider still referenced (check
      `storageProvider` values).
- [ ] No new emails were sent during verification (use a test account or pause SMTP).

---

## 6. Local development

Local data is disposable: `npm run seed` wipes and recreates the emulator world. Use
`firebase emulators:start --import ./emulator-data --export-on-exit` if you need to keep local
state between runs. Never point local scripts at production.

---

## 7. Disaster scenarios

| Scenario | Response |
| --- | --- |
| Accidental document/collection deletion | Stop writes, take a fresh export, restore to a scratch project, copy the affected docs back with the Admin SDK. |
| Bad rules/deploy | Redeploy the previous rules version (Firebase console keeps history) or the previous git commit. |
| Compromised service account | Revoke the key in Google Cloud IAM, rotate Vercel env, audit `auditLogs`, then restore anything altered from the last clean export. |
| Lost Vercel project | Recreate from GitHub + password-manager env values. The Firebase backend is independent. |
| R2 bucket loss | Restore from the mirrored bucket; documents metadata remains in Firestore. |

---

## 8. Manual configuration still required

- Firestore managed backups / export schedule / PITR.
- A private backup bucket with lifecycle retention.
- R2 mirror bucket or versioning.
- Auth export schedule and secure storage.
- An owner who periodically **tests a restore** (an untested backup is not a backup).

---

## 9. Application-level snapshot (no billing required)

Firestore PITR and scheduled backups require a billing account. Until Blaze is enabled,
use the application-level snapshot scripts instead:

```bash
# Export every collection (and subcollection) to a folder OUTSIDE the repo
node scripts/export-data.mjs --emulators --out %TEMP%\bmp-snapshot       # local
node scripts/export-data.mjs --service-account <key.json> --out <dir>    # remote (read-only)

# Verify a restore into a SCRATCH project first (dry run by default)
node scripts/restore-data.mjs --input <dir> --project <scratch-id> --service-account <key.json>
node scripts/restore-data.mjs --input <dir> --project <scratch-id> --service-account <key.json> --apply
```

The restore script refuses the production project. A snapshot is a JSON copy of documents
(including Timestamps and stored file bytes), **not** an atomic Firestore backup: indexes,
rules, Auth users and Storage objects outside Firestore are not included.

**RPO/RTO without billing:** RPO = time since the last manual snapshot (unbounded if none);
RTO = several hours, depending on the snapshot size and the scratch project verification.
With PITR + daily backups enabled: RPO 5-10 minutes / 24 hours, RTO 4-8 hours.
