import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { enMessages } from './messages.en';
import { zhMessages, type I18nKey } from './messages.zh';

export type StudioLocale = 'zh-CN' | 'en-US';

const STORAGE_KEY = 'orbisloom.studio.locale';

const CATALOGS: Record<StudioLocale, Record<I18nKey, string>> = {
  'zh-CN': zhMessages,
  'en-US': enMessages,
};

export function formatMessage(
  locale: StudioLocale,
  key: I18nKey,
  vars?: Record<string, string | number>,
): string {
  const dict = CATALOGS[locale] ?? CATALOGS['zh-CN'];
  let text = dict[key] ?? zhMessages[key] ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      text = text.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
    }
  }
  return text;
}

export interface I18nContextValue {
  locale: StudioLocale;
  setLocale: (next: StudioLocale) => void;
  t: (key: I18nKey, vars?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nContextValue>({
  locale: 'zh-CN',
  setLocale: () => {},
  t: (key, vars) => formatMessage('zh-CN', key, vars),
});

function readInitialLocale(defaultLocale: StudioLocale): StudioLocale {
  if (typeof window === 'undefined') return defaultLocale;
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === 'zh-CN' || saved === 'en-US') return saved;
  } catch {
    // ignore storage errors
  }
  return defaultLocale;
}

export function I18nProvider({
  children,
  defaultLocale = 'zh-CN',
}: {
  children: ReactNode;
  defaultLocale?: StudioLocale;
}) {
  const [locale, setLocaleState] = useState<StudioLocale>(() => readInitialLocale(defaultLocale));

  const setLocale = useCallback((next: StudioLocale) => {
    setLocaleState(next);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(STORAGE_KEY, next);
      } catch {
        // ignore
      }
    }
  }, []);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = locale;
    }
  }, [locale]);

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      setLocale,
      t: (key, vars) => formatMessage(locale, key, vars),
    }),
    [locale, setLocale],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}

export type { I18nKey };
