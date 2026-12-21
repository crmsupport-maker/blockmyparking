import { createHash } from 'node:crypto';
import { db, Timestamp, defaultBucket } from './firebase';
import {
  r2DeleteObject,
  r2GetObject,
  r2HeadObject,
  r2PresignDownload,
  r2PresignUpload,
  r2PutObject,
} from './r2Storage';

/**
 * Private file storage abstraction.
 *
 *  • `FILE_STORAGE=firebase` (default) - Firebase Storage, used locally and on
 *    Blaze projects.
 *  • `FILE_STORAGE=firestore` - stores file bytes chunked in Firestore
 *    (`fileBlobs/{id}` + `parts` subcollection). This is the free-mode backend
 *    for Firebase Spark projects where Cloud Storage is unavailable. Files are
 *    still private: `firestore.rules` denies all client access to the blobs.
 *  • `FILE_STORAGE=r2` - Cloudflare R2 through the S3-compatible API. Objects
 *    are private; downloads are mediated by authorized callables (optionally
 *    via short-lived presigned URLs).
 *
 * Nothing in this module trusts a client-provided path: callers derive keys
 * from server-side records, and R2 keys are validated before use.
 */

export type FileStorageMode = 'firebase' | 'firestore' | 'r2';

export type StorageProvider = 'firebase-storage' | 'firestore' | 'cloudflare-r2';

export function fileStorageMode(): FileStorageMode {
  const mode = (process.env.FILE_STORAGE || 'firebase').toLowerCase();
  if (mode === 'firestore') return 'firestore';
  if (mode === 'r2') return 'r2';
  return 'firebase';
}

export function storageProviderForMode(mode: FileStorageMode = fileStorageMode()): StorageProvider {
  if (mode === 'r2') return 'cloudflare-r2';
  if (mode === 'firestore') return 'firestore';
  return 'firebase-storage';
}

/** Maps a stored metadata provider back to a storage backend (for transitions). */
export function fileStorageModeFromProvider(provider?: string | null): FileStorageMode | null {
  if (provider === 'cloudflare-r2') return 'r2';
  if (provider === 'firestore') return 'firestore';
  if (provider === 'firebase-storage') return 'firebase';
  return null;
}

function resolveMode(provider?: string | null): FileStorageMode {
  return (provider ? fileStorageModeFromProvider(provider) : null) ?? fileStorageMode();
}

/** Raw bytes per chunk. Base64 grows by 4/3, keeping each part well under 1 MiB. */
const CHUNK_BYTES = 480 * 1024;

function blobId(path: string): string {
  return createHash('sha256').update(path).digest('hex').slice(0, 40);
}

export interface SaveFileOptions {
  contentType: string;
  metadata?: Record<string, string>;
}

export interface StoredFileMetadata {
  path: string;
  contentType: string;
  size: number;
  updatedAt: Date | null;
  metadata: Record<string, string>;
}

export async function saveFile(path: string, buffer: Buffer, options: SaveFileOptions): Promise<void> {
  const mode = fileStorageMode();
  if (mode === 'r2') {
    await r2PutObject(path, buffer, options);
    return;
  }
  if (mode === 'firebase') {
    await defaultBucket()
      .file(path)
      .save(buffer, {
        contentType: options.contentType,
        resumable: false,
        metadata: { contentType: options.contentType, metadata: options.metadata ?? {} },
      });
    return;
  }

  const id = blobId(path);
  const ref = db.collection('fileBlobs').doc(id);
  const chunks = Math.max(1, Math.ceil(buffer.length / CHUNK_BYTES));
  if (chunks > 400) throw new Error('File is too large for free-mode storage (max ~190 MB).');

  const batch = db.batch();
  const existing = await ref.collection('parts').listDocuments();
  for (const part of existing) batch.delete(part);
  batch.set(ref, {
    id,
    path,
    contentType: options.contentType,
    metadata: options.metadata ?? {},
    size: buffer.length,
    chunks,
    updatedAt: Timestamp.now(),
  });
  for (let index = 0; index < chunks; index += 1) {
    const slice = buffer.subarray(index * CHUNK_BYTES, (index + 1) * CHUNK_BYTES);
    batch.set(ref.collection('parts').doc(String(index).padStart(4, '0')), {
      index,
      data: slice.toString('base64'),
    });
  }
  await batch.commit();
}

