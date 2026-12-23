import { DEFAULT_LOCALE, translateOr, type Locale } from './i18n';

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const MOBILE_RE = /^\+?[0-9][0-9\s-]{7,16}$/;
export const CUSTOMER_CODE_RE = /^[A-Za-z0-9][A-Za-z0-9/-]{1,29}$/;
export const PARKING_NUMBER_RE = /^[A-Z0-9][A-Z0-9 /_-]{0,14}$/;
export const PROJECT_CODE_RE = /^[A-Z0-9][A-Z0-9-]{1,11}$/;
export const BLOCK_CODE_RE = /^[A-Z0-9][A-Z0-9-]{1,9}$/;
export const BASEMENT_CODE_RE = /^[A-Z0-9][A-Z0-9-]{1,7}$/;
export const LETTER_PREFIX_RE = /^[A-Z0-9][A-Z0-9/_-]{1,23}$/;

export type FieldErrors = Record<string, string>;

export function isEmail(value: string): boolean {
  return EMAIL_RE.test(value.trim());
}
export function isMobile(value: string): boolean {
  return MOBILE_RE.test(value.trim());
}
export function isCustomerCode(value: string): boolean {
  return CUSTOMER_CODE_RE.test(value.trim());
}

export function passwordIssues(password: string, locale: Locale = DEFAULT_LOCALE): string[] {
  const issues: string[] = [];
  if (password.length < 8) issues.push(translateOr(locale, 'password.minLength', 'at least 8 characters'));
  if (!/[A-Za-z]/.test(password)) issues.push(translateOr(locale, 'password.letter', 'a letter'));
  if (!/[0-9]/.test(password)) issues.push(translateOr(locale, 'password.number', 'a number'));
  return issues;
}

export function validateRequired(value: string, label: string, min = 1, max = 200): string | null {
  const trimmed = value.trim();
  if (trimmed.length < min) return min <= 1 ? `${label} is required.` : `${label} must be at least ${min} characters.`;
  if (trimmed.length > max) return `${label} must be at most ${max} characters.`;
  return null;
}

const AUTH_ERROR_KEYS: Record<string, string> = {
  'auth/invalid-credential': 'auth.invalidCredentials',
  'auth/wrong-password': 'auth.invalidCredentials',
  'auth/user-not-found': 'auth.invalidCredentials',
  'auth/invalid-email': 'auth.invalidEmail',
  'auth/email-already-in-use': 'auth.emailInUse',
  'auth/weak-password': 'auth.weakPassword',
  'auth/too-many-requests': 'auth.tooManyRequests',
  'auth/user-disabled': 'auth.userDisabled',
  'auth/network-request-failed': 'auth.network',
  'auth/operation-not-allowed': 'auth.notAllowed',
  'auth/missing-email': 'auth.missingEmail',
};

/** Converts Firebase Auth error codes into human-friendly, localised copy. */
export function authErrorMessage(code: string, locale: Locale = DEFAULT_LOCALE): string {
  const key = AUTH_ERROR_KEYS[code] ?? 'auth.generic';
  return translateOr(locale, key, 'We could not complete that request. Please try again.');
}
