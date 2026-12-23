import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useAuth } from '@/context/AuthContext';
import { api } from '@/lib/api';
import { DEFAULT_LOCALE, isLocale, localeTag, normaliseLocale, translate, type Locale } from '@/lib/i18n';

/**
 * Locale provider.
 *
 * English is the source language: any missing translation falls back to
 * English, then to the key itself. The preference is stored per browser so it
 * applies before sign-in, and mirrored onto the resident's profile through the
 * validated `saveMyLocale` callable so it follows them across devices.
 * Server-generated documents stay English until reviewed translations exist.
 */

const STORAGE_KEY = 'bmp.locale';

interface LocaleContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
}

const LocaleContext = createContext<LocaleContextValue | null>(null);

function readStoredLocale(): Locale {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return isLocale(stored) ? stored : DEFAULT_LOCALE;
  } catch {
    return DEFAULT_LOCALE;
  }
}

export function LocaleProvider({ children }: { children: ReactNode }) {
  const { profile } = useAuth();
  const [locale, setLocaleState] = useState<Locale>(readStoredLocale);
  const adoptedFor = useRef<string | null>(null);

  // Adopt the profile's saved language once per signed-in account.
  useEffect(() => {
    if (!profile || adoptedFor.current === profile.uid) return;
    adoptedFor.current = profile.uid;
    setLocaleState(normaliseLocale(profile.locale ?? readStoredLocale()));
  }, [profile]);

  useEffect(() => {
    document.documentElement.lang = localeTag(locale);
    try {
      window.localStorage.setItem(STORAGE_KEY, locale);
    } catch {
      /* private mode - the in-memory preference still applies */
    }
  }, [locale]);

  const setLocale = useCallback(
    (next: Locale) => {
      setLocaleState(next);
      if (profile) {
        // Best effort: the local choice applies immediately either way.
        void api.saveMyLocale({ locale: next }).catch(() => undefined);
      }
    },
    [profile],
  );

  const t = useCallback((key: string, vars?: Record<string, string | number>) => translate(locale, key, vars), [locale]);

  const value = useMemo<LocaleContextValue>(() => ({ locale, setLocale, t }), [locale, setLocale, t]);
  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export function useLocale(): LocaleContextValue {
  const ctx = useContext(LocaleContext);
  if (!ctx) throw new Error('useLocale must be used inside <LocaleProvider>');
  return ctx;
}

/** Backwards-compatible names used by existing components. */
export const LanguageProvider = LocaleProvider;
export const useI18n = useLocale;
