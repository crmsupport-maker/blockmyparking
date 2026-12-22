import { HttpsError, onCall, type CallableRequest, type CallableOptions } from 'firebase-functions/v2/https';
import { REGION } from './config';
import { normalizeError } from './errors';

/**
 * Browser origins allowed to call the API. Configured with ALLOWED_ORIGINS
 * (comma separated) so production is not open to every website. When unset
 * (local development), firebase-functions keeps its permissive default.
 */
export function allowedOrigins(): string[] {
  return (process.env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

/**
 * Wraps a callable so every thrown error is normalised to an HttpsError and
 * the region is always applied consistently.
 */
export function defineCallable<Req = unknown, Res = unknown>(
  options: CallableOptions & { region?: string },
  handler: (request: CallableRequest<Req>) => Promise<Res>,
) {
  const origins = allowedOrigins();
  return onCall(
    { region: REGION, ...options, ...(origins.length > 0 ? { cors: origins } : {}) },
    async (request) => {
      try {
        return await handler(request);
      } catch (error) {
        throw error instanceof HttpsError ? error : normalizeError(error);
      }
    },
  );
}
