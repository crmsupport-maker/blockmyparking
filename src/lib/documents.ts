import { api } from './api';
import { downloadBase64 } from './utils';

/** Fetches a private document through the authorised callable and saves it locally. */
export async function downloadDocumentFile(documentId: string): Promise<void> {
  const file = await api.getDocumentDownload({ documentId });
  downloadBase64(file.base64, file.fileName, file.mimeType);
}
