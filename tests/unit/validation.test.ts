import { describe, expect, it } from 'vitest';
import {
  authErrorMessage,
  isCustomerCode,
  isEmail,
  isMobile,
  passwordIssues,
  validateRequired,
} from '@/lib/validation';

describe('validation helpers', () => {
  it('validates email addresses', () => {
    expect(isEmail('resident@blockmyparking.test')).toBe(true);
    expect(isEmail('  Admin@Example.CO.IN ')).toBe(true);
    expect(isEmail('not-an-email')).toBe(false);
    expect(isEmail('missing@domain')).toBe(false);
    expect(isEmail('two@@at.com')).toBe(false);
    expect(isEmail('')).toBe(false);
  });

  it('validates mobile numbers with optional +, spaces and dashes', () => {
    expect(isMobile('+91 98450 10004')).toBe(true);
    expect(isMobile('9876543210')).toBe(true);
    expect(isMobile('+1-555-010-2030')).toBe(true);
    expect(isMobile('1234567')).toBe(false);
    expect(isMobile('phone-number')).toBe(false);
    expect(isMobile('+91 98450 10004 555')).toBe(false);
  });

  it('validates customer codes', () => {
    expect(isCustomerCode('BMPC-1001')).toBe(true);
    expect(isCustomerCode('A1')).toBe(true);
    expect(isCustomerCode('A')).toBe(false);
    expect(isCustomerCode('-BAD')).toBe(false);
    expect(isCustomerCode('has space')).toBe(false);
    expect(isCustomerCode('A'.repeat(31))).toBe(false);
  });

  it('reports all password issues at once', () => {
    expect(passwordIssues('BmpDemo#2026')).toEqual([]);
    const shortOnly = passwordIssues('abc');
    expect(shortOnly.length).toBeGreaterThan(0);
    expect(passwordIssues('allletters')).toContain('a number');
    expect(passwordIssues('12345678')).toContain('a letter');
  });

  it('checks required fields with min/max bounds', () => {
    expect(validateRequired('Hello', 'Name', 2, 10)).toBeNull();
    expect(validateRequired('A', 'Name', 2, 10)).toBe('Name must be at least 2 characters.');
    expect(validateRequired('   ', 'Email')).toBe('Email is required.');
    expect(validateRequired('Toolongvalue', 'Code', 1, 5)).toBe('Code must be at most 5 characters.');
  });

  it('maps Firebase Auth error codes to friendly copy', () => {
    expect(authErrorMessage('auth/invalid-credential')).toBe('Incorrect email or password. Please try again.');
    expect(authErrorMessage('auth/email-already-in-use')).toMatch(/already exists/);
    expect(authErrorMessage('auth/unknown-code')).toMatch(/could not complete/);
  });
});
