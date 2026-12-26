'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { LocaleCode } from '@/lib/api/generated';
import enIN from '@/locales/en-IN.json';

export type Messages = typeof enIN;

const LOCALE_STORAGE_KEY = 'khetraah_locale';

interface I18nContextValue {
  locale: LocaleCode;
  setLocale: (next: LocaleCode) => void;
  t: (key: string, params?: Record<string, string | number>) => string;
  statusLabel: (code: string) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

const catalogCache: Partial<Record<LocaleCode, Messages>> = {
  'en-IN': enIN,
};

async function loadCatalog(locale: LocaleCode): Promise<Messages> {
  if (catalogCache[locale]) {
    return catalogCache[locale]!;
  }
  if (locale === 'hi-IN') {
    const mod = await import('@/locales/hi-IN.json');
    catalogCache['hi-IN'] = mod.default;
    return mod.default;
  }
  if (locale === 'mr-IN') {
    const mod = await import('@/locales/mr-IN.json');
    catalogCache['mr-IN'] = mod.default;
    return mod.default;
  }
  return enIN;
}

function getByPath(obj: Record<string, unknown>, path: string): string | undefined {
  const parts = path.split('.');
  let current: unknown = obj;
  for (const part of parts) {
    if (current && typeof current === 'object' && part in current) {
      current = (current as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return typeof current === 'string' ? current : undefined;
}

export function I18nProvider({
  children,
  initialLocale = 'en-IN',
}: {
  children: React.ReactNode;
  initialLocale?: LocaleCode;
}) {
  const [locale, setLocaleState] = useState<LocaleCode>(initialLocale);
  const [messages, setMessages] = useState<Messages>(enIN);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(LOCALE_STORAGE_KEY) as LocaleCode | null;
      if (saved === 'en-IN' || saved === 'hi-IN' || saved === 'mr-IN') {
        setLocaleState(saved);
      }
    } catch {
      // Ignore storage access errors in restricted environments
    }
  }, []);

  useEffect(() => {
    let active = true;
    document.documentElement.lang = locale;
    loadCatalog(locale).then((loaded) => {
      if (active) setMessages(loaded);
    });
    return () => {
      active = false;
    };
  }, [locale]);

  const setLocale = useCallback((next: LocaleCode) => {
    setLocaleState(next);
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, next);
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const t = useCallback(
    (key: string, params?: Record<string, string | number>): string => {
      const raw =
        getByPath(messages as unknown as Record<string, unknown>, key) ??
        getByPath(enIN as unknown as Record<string, unknown>, key) ??
        key;
      if (!params) return raw;
      return raw.replace(/\{([a-zA-Z0-9_]+)\}/g, (_, k) =>
        params[k] !== undefined ? String(params[k]) : `{${k}}`,
      );
    },
    [messages],
  );

  const statusLabel = useCallback(
    (code: string): string => {
      const lookedUp = getByPath(messages as unknown as Record<string, unknown>, `status.${code}`);
      return lookedUp ?? code;
    },
    [messages],
  );

  const value = useMemo(
    () => ({ locale, setLocale, t, statusLabel }),
    [locale, setLocale, t, statusLabel],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error('useI18n must be used within an I18nProvider');
  }
  return ctx;
}
