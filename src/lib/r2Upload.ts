import { api } from '@/lib/api';

/**
 * Direct browser-to-R2 upload using short-lived presigned URLs.
 *
 * Only usable when the backend storage mode is Cloudflare R2; the backend
 * authorises the staff member, validates the file and chooses the object key
 * before the browser uploads anything. After the PUT succeeds the backend
 * verifies the object's real metadata before recording it in Firestore.
 *
 * The existing document upload callable remains the default path and works
 * with every storage backend; this helper is for large files when R2 direct
 * uploads are enabled.
 */
export async function uploadCustomerDocumentDirect(params: {
  userId: string;
  label: string;
  file: File;
  onProgress?: (percent: number) => void;
}): Promise<{ documentId: string; docRef: string; message: string }> {
  const { userId, label, file } = params;
  const init = await api.createCustomerDocumentUpload({
    userId,
    label,
    fileName: file.name,
    contentType: file.type,
    size: file.size,
  });

  const response = await fetch(init.uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': file.type },
    body: file,
  });
  if (!response.ok) {
    throw new Error(`The file could not be uploaded to storage (HTTP ${response.status}). Please try again.`);
  }
  params.onProgress?.(100);

  return api.finalizeCustomerDocumentUpload({
    userId,
    objectKey: init.objectKey,
    label,
    fileName: file.name,
  });
}
