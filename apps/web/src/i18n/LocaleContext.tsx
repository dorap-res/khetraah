'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { en } from './en';
import { buildCriticalReadback } from './format';
import type { Locale, MessageCatalog } from './types';

const STORAGE_KEY = 'khetraah_locale';
const DEVANAGARI_FONT_LINK_ID = 'kr-noto-devanagari-subset';
const DEVANAGARI_FONT_HREF =
  'https://fonts.googleapis.com/css2?family=Noto+Sans+Devanagari:wght@400;700&display=swap';

interface LocaleContextValue {
  locale: Locale;
  messages: MessageCatalog;
  setLocale: (next: Locale) => void;
  speakReadback: (text: string) => void;
  readbackNotice: string | null;
}

const LocaleContext = createContext<LocaleContextValue | null>(null);

function ensureDevanagariFontLoaded(): void {
  if (typeof document === 'undefined') return;
  if (document.getElementById(DEVANAGARI_FONT_LINK_ID)) return;
  const link = document.createElement('link');
  link.id = DEVANAGARI_FONT_LINK_ID;
  link.rel = 'stylesheet';
  link.href = DEVANAGARI_FONT_HREF;
  document.head.appendChild(link);
}

export function LocaleProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>('en');
  const [catalogMap, setCatalogMap] = useState<Partial<Record<Locale, MessageCatalog>>>({ en });
  const [readbackNotice, setReadbackNotice] = useState<string | null>(null);

  const loadCatalog = useCallback(async (target: Locale) => {
    if (target === 'en') return;
    if (target === 'hi') {
      const mod = await import('./hi');
      setCatalogMap((prev) => ({ ...prev, hi: mod.hi }));
    } else if (target === 'mr') {
      const mod = await import('./mr');
      setCatalogMap((prev) => ({ ...prev, mr: mod.mr }));
    }
  }, []);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved === 'en' || saved === 'hi' || saved === 'mr') {
        setLocaleState(saved);
        void loadCatalog(saved);
      }
    } catch {
      // Ignore storage access errors in restricted browsers.
    }
  }, [loadCatalog]);

  useEffect(() => {
    document.documentElement.lang = locale;
    if (locale === 'hi' || locale === 'mr') {
      ensureDevanagariFontLoaded();
    }
  }, [locale]);

  const setLocale = useCallback(
    (next: Locale) => {
      setLocaleState(next);
      document.documentElement.lang = next;
      if (next === 'hi' || next === 'mr') {
        ensureDevanagariFontLoaded();
      }
      void loadCatalog(next);
      try {
        window.localStorage.setItem(STORAGE_KEY, next);
      } catch {
        // Ignore storage errors.
      }
    },
    [loadCatalog],
  );

  // Explicit tap-only readback; NEVER auto-plays on load.
  const speakReadback = useCallback(
    (text: string) => {
      setReadbackNotice(text);
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
          const utterance = new SpeechSynthesisUtterance(text);
          utterance.lang = locale === 'mr' ? 'mr-IN' : locale === 'hi' ? 'hi-IN' : 'en-IN';
          window.speechSynthesis.speak(utterance);
        } catch {
          // Visual readback notice remains accessible even without TTS voice support.
        }
      }
    },
    [locale],
  );

  const messages = catalogMap[locale] ?? en;

  const value = useMemo<LocaleContextValue>(
    () => ({
      locale,
      messages,
      setLocale,
      speakReadback,
      readbackNotice,
    }),
    [locale, messages, setLocale, speakReadback, readbackNotice],
  );

  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export function useLocale(): LocaleContextValue {
  const ctx = useContext(LocaleContext);
  if (!ctx) {
    throw new Error('useLocale must be used inside LocaleProvider');
  }
  return ctx;
}

export function useReadback() {
  const { locale, speakReadback, readbackNotice } = useLocale();
  const readCritical = useCallback(
    (params: { label: string; amountPaise?: number; isoDate?: string; unitText?: string }) => {
      const text = buildCriticalReadback(locale, params);
      speakReadback(text);
      return text;
    },
    [locale, speakReadback],
  );
  return { readCritical, speakReadback, readbackNotice };
}
