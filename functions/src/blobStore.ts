import { createHash } from 'node:crypto';
import { db, Timestamp, defaultBucket } from './firebase';

/**
 * Private file storage abstraction.
 *
 *  • `FILE_STORAGE=firebase` (default) - Firebase Storage, used locally and on
 *    Blaze projects.
 *  • `FILE_STORAGE=firestore` - stores file bytes chunked in Firestore
 *    (`fileBlobs/{id}` + `parts` subcollection). This is the free-mode backend
 *    for Firebase Spark projects where Cloud Storage is unavailable. Files are
 *    still private: `firestore.rules` denies all client access to the blobs.
 */

export type FileStorageMode = 'firebase' | 'firestore';

export function fileStorageMode(): FileStorageMode {
  return (process.env.FILE_STORAGE || 'firebase').toLowerCase() === 'firestore' ? 'firestore' : 'firebase';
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

export async function saveFile(path: string, buffer: Buffer, options: SaveFileOptions): Promise<void> {
  if (fileStorageMode() === 'firebase') {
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

export async function downloadFile(path: string): Promise<Buffer> {
  if (fileStorageMode() === 'firebase') {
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

export async function deleteFile(path: string): Promise<void> {
  if (fileStorageMode() === 'firebase') {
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
