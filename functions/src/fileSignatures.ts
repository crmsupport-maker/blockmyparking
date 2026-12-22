import { badRequest } from './errors';

/**
 * Content-based file validation. The browser-declared MIME type is never
 * trusted on its own: the first bytes of the file must match it.
 */

export type FileKind = 'pdf' | 'png' | 'jpg' | 'webp' | 'glb';

export function detectFileKind(buffer: Buffer): FileKind | null {
  if (!buffer || buffer.length < 4) return null;
  if (buffer.subarray(0, 4).toString('latin1') === '%PDF') return 'pdf';
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return 'png';
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpg';
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  if (buffer.subarray(0, 4).toString('ascii') === 'glTF') return 'glb';
  return null;
}

const MIME_KIND: Record<string, FileKind> = {
  'application/pdf': 'pdf',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'model/gltf-binary': 'glb',
};

/** Throws a badRequest when the content does not match the declared MIME type. */
export function assertFileSignature(buffer: Buffer, mimeType: string, label = 'file'): FileKind {
  const expected = MIME_KIND[mimeType];
  if (!expected) throw badRequest(`That ${label} type is not supported.`);
  const actual = detectFileKind(buffer);
  if (actual !== expected) {
    throw badRequest(`The ${label} content does not match its declared type. Choose a valid ${mimeType} file.`);
  }
  return actual;
}
