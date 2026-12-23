import { createHash, randomBytes } from 'node:crypto';

/**
 * Allotment-letter verification helpers (pure).
 *
 * Each generated letter receives a high-entropy verification id that is
 * embedded (via QR + printed URL) in the PDF. Only this id is public; the
 * verification metadata lives server-side in `documentVerifications` and is
 * never trusted from the QR payload itself.
 */

export const VERIFICATION_COLLECTION = 'documentVerifications';

export const VERIFICATION_STATUSES = ['valid', 'superseded', 'revoked'] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export type PublicVerificationStatus = VerificationStatus | 'expired' | 'invalid';

/** 24 random bytes → 32 base64url chars (192 bits). */
export function newVerificationId(): string {
  return randomBytes(24).toString('base64url');
}

const VERIFICATION_ID = /^[A-Za-z0-9_-]{20,64}$/;

export function isValidVerificationId(value: unknown): value is string {
  return typeof value === 'string' && VERIFICATION_ID.test(value);
}

/** Public base URL of the web app (no trailing slash). */
export function publicAppUrl(fallback = 'https://blockmyparking.vercel.app'): string {
  const configured = process.env.APP_PUBLIC_URL;
  const base = configured && configured.trim() ? configured.trim() : fallback;
  return base.replace(/\/+$/, '');
}

export function verificationUrl(verificationId: string, base?: string): string {
  const root = (base ?? publicAppUrl()).replace(/\/+$/, '');
  return `${root}/verify/${verificationId}`;
}

/** Rate-limit key for unauthenticated requests: hashed IP, never stored raw. */
export function anonymousRateLimitKey(ip: string | undefined | null): string {
  return `anon_${createHash('sha256').update(ip || 'unknown').digest('hex').slice(0, 20)}`;
}

export interface VerificationRecordLike {
  status?: unknown;
  docRef?: unknown;
  projectName?: unknown;
  parkingNumber?: unknown;
  issuedAt?: unknown;
  expiresAt?: unknown;
}

export interface PublicVerification {
  status: PublicVerificationStatus;
  /** Non-personal details, only for genuine records. */
  docRef?: string;
  projectName?: string;
  parkingNumber?: string;
  issuedAt?: number;
  verifiedAt: number;
}

function toMillis(value: unknown): number | null {
  if (!value) return null;
  const maybe = value as { toMillis?: () => number; toDate?: () => Date };
  if (typeof maybe.toMillis === 'function') {
    try {
      return maybe.toMillis();
    } catch {
      return null;
    }
  }
  if (typeof maybe.toDate === 'function') {
    try {
      return maybe.toDate().getTime();
    } catch {
      return null;
    }
  }
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return null;
}

function short(value: unknown, max = 120): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : undefined;
}

/**
 * Builds the public verification view from the stored record. Deliberately
 * exposes no resident name, contact details, user ids, allocation ids or
 * stored file paths; unknown ids and malformed records are indistinguishable
 * ("invalid").
 */
export function toPublicVerification(raw: VerificationRecordLike | null | undefined, nowMs: number): PublicVerification {
  if (!raw || !VERIFICATION_STATUSES.includes(raw.status as VerificationStatus)) {
    return { status: 'invalid', verifiedAt: nowMs };
  }
  const status = raw.status as VerificationStatus;
  const expiresAt = toMillis(raw.expiresAt);
  const issuedAt = toMillis(raw.issuedAt) ?? undefined;
  const base: PublicVerification = {
    status: expiresAt !== null && expiresAt <= nowMs && status === 'valid' ? 'expired' : status,
    verifiedAt: nowMs,
  };
  const docRef = short(raw.docRef);
  const projectName = short(raw.projectName, 80);
  const parkingNumber = short(raw.parkingNumber, 40);
  if (docRef) base.docRef = docRef;
  if (projectName) base.projectName = projectName;
  if (parkingNumber) base.parkingNumber = parkingNumber;
  if (issuedAt) base.issuedAt = issuedAt;
  return base;
}

/** Human labels used by the public page and admin views. */
export const VERIFICATION_LABELS: Record<PublicVerificationStatus, { title: string; description: string }> = {
  valid: {
    title: 'Genuine and valid',
    description: 'This allotment letter was issued by Block My Parking and is currently valid.',
  },
  superseded: {
    title: 'Genuine but superseded',
    description: 'This letter is genuine, but a newer version has been issued. Use the latest letter from the resident portal.',
  },
  revoked: {
    title: 'Genuine but revoked',
    description: 'This letter is genuine, but the allocation it records has been revoked. It is no longer valid.',
  },
  expired: {
    title: 'Genuine but expired',
    description: 'This letter is genuine, but it has expired and is no longer valid.',
  },
  invalid: {
    title: 'Not found',
    description: 'No allotment letter matches this verification link. Check the QR code or contact the society office.',
  },
};
