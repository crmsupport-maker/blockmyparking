import { HttpsError, onCall, type CallableRequest, type CallableOptions } from 'firebase-functions/v2/https';
import { REGION } from './config';
import { normalizeError } from './errors';

/**
 * Wraps a callable so every thrown error is normalised to an HttpsError and
 * the region is always applied consistently.
 */
export function defineCallable<Req = unknown, Res = unknown>(
  options: CallableOptions & { region?: string },
  handler: (request: CallableRequest<Req>) => Promise<Res>,
) {
  return onCall({ region: REGION, ...options }, async (request) => {
    try {
      return await handler(request);
    } catch (error) {
      throw error instanceof HttpsError ? error : normalizeError(error);
    }
  });
}
