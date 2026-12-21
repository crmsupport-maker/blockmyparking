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

export function passwordIssues(password: string): string[] {
  const issues: string[] = [];
  if (password.length < 8) issues.push('at least 8 characters');
  if (!/[A-Za-z]/.test(password)) issues.push('a letter');
  if (!/[0-9]/.test(password)) issues.push('a number');
  return issues;
}

export function validateRequired(value: string, label: string, min = 1, max = 200): string | null {
  const trimmed = value.trim();
  if (trimmed.length < min) return min <= 1 ? `${label} is required.` : `${label} must be at least ${min} characters.`;
  if (trimmed.length > max) return `${label} must be at most ${max} characters.`;
  return null;
}

/** Converts Firebase Auth error codes into human-friendly copy. */
export function authErrorMessage(code: string): string {
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Incorrect email or password. Please try again.';
    case 'auth/invalid-email':
      return 'That email address does not look right.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in instead.';
    case 'auth/weak-password':
      return 'Password is too weak. Use at least 8 characters with a letter and a number.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a few minutes and try again.';
    case 'auth/user-disabled':
      return 'This account has been disabled. Please contact the administrator.';
    case 'auth/network-request-failed':
      return 'Network error. Check your connection and try again.';
    case 'auth/operation-not-allowed':
      return 'Email/password sign-in is not enabled for this Firebase project yet.';
    case 'auth/missing-email':
      return 'Please enter your email address.';
    default:
      return 'We could not complete that request. Please try again.';
  }
}
