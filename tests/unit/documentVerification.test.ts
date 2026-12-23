import { describe, expect, it } from 'vitest';
import {
  anonymousRateLimitKey,
  isValidVerificationId,
  newVerificationId,
  toPublicVerification,
  verificationUrl,
  VERIFICATION_LABELS,
} from '../../functions/src/documentVerification';

const NOW = 1_800_000_000_000;
const ts = (ms: number) => ({ toMillis: () => ms, toDate: () => new Date(ms) });

describe('verification ids', () => {
  it('generates high-entropy URL-safe ids that validate', () => {
    const ids = new Set(Array.from({ length: 50 }, () => newVerificationId()));
    expect(ids.size).toBe(50);
    for (const id of ids) {
      expect(id).toMatch(/^[A-Za-z0-9_-]{32}$/);
      expect(isValidVerificationId(id)).toBe(true);
    }
  });

  it('rejects short, malformed or non-string ids', () => {
    for (const value of ['', 'short', 'has spaces in it 1234567890', 'slashes/are/not/allowed/here', 42, null, undefined]) {
      expect(isValidVerificationId(value)).toBe(false);
    }
  });
});

describe('verification URLs and rate-limit keys', () => {
  it('builds the public URL without duplicate slashes', () => {
    expect(verificationUrl('abc123', 'https://bmp.example.com/')).toBe('https://bmp.example.com/verify/abc123');
    expect(verificationUrl('abc123', 'https://bmp.example.com')).toBe('https://bmp.example.com/verify/abc123');
  });

  it('hashes client IPs for rate limiting (never stores them raw)', () => {
    const key = anonymousRateLimitKey('203.0.113.9');
    expect(key).toMatch(/^anon_[0-9a-f]{20}$/);
    expect(key).not.toContain('203.0.113.9');
    expect(anonymousRateLimitKey('203.0.113.9')).toBe(key);
    expect(anonymousRateLimitKey('198.51.100.1')).not.toBe(key);
    expect(anonymousRateLimitKey(undefined)).toMatch(/^anon_[0-9a-f]{20}$/);
  });
});

describe('public verification results', () => {
  const genuine = {
    status: 'valid',
    docRef: 'BMP/AL/RAT/2026/00001/V1',
    projectName: 'Ratna Meadows',
    parkingNumber: 'B2-041',
    issuedAt: ts(NOW - 86_400_000),
    expiresAt: null,
    // Deliberately present in storage but must never be exposed:
    userId: 'uid-secret',
    customerName: 'A. Rao',
    customerMobile: '+91 90000 00000',
    allocationId: 'alloc-secret',
    storagePath: 'documents/uid-secret/letter.pdf',
    bookingId: 'booking-secret',
  };

  it('reports a genuine letter as valid with only non-personal fields', () => {
    const view = toPublicVerification(genuine, NOW);
    expect(view.status).toBe('valid');
    expect(view).toMatchObject({ docRef: genuine.docRef, projectName: 'Ratna Meadows', parkingNumber: 'B2-041' });
    expect(view.issuedAt).toBe(NOW - 86_400_000);
    expect(view.verifiedAt).toBe(NOW);
    const serialised = JSON.stringify(view);
    for (const secret of ['uid-secret', 'A. Rao', '90000', 'alloc-secret', 'documents/', 'booking-secret']) {
      expect(serialised).not.toContain(secret);
    }
  });

  it('treats missing or malformed records as invalid (no enumeration signal)', () => {
    expect(toPublicVerification(null, NOW).status).toBe('invalid');
    expect(toPublicVerification(undefined, NOW).status).toBe('invalid');
    expect(toPublicVerification({ status: 'something-else' }, NOW).status).toBe('invalid');
    expect(toPublicVerification({}, NOW)).toEqual({ status: 'invalid', verifiedAt: NOW });
  });

  it('reports superseded and revoked letters without claiming validity', () => {
    expect(toPublicVerification({ ...genuine, status: 'superseded' }, NOW).status).toBe('superseded');
    expect(toPublicVerification({ ...genuine, status: 'revoked' }, NOW).status).toBe('revoked');
  });

  it('reports an expired valid letter as expired, but keeps revoked precedence', () => {
    expect(toPublicVerification({ ...genuine, expiresAt: ts(NOW - 1) }, NOW).status).toBe('expired');
    expect(toPublicVerification({ ...genuine, expiresAt: ts(NOW + 1000) }, NOW).status).toBe('valid');
    expect(toPublicVerification({ ...genuine, status: 'revoked', expiresAt: ts(NOW - 1) }, NOW).status).toBe('revoked');
  });

  it('has a human label for every status the page can show', () => {
    for (const status of ['valid', 'superseded', 'revoked', 'expired', 'invalid'] as const) {
      expect(VERIFICATION_LABELS[status].title.length).toBeGreaterThan(3);
      expect(VERIFICATION_LABELS[status].description.length).toBeGreaterThan(10);
    }
  });
});
