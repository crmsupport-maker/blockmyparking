import { createHash } from 'node:crypto';

/**
 * Web Push subscription validation & delivery policy (pure, unit-testable).
 *
 * The actual sending (VAPID keys, web-push library) and the service worker are
 * infrastructure; these helpers are the security-relevant decisions: only
 * well-formed subscriptions are stored, expired endpoints are removed, and
 * lock-screen content is redacted of emails/phone numbers and limited to
 * in-app deep links.
 */

export interface PushSubscriptionRecord {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

const BASE64URL = /^[A-Za-z0-9_-]+={0,2}$/;

export function validatePushSubscription(raw: unknown): PushSubscriptionRecord | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const endpoint = typeof record.endpoint === 'string' ? record.endpoint.trim() : '';
  if (!/^https:\/\/[^\s]+$/.test(endpoint) || endpoint.length > 500) return null;
  const keys = (record.keys ?? {}) as Record<string, unknown>;
  const p256dh = typeof keys.p256dh === 'string' ? keys.p256dh : '';
  const auth = typeof keys.auth === 'string' ? keys.auth : '';
  if (!BASE64URL.test(p256dh) || p256dh.length < 80 || p256dh.length > 200) return null;
  if (!BASE64URL.test(auth) || auth.length < 16 || auth.length > 64) return null;
  return { endpoint, keys: { p256dh, auth } };
}

/** Stable per-endpoint document id (one subscription per device/browser). */
export function subscriptionId(endpoint: string): string {
  return createHash('sha256').update(endpoint).digest('hex').slice(0, 32);
}

export type PushFailureAction = 'remove' | 'retry' | 'disable';

/**
 * 404/410 mean the subscription is gone → remove it.
 * 429/5xx are transient → retry with backoff.
 * 400/401/403 mean bad keys or VAPID mismatch → disable and fall back to email.
 */
export function classifyPushFailure(statusCode: number): PushFailureAction {
  if (statusCode === 404 || statusCode === 410) return 'remove';
  if (statusCode === 400 || statusCode === 401 || statusCode === 403) return 'disable';
  return 'retry';
}

/** Redacts emails and phone-like digit runs from lock-screen text. */
export function sanitizePushText(text: string, maxLength: number): string {
  return text
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '··')
    // 10-digit phone numbers, grouped 5-5, with an optional country prefix.
    .replace(/(?:\+?\d{1,3}[\s-]?)?\d{5}[\s-]?\d{5}\b/g, '··')
    .trim()
    .slice(0, maxLength);
}

export interface PushMessageInput {
  type: string;
  title: string;
  body: string;
  url?: string;
  /** Idempotency key: one push per stored event. */
  eventId: string;
}

export interface PushMessage {
  title: string;
  body: string;
  tag: string;
  data: { url: string; type: string; eventId: string };
}

const ALLOWED_URL_PREFIXES = ['/portal', '/login'];

/** Builds the service-worker payload: short, redacted and same-app only. */
export function buildPushMessage(input: PushMessageInput): PushMessage {
  const url = typeof input.url === 'string' && ALLOWED_URL_PREFIXES.some((prefix) => input.url!.startsWith(prefix)) ? input.url : '/portal';
  return {
    title: sanitizePushText(input.title, 60),
    body: sanitizePushText(input.body, 120),
    tag: input.eventId.slice(0, 64),
    data: { url, type: input.type.slice(0, 40), eventId: input.eventId.slice(0, 64) },
  };
}
