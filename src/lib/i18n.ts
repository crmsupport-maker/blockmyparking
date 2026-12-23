/**
 * Internationalisation core (pure). English is the source language: missing
 * keys in any other locale fall back to English, then to the key itself.
 * Legal document wording is NOT translated here - server PDFs stay English
 * until reviewed translations exist.
 */

export type Locale = 'en' | 'hi' | 'gu' | 'mr';

export const DEFAULT_LOCALE: Locale = 'en';

export const LOCALES: { value: Locale; label: string; tag: string }[] = [
  { value: 'en', label: 'English', tag: 'en-IN' },
  { value: 'hi', label: 'हिन्दी (Hindi)', tag: 'hi-IN' },
  { value: 'gu', label: 'ગુજરાતી (Gujarati)', tag: 'gu-IN' },
  { value: 'mr', label: 'मराठी (Marathi)', tag: 'mr-IN' },
];

type Dictionary = Record<string, string>;

const en: Dictionary = {
  'common.save': 'Save',
  'common.cancel': 'Cancel',
  'nav.overview': 'Overview',
  'nav.findParking': 'Find parking',
  'nav.myRequests': 'My requests',
  'nav.documents': 'Documents',
  'nav.notifications': 'Notifications',
  'nav.profile': 'My profile',
  'status.available': 'Available',
  'status.pending': 'Pending',
  'status.allocated': 'Allocated',
  'settings.language': 'Language',
  'settings.languageHint': 'Choose the language for this account. English is used when a translation is missing.',
};

const hi: Dictionary = {
  'common.save': 'सहेजें',
  'common.cancel': 'रद्द करें',
  'nav.overview': 'अवलोकन',
  'nav.findParking': 'पार्किंग खोजें',
  'nav.myRequests': 'मेरे अनुरोध',
  'nav.documents': 'दस्तावेज़',
  'nav.notifications': 'सूचनाएं',
  'nav.profile': 'मेरी प्रोफ़ाइल',
  'status.available': 'उपलब्ध',
  'status.pending': 'लंबित',
  'status.allocated': 'आवंटित',
  'settings.language': 'भाषा',
  'settings.languageHint': 'इस खाते के लिए भाषा चुनें। अनुवाद न होने पर अंग्रेज़ी दिखाई जाएगी।',
};

const gu: Dictionary = {
  'common.save': 'સાચવો',
  'common.cancel': 'રદ કરો',
  'nav.overview': 'ઝલક',
  'nav.findParking': 'પાર્કિંગ શોધો',
  'nav.myRequests': 'મારી વિનંતીઓ',
  'nav.documents': 'દસ્તાવેજો',
  'nav.notifications': 'સૂચનાઓ',
  'nav.profile': 'મારી પ્રોફાઇલ',
  'status.available': 'ઉપલબ્ધ',
  'status.pending': 'બાકી',
  'status.allocated': 'ફાળવેલ',
  'settings.language': 'ભાષા',
  'settings.languageHint': 'આ ખાતા માટે ભાષા પસંદ કરો. અનુવાદ ન હોય ત્યારે અંગ્રેજી વપરાશે.',
};

const mr: Dictionary = {
  'common.save': 'जतन करा',
  'common.cancel': 'रद्द करा',
  'nav.overview': 'आढावा',
  'nav.findParking': 'पार्किंग शोधा',
  'nav.myRequests': 'माझ्या विनंत्या',
  'nav.documents': 'कागदपत्रे',
  'nav.notifications': 'सूचना',
  'nav.profile': 'माझी प्रोफाइल',
  'status.available': 'उपलब्ध',
  'status.pending': 'प्रलंबित',
  'status.allocated': 'वाटप केलेले',
  'settings.language': 'भाषा',
  'settings.languageHint': 'या खात्यासाठी भाषा निवडा. भाषांतर नसल्यास इंग्रजी वापरली जाईल.',
};

export const DICTIONARIES: Record<Locale, Dictionary> = { en, hi, gu, mr };

export function isLocale(value: unknown): value is Locale {
  return value === 'en' || value === 'hi' || value === 'gu' || value === 'mr';
}

/** Locale from a stored preference, tolerating regional tags like "hi-IN". */
export function normaliseLocale(value: unknown): Locale {
  if (typeof value !== 'string') return DEFAULT_LOCALE;
  const base = value.trim().toLowerCase().split(/[-_]/)[0];
  return isLocale(base) ? base : DEFAULT_LOCALE;
}

export function translate(locale: Locale, key: string, vars?: Record<string, string | number>): string {
  const raw = DICTIONARIES[locale]?.[key] ?? DICTIONARIES.en[key] ?? key;
  if (!vars) return raw;
  return raw.replace(/\{(\w+)\}/g, (match, name: string) => (vars[name] !== undefined ? String(vars[name]) : match));
}

export function localeTag(locale: Locale): string {
  return LOCALES.find((entry) => entry.value === locale)?.tag ?? 'en-IN';
}

export function formatNumber(locale: Locale, value: number): string {
  return new Intl.NumberFormat(localeTag(locale), { maximumFractionDigits: 2 }).format(value);
}

export function formatDate(locale: Locale, value: number | Date): string {
  return new Intl.DateTimeFormat(localeTag(locale), { dateStyle: 'medium' }).format(value);
}

/** Keys present in English but not yet translated (used by the i18n coverage test). */
export function missingKeys(locale: Locale): string[] {
  return Object.keys(DICTIONARIES.en).filter((key) => !(key in DICTIONARIES[locale]));
}
