# Cloudflare R2 Storage

Cloudflare R2 is an optional object-storage backend for BMP's private files (allotment letters,
customer documents, basement layout images). It plugs into the existing `blobStore` abstraction,
so every current workflow keeps the same authorization and metadata model.

---

## 1. Architecture

```text
Browser (React)
  │  authorized callable request (Firebase ID token)
  ▼
Vercel serverless dispatcher  /api/callables
  │  existing BMP callables (documents, inventory, catalog)
  ▼
functions/src/blobStore.ts
  ├─ FILE_STORAGE=firebase   → Firebase Storage (Blaze)
  ├─ FILE_STORAGE=firestore  → private Firestore blobs (Spark free mode)
  └─ FILE_STORAGE=r2         → Cloudflare R2 (S3-compatible)
                                 │
                                 ▼
                         functions/src/r2Storage.ts
                         @aws-sdk/client-s3 + presigner
```

- The frontend never talks to R2 directly for private files except through a short-lived
  presigned URL issued by an authorized backend callable.
- R2 credentials are read from the server environment only.
- Firestore keeps the metadata (`documents/*`, `basements.layoutReference`) with a
  `storageProvider` field so files can still be read after switching backends.

### Why server-mediated uploads stay the default

Every existing BMP upload is already validated and authorized inside a callable (base64 or
layout image). Wrapping R2 behind that same boundary means no security regression and every
workflow (KYC, allotment letters, layout references) gains R2 support automatically. For large
files, presigned direct uploads are also implemented:

- `createCustomerDocumentUpload` → validates staff permission, file type/size, customer
  existence, generates the object key and returns a 10-minute presigned PUT URL.
- the browser PUTs the file to R2.
- `finalizeCustomerDocumentUpload` → verifies the object exists, reads its **real** size and
  content type from R2 (never the client), rejects duplicates, allocates the document reference
  and writes the Firestore record + notification + audit log.
- `getDocumentDownloadUrl` → same ownership checks as `getDocumentDownload`, then a 5-minute
  presigned GET URL (R2 only).

A frontend helper exists at `src/lib/r2Upload.ts` (`uploadCustomerDocumentDirect`).

---

## 2. Environment variables

Server-side only (never `VITE_*`):

```dotenv
FILE_STORAGE=r2
R2_ACCOUNT_ID=...
R2_ACCESS_KEY_ID=...
R2_SECRET_ACCESS_KEY=...
R2_BUCKET_NAME=bmp-documents
# R2_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com
# R2_PUBLIC_BASE_URL=https://cdn.example.com   # public assets only
```

`R2_ENDPOINT` defaults to `https://<R2_ACCOUNT_ID>.r2.cloudflarestorage.com`.

---

## 3. Cloudflare setup (you do this in the dashboard)

1. **Account ID** — Cloudflare Dashboard → Account Home → copy **Account ID**.
2. **Bucket** — R2 Object Storage → **Create bucket** → e.g. `bmp-documents` (keep it private;
   do not enable public access for documents).
3. **API token** — R2 Object Storage → **Manage R2 API Tokens** → **Create API token**:
   - Permissions: **Object Read & Write** (minimum for upload/download/delete).
   - Scope: the single BMP bucket.
   - Copy the **Access Key ID**, **Secret Access Key** and endpoint (shown once for the secret).
4. **Endpoint** — `https://<ACCOUNT_ID>.r2.cloudflarestorage.com` (or the value shown on the
   token page).
5. **CORS** (needed only for direct browser uploads/downloads; server-mediated flows do not use
   browser CORS):

```json
[
  {
    "AllowedOrigins": [
      "https://blockmyparking.vercel.app",
      "http://127.0.0.1:5173",
      "http://localhost:5173"
    ],
    "AllowedMethods": ["GET", "PUT", "HEAD"],
    "AllowedHeaders": ["Content-Type", "content-type"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3600
  }
]
```

CORS is not access control. Private objects remain private; access is enforced by the callable
authorization that signs the URL.

6. Optional: add an R2 lifecycle rule to delete incomplete multipart uploads / abandoned
   presigned uploads after a few days (prevents orphaned objects).

---

## 4. Vercel configuration

Vercel → Project → Settings → Environment Variables (Production and Preview):

```bash
vercel env add FILE_STORAGE production            # r2
vercel env add R2_ACCOUNT_ID production
vercel env add R2_ACCESS_KEY_ID production
vercel env add R2_SECRET_ACCESS_KEY production --type secret
vercel env add R2_BUCKET_NAME production
vercel env add R2_ENDPOINT production             # optional
vercel --prod --yes
```

Local development: put the same names in `functions/.env.local` (git-ignored). If R2 is not
configured locally, keep `FILE_STORAGE=firestore` or `firebase` and the emulator keeps working.

---

## 5. Security model

- Credentials live only in the server environment / Vercel Secrets; errors list missing variable
  **names**, never values.
- Object keys are generated server-side (`buildR2ObjectKey`, or the existing
  `customerDocuments/<uid>/<docId>-<name>` convention), validated against path traversal and
  control characters.
- Every upload/download/delete first passes the existing callable permission checks
  (`documents.upload`, `documents.download`, `parking_layouts.*`, ownership for Viewers).
- Private documents never get public URLs. `R2_PUBLIC_BASE_URL` is only for public assets.
- Presigned URLs are short-lived (PUT 10 min, GET 5 min).
- The finalize step trusts only R2 `HeadObject` metadata for size and MIME type.
- File operations are recorded in `auditLogs`.

---

## 6. Metadata in Firestore

`documents/{id}` (existing collection) now records:

```ts
{
  storagePath: "customerDocuments/<uid>/<docId>-kyc.pdf",
  storageProvider: "cloudflare-r2",   // firebase-storage | firestore | cloudflare-r2
  uploadStatus: "completed",          // pending | completed | failed (direct uploads)
  mimeType, size, fileName, userId, docRef, ...
}
```

`basements/{id}.layoutReference` stores the same `storageProvider` field. No new collection was
introduced for metadata.

---

## 7. Existing files and migration

Switching `FILE_STORAGE` does **not** delete or move anything. Downloads are routed by each
record's `storageProvider`, so old files stay accessible while new files go to R2.

- Records written before `storageProvider` existed fall back to the current `FILE_STORAGE`.
  Before switching to R2, either keep the old backend configured until those files are migrated,
  or backfill the field (for example with an admin script that checks where each object exists).
- Proposed migration (not automatic): copy objects from Firebase Storage/Firestore to R2 with
  `r2PutObject`, verify checksums, update `storagePath` + `storageProvider`, and only then delete
  the old object after your approval.
- No production data is moved or deleted by this integration.

---

## 8. Tests

`tests/unit/r2Storage.test.ts` covers configuration validation (no secret leakage), endpoint
resolution, key safety, unique key generation, offline presigned URL creation and public-URL
guards. Live connectivity tests require real credentials and are run separately
(`R2_ACCOUNT_ID=... node scripts/r2-check.mjs` style) once the bucket is configured.

---

## 9. Current status

| Item | Status |
| --- | --- |
| R2 service (upload/download/delete/head/presign) | Implemented |
| `blobStore` R2 backend + provider-aware reads | Implemented |
| Presigned customer-document upload/finalize callables | Implemented |
| Presigned document download callable | Implemented |
| Firestore metadata `storageProvider` | Implemented |
| Unit tests | 7 passing |
| Cloudflare bucket / API token | **Pending your dashboard setup** |
| Vercel R2 environment variables | **Pending credentials** |
| Live R2 connectivity test | **Pending credentials** |
