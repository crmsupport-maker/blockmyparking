import { badRequest } from './errors';

/** Small, dependency-free validation helpers used by every callable. */

export function asRecord(value: unknown, label = 'Request'): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw badRequest(`${label} payload is invalid.`);
  }
  return value as Record<string, unknown>;
}

export function requireString(
  value: unknown,
  label: string,
  opts: { min?: number; max?: number; pattern?: RegExp; patternMessage?: string } = {},
): string {
  const { min = 1, max = 200, pattern, patternMessage } = opts;
  if (typeof value !== 'string') throw badRequest(`${label} is required.`);
  const trimmed = value.trim();
  if (trimmed.length < min) {
    throw badRequest(
      min <= 1 ? `${label} is required.` : `${label} must be at least ${min} characters.`,
    );
  }
  if (trimmed.length > max) throw badRequest(`${label} must be at most ${max} characters.`);
  if (pattern && !pattern.test(trimmed)) {
    throw badRequest(patternMessage ?? `${label} has an invalid format.`);
  }
  return trimmed;
}

export function optionalString(
  value: unknown,
  label: string,
  opts: { max?: number; pattern?: RegExp; patternMessage?: string } = {},
): string {
  const { max = 300, pattern, patternMessage } = opts;
  if (value === undefined || value === null || value === '') return '';
  if (typeof value !== 'string') throw badRequest(`${label} must be text.`);
  const trimmed = value.trim();
  if (trimmed.length > max) throw badRequest(`${label} must be at most ${max} characters.`);
  if (pattern && trimmed && !pattern.test(trimmed)) {
    throw badRequest(patternMessage ?? `${label} has an invalid format.`);
  }
  return trimmed;
}

export function requireBoolean(value: unknown, label: string): boolean {
  if (typeof value !== 'boolean') throw badRequest(`${label} must be true or false.`);
  return value;
}

export function optionalBoolean(value: unknown, label: string): boolean | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'boolean') throw badRequest(`${label} must be true or false.`);
  return value;
}

export function requireNumber(
  value: unknown,
  label: string,
  opts: { min?: number; max?: number; integer?: boolean } = {},
): number {
  const { min = -Infinity, max = Infinity, integer = false } = opts;
  const num = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof num !== 'number' || !Number.isFinite(num)) {
    throw badRequest(`${label} must be a number.`);
  }
  if (integer && !Number.isInteger(num)) throw badRequest(`${label} must be a whole number.`);
  if (num < min) throw badRequest(`${label} must be at least ${min}.`);
  if (num > max) throw badRequest(`${label} must be at most ${max}.`);
  return num;
}

export function optionalNumber(
  value: unknown,
  label: string,
  opts: { min?: number; max?: number; integer?: boolean } = {},
): number | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  return requireNumber(value, label, opts);
}

export function requireEnum<T extends string>(
  value: unknown,
  label: string,
  allowed: readonly T[],
): T {
  if (typeof value !== 'string' || !allowed.includes(value as T)) {
    throw badRequest(`${label} must be one of: ${allowed.join(', ')}.`);
  }
  return value as T;
}

export function optionalEnum<T extends string>(
  value: unknown,
  label: string,
  allowed: readonly T[],
): T | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  return requireEnum(value, label, allowed);
}

export function requireId(value: unknown, label: string): string {
  return requireString(value, label, {
    min: 1,
    max: 128,
    pattern: /^[A-Za-z0-9_-]+$/,
    patternMessage: `${label} is invalid.`,
  });
}

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const MOBILE_PATTERN = /^\+?[0-9][0-9\s-]{7,16}$/;
export const PARKING_NUMBER_PATTERN = /^[A-Z0-9][A-Z0-9 /_-]{0,14}$/;

export function normalizeEmail(value: unknown, label = 'Email address'): string {
  const email = requireString(value, label, { min: 5, max: 120 }).toLowerCase();
  if (!EMAIL_PATTERN.test(email)) throw badRequest(`${label} is not valid.`);
  return email;
}

export function normalizeMobile(value: unknown, label = 'Mobile number'): string {
  const raw = requireString(value, label, { min: 8, max: 18 });
  if (!MOBILE_PATTERN.test(raw)) throw badRequest(`${label} is not valid.`);
  return raw.replace(/\s+/g, ' ').replace(/-/g, ' ').trim();
}

export function normalizeParkingNumber(value: unknown): string {
  const raw = requireString(value, 'Parking number', { min: 1, max: 15 }).toUpperCase();
  const compact = raw.replace(/\s+/g, ' ');
  if (!PARKING_NUMBER_PATTERN.test(compact)) {
    throw badRequest(
      'Parking number may only contain letters, numbers, spaces, hyphens, underscores or slashes (max 15 characters).',
    );
  }
  return compact;
}

export function decodeBase64(value: unknown, label: string): Buffer {
  if (typeof value !== 'string' || value.length === 0) throw badRequest(`${label} is required.`);
  const cleaned = value.replace(/^data:[^;]+;base64,/, '');
  if (!/^[A-Za-z0-9+/=\s]+$/.test(cleaned)) throw badRequest(`${label} is not valid base64 data.`);
  return Buffer.from(cleaned, 'base64');
}
