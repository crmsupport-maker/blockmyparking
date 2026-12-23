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
  'bookingStatus.submitted': 'Submitted',
  'bookingStatus.pending_review': 'Under review',
  'bookingStatus.approved': 'Approved',
  'bookingStatus.rejected': 'Rejected',
  'bookingStatus.expired': 'Expired',
  'bookingStatus.cancelled': 'Cancelled',
  'bookingStatus.allocated': 'Allocated',
  'bookingStatus.occupied': 'In use',
  'slotStatus.available': 'Available',
  'slotStatus.locked': 'On hold',
  'slotStatus.pending': 'Pending',
  'slotStatus.approved': 'Approved',
  'slotStatus.allocated': 'Allocated',
  'slotStatus.occupied': 'Occupied',
  'slotStatus.reserved': 'Reserved',
  'slotStatus.unavailable': 'Unavailable',
  'profile.fullName': 'Full name',
  'profile.mobile': 'Mobile number',
  'profile.flat': 'Flat / unit number',
  'bookings.all': 'All',
  'bookings.awaitingDecision': 'Awaiting decision',
  'bookings.allocated': 'Allocated',
  'bookings.closed': 'Closed',
  'queue.title': 'Queue & response target',
  'queue.estimate': 'Estimate only, not a promise of a decision time.',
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
  'bookingStatus.submitted': 'प्रस्तुत',
  'bookingStatus.pending_review': 'समीक्षा में',
  'bookingStatus.approved': 'स्वीकृत',
  'bookingStatus.rejected': 'अस्वीकृत',
  'bookingStatus.expired': 'समयबाह्य',
  'bookingStatus.cancelled': 'रद्द',
  'bookingStatus.allocated': 'आवंटित',
  'bookingStatus.occupied': 'उपयोग में',
  'slotStatus.available': 'उपलब्ध',
  'slotStatus.locked': 'होल्ड पर',
  'slotStatus.pending': 'लंबित',
  'slotStatus.approved': 'स्वीकृत',
  'slotStatus.allocated': 'आवंटित',
  'slotStatus.occupied': 'व्यस्त',
  'slotStatus.reserved': 'आरक्षित',
  'slotStatus.unavailable': 'अनुपलब्ध',
  'profile.fullName': 'पूरा नाम',
  'profile.mobile': 'मोबाइल नंबर',
  'profile.flat': 'फ्लैट / यूनिट नंबर',
  'bookings.all': 'सभी',
  'bookings.awaitingDecision': 'निर्णय की प्रतीक्षा में',
  'bookings.allocated': 'आवंटित',
  'bookings.closed': 'बंद',
  'queue.title': 'कतार और प्रतिक्रिया लक्ष्य',
  'queue.estimate': 'केवल अनुमान, निर्णय समय का वादा नहीं।',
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
  'bookingStatus.submitted': 'સબમિટ',
  'bookingStatus.pending_review': 'સમીક્ષામાં',
  'bookingStatus.approved': 'મંજૂર',
  'bookingStatus.rejected': 'નામંજૂર',
  'bookingStatus.expired': 'સમયસમાપ્ત',
  'bookingStatus.cancelled': 'રદ',
  'bookingStatus.allocated': 'ફાળવેલ',
  'bookingStatus.occupied': 'વપરાશમાં',
  'slotStatus.available': 'ઉપલબ્ધ',
  'slotStatus.locked': 'હોલ્ડ પર',
  'slotStatus.pending': 'બાકી',
  'slotStatus.approved': 'મંજૂર',
  'slotStatus.allocated': 'ફાળવેલ',
  'slotStatus.occupied': 'વ્યસ્ત',
  'slotStatus.reserved': 'અનામત',
  'slotStatus.unavailable': 'ઉપલબ્ધ નથી',
  'profile.fullName': 'પૂરું નામ',
  'profile.mobile': 'મોબાઇલ નંબર',
  'profile.flat': 'ફ્લેટ / યુનિટ નંબર',
  'bookings.all': 'બધા',
  'bookings.awaitingDecision': 'નિર્ણયની રાહમાં',
  'bookings.allocated': 'ફાળવેલ',
  'bookings.closed': 'બંધ',
  'queue.title': 'કતાર અને પ્રતિભાવ લક્ષ્ય',
  'queue.estimate': 'ફક્ત અંદાજ, નિર્ણય સમયનું વચન નહીં.',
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
  'bookingStatus.submitted': 'सादर',
  'bookingStatus.pending_review': 'पुनरावलोकनात',
  'bookingStatus.approved': 'मंजूर',
  'bookingStatus.rejected': 'नाकारले',
  'bookingStatus.expired': 'कालबाह्य',
  'bookingStatus.cancelled': 'रद्द',
  'bookingStatus.allocated': 'वाटप केलेले',
  'bookingStatus.occupied': 'वापरात',
  'slotStatus.available': 'उपलब्ध',
  'slotStatus.locked': 'होल्डवर',
  'slotStatus.pending': 'प्रलंबित',
  'slotStatus.approved': 'मंजूर',
  'slotStatus.allocated': 'वाटप केलेले',
  'slotStatus.occupied': 'व्यापलेले',
  'slotStatus.reserved': 'राखीव',
  'slotStatus.unavailable': 'उपलब्ध नाही',
  'profile.fullName': 'पूर्ण नाव',
  'profile.mobile': 'मोबाइल क्रमांक',
  'profile.flat': 'फ्लॅट / युनिट क्रमांक',
  'bookings.all': 'सर्व',
  'bookings.awaitingDecision': 'निर्णयाच्या प्रतीक्षेत',
  'bookings.allocated': 'वाटप केलेले',
  'bookings.closed': 'बंद',
  'queue.title': 'रांग आणि प्रतिसाद लक्ष्य',
  'queue.estimate': 'फक्त अंदाज, निर्णयाच्या वेळेचे वचन नाही.',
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

/** Like translate(), but uses `fallback` when no dictionary has the key. */
export function translateOr(locale: Locale, key: string, fallback: string): string {
  const raw = DICTIONARIES[locale]?.[key] ?? DICTIONARIES.en[key];
  return raw ?? fallback;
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
