import { HttpsError } from 'firebase-functions/v2/https';

export const badRequest = (message: string, details?: unknown) =>
  new HttpsError('invalid-argument', message, details);
export const unauthenticated = (message = 'Please sign in to continue.') =>
  new HttpsError('unauthenticated', message);
export const permissionDenied = (message = 'You do not have permission to perform this action.') =>
  new HttpsError('permission-denied', message);
export const notFound = (message = 'The requested record was not found.') =>
  new HttpsError('not-found', message);
export const alreadyExists = (message: string) => new HttpsError('already-exists', message);
export const failedPrecondition = (message: string) =>
  new HttpsError('failed-precondition', message);
export const resourceExhausted = (message: string) =>
  new HttpsError('resource-exhausted', message);
export const unavailable = (message: string, details?: unknown) =>
  new HttpsError('unavailable', message, details);
export const aborted = (message: string, details?: unknown) =>
  new HttpsError('aborted', message, details);
export const internalError = (message = 'Something went wrong. Please try again.') =>
  new HttpsError('internal', message);

/**
 * Converts any thrown error into an HttpsError suitable for a callable.
 * Unknown errors are logged server-side and returned as a generic internal
 * error so implementation details never leak to clients.
 */
export function normalizeError(error: unknown): HttpsError {
  if (error instanceof HttpsError) return error;
  const message = error instanceof Error ? error.message : String(error);
  // Firestore transaction contention → ask client to retry.
  if (/ABORTED|contention/i.test(message)) {
    return aborted('The slot was being updated by someone else. Please try again.');
  }
  console.error('[bmp] unhandled function error:', error);
  return internalError();
}
