import { cert, getApps, initializeApp } from 'firebase-admin/app';

/**
 * Shared bootstrap for the Vercel-hosted BMP backend.
 *
 * Firebase Auth + Firestore remain on the free Spark plan; the trusted
 * callables run as Vercel serverless functions with the Admin SDK. The
 * service-account JSON is supplied through FIREBASE_SERVICE_ACCOUNT (Vercel
 * environment variable, never committed).
 */

const projectId = process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID;
if (!projectId) {
  throw new Error('FIREBASE_PROJECT_ID (or VITE_FIREBASE_PROJECT_ID) must be configured.');
}
const storageBucket =
  process.env.FIREBASE_STORAGE_BUCKET || process.env.VITE_FIREBASE_STORAGE_BUCKET || `${projectId}.firebasestorage.app`;

process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || projectId;
process.env.GOOGLE_CLOUD_PROJECT = process.env.GOOGLE_CLOUD_PROJECT || projectId;
process.env.FIREBASE_CONFIG =
  process.env.FIREBASE_CONFIG || JSON.stringify({ projectId, storageBucket });

if (!getApps().length) {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (raw) {
    const json = raw.trim().startsWith('{')
      ? JSON.parse(raw)
      : JSON.parse(Buffer.from(raw, 'base64').toString('utf8'));
    initializeApp({
      credential: cert(json),
      projectId: json.project_id || projectId,
      storageBucket,
    });
  } else {
    // Local development against the Firebase Emulator Suite (no credentials).
    initializeApp({ projectId, storageBucket });
  }
}

/** Non-callable exports that must never be exposed over HTTP. */
export const NON_CALLABLE_EXPORTS = new Set(['expireStaleHolds', 'onNotificationCreated']);

/**
 * ESM/CJS interop: when a bundled CommonJS module is imported as a namespace,
 * its exports may only be reachable through `default`. Resolve both shapes.
 */
export function resolveModuleExports<T>(mod: unknown): T {
  const record = mod as { default?: unknown };
  return (record.default ?? mod) as T;
}

interface ExpressLikeRequest {
  headers: Record<string, string | string[] | undefined>;
  header?: (name: string) => string | undefined;
  get?: (name: string) => string | undefined;
  protocol?: string;
  ip?: string;
  socket?: { remoteAddress?: string };
  [key: string]: unknown;
}

/**
 * firebase-functions' onCall wrapper is an Express handler. Vercel gives us a
 * Node request/response, so add the few Express helpers the wrapper reads.
 */
export function applyExpressShims(rawReq: unknown, rawRes: unknown): void {
  const req = rawReq as ExpressLikeRequest;
  const res = rawRes as Record<string, unknown>;
  const responseWithHeaders = res as { setHeader?: (key: string, value: string) => void };
  responseWithHeaders.setHeader?.('X-Content-Type-Options', 'nosniff');
  responseWithHeaders.setHeader?.('Cache-Control', 'no-store');
  if (!req.header) {
    req.header = (name: string) => {
      const value = req.headers[String(name).toLowerCase()];
      return Array.isArray(value) ? value[0] : value;
    };
  }
  req.get = req.header;
  req.protocol = req.protocol || 'https';
  req.ip = req.ip || req.socket?.remoteAddress || 'unknown';

  const response = res as {
    status?: unknown;
    json?: unknown;
    send?: unknown;
    set?: unknown;
    setHeader?: (key: string, value: string) => void;
    end?: (body?: string) => void;
    statusCode?: number;
  };
  if (!response.status) {
    response.status = (code: number) => {
      response.statusCode = code;
      return response;
    };
  }
  if (!response.set) {
    response.set = (key: string, value: string) => {
      response.setHeader?.(key, value);
      return response;
    };
  }
  if (!response.json) {
    response.json = (body: unknown) => {
      response.setHeader?.('Content-Type', 'application/json');
      response.end?.(JSON.stringify(body));
      return response;
    };
  }
  if (!response.send) {
    response.send = (body: unknown) => {
      response.end?.(typeof body === 'string' ? body : JSON.stringify(body));
      return response;
    };
  }
}
