import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LOCALE,
  DICTIONARIES,
  formatDate,
  formatNumber,
  LOCALES,
  missingKeys,
  normaliseLocale,
  translate,
} from '../../src/lib/i18n';

describe('i18n core', () => {
  it('ships all four requested languages with complete dictionaries', () => {
    expect(LOCALES.map((l) => l.value)).toEqual(['en', 'hi', 'gu', 'mr']);
    for (const { value } of LOCALES) expect(missingKeys(value)).toEqual([]);
  });

  it('translates in every language and falls back to English, then the key', () => {
    for (const { value } of LOCALES) {
      expect(translate(value, 'nav.findParking')).toBeTruthy();
      expect(translate(value, 'nav.findParking')).not.toBe('nav.findParking');
    }
    // A key only in English falls back for other locales.
    DICTIONARIES.en['test.enOnly'] = 'English only';
    expect(translate('hi', 'test.enOnly')).toBe('English only');
    delete DICTIONARIES.en['test.enOnly'];
    expect(translate('hi', 'totally.unknown.key')).toBe('totally.unknown.key');
  });

  it('interpolates variables and leaves unknown placeholders intact', () => {
    DICTIONARIES.en['test.greeting'] = 'Hello {name}, you have {count} bays';
    expect(translate('en', 'test.greeting', { name: 'Kavya', count: 2 })).toBe('Hello Kavya, you have 2 bays');
    expect(translate('en', 'test.greeting', { name: 'Kavya' })).toBe('Hello Kavya, you have {count} bays');
    delete DICTIONARIES.en['test.greeting'];
  });

  it('normalises stored locale preferences safely', () => {
    expect(DEFAULT_LOCALE).toBe('en');
    expect(normaliseLocale('hi-IN')).toBe('hi');
    expect(normaliseLocale('GU')).toBe('gu');
    expect(normaliseLocale('mr')).toBe('mr');
    expect(normaliseLocale('fr-FR')).toBe('en');
    expect(normaliseLocale(null)).toBe('en');
    expect(normaliseLocale(42)).toBe('en');
  });

  it('formats numbers and dates per locale without throwing', () => {
    for (const { value } of LOCALES) {
      // Locales may use non-Latin numerals (e.g. Devanagari), so assert a
      // real formatted result rather than ASCII digits.
      const number = formatNumber(value, 1234567.891);
      expect(number.length).toBeGreaterThan(0);
      expect(number).not.toBe('NaN');
      const date = formatDate(value, Date.UTC(2026, 0, 15));
      expect(date.length).toBeGreaterThan(0);
      expect(date).not.toContain('Invalid');
    }
  });
});