export async function downloadFile(path: string, provider?: string | null): Promise<Buffer> {
  const mode = resolveMode(provider);
  if (mode === 'r2') return r2GetObject(path);
  if (mode === 'firebase') {
    const [buffer] = await defaultBucket().file(path).download();
    return buffer;
  }
  const ref = db.collection('fileBlobs').doc(blobId(path));
  const meta = await ref.get();
  if (!meta.exists) throw new Error(`File not found: ${path}`);
  const parts = await ref.collection('parts').orderBy('index').get();
  if (parts.empty) throw new Error(`File has no content: ${path}`);
  return Buffer.concat(parts.docs.map((doc) => Buffer.from(String(doc.data().data ?? ''), 'base64')));
}

export async function deleteFile(path: string, provider?: string | null): Promise<void> {
  const mode = resolveMode(provider);
  if (mode === 'r2') {
    await r2DeleteObject(path);
    return;
  }
  if (mode === 'firebase') {
    await defaultBucket().file(path).delete({ ignoreNotFound: true });
    return;
  }
  const ref = db.collection('fileBlobs').doc(blobId(path));
  const parts = await ref.collection('parts').listDocuments();
  const batch = db.batch();
  for (const part of parts) batch.delete(part);
  batch.delete(ref);
  await batch.commit();
}

export async function fileExists(path: string, provider?: string | null): Promise<boolean> {
  const mode = resolveMode(provider);
  if (mode === 'r2') return (await r2HeadObject(path)) !== null;
  if (mode === 'firebase') {
    const [exists] = await defaultBucket().file(path).exists();
    return exists;
  }
  return (await db.collection('fileBlobs').doc(blobId(path)).get()).exists;
}

export async function fileMetadata(path: string, provider?: string | null): Promise<StoredFileMetadata | null> {
  const mode = resolveMode(provider);
  if (mode === 'r2') {
    const head = await r2HeadObject(path);
    if (!head) return null;
    return {
      path,
      contentType: head.contentType,
      size: head.contentLength,
      updatedAt: head.lastModified,
      metadata: head.metadata,
    };
  }
  if (mode === 'firebase') {
    const file = defaultBucket().file(path);
    const [exists] = await file.exists();
    if (!exists) return null;
    const [meta] = await file.getMetadata();
    return {
      path,
      contentType: String(meta.contentType ?? 'application/octet-stream'),
      size: Number(meta.size ?? 0),
      updatedAt: meta.updated ? new Date(String(meta.updated)) : null,
      metadata: (meta.metadata as Record<string, string> | undefined) ?? {},
    };
  }
  const meta = await db.collection('fileBlobs').doc(blobId(path)).get();
  if (!meta.exists) return null;
  const data = meta.data() ?? {};
  return {
    path,
    contentType: String(data.contentType ?? 'application/octet-stream'),
    size: Number(data.size ?? 0),
    updatedAt: data.updatedAt?.toDate?.() ?? null,
    metadata: (data.metadata as Record<string, string> | undefined) ?? {},
  };
}

/** Short-lived direct upload URL (R2 only). */
export async function presignUpload(path: string, contentType: string, expiresInSeconds = 600): Promise<string> {
  if (fileStorageMode() !== 'r2') throw new Error('Direct uploads are only available with Cloudflare R2 storage.');
  return r2PresignUpload(path, contentType, expiresInSeconds);
}

/** Short-lived direct download URL (R2 only). */
export async function presignDownload(path: string, expiresInSeconds = 300): Promise<string> {
  if (fileStorageMode() !== 'r2') throw new Error('Signed downloads are only available with Cloudflare R2 storage.');
  return r2PresignDownload(path, expiresInSeconds);
}
