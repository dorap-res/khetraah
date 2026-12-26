"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { enCatalog } from "./catalogs/en";
import { hiCatalog } from "./catalogs/hi";
import { mrCatalog } from "./catalogs/mr";
import type { Locale, TranslationCatalog, TranslationKey } from "./types";

export const CATALOGS: Record<Locale, TranslationCatalog> = {
  en: enCatalog,
  hi: hiCatalog,
  mr: mrCatalog,
};

interface I18nContextValue {
  locale: Locale;
  setLocale: (next: Locale) => void;
  t: (key: TranslationKey) => string;
  statusLabel: (status: string) => string;
  riskLabel: (risk: string) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

const DEVANAGARI_FONT_LINK_ID = "khetraah-devanagari-font";

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>("en");

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    if (typeof document !== "undefined") {
      document.documentElement.lang = next === "en" ? "en-IN" : next === "hi" ? "hi-IN" : "mr-IN";
    }
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem("khetraah_locale", next);
      } catch {
        // ignore storage quota errors
      }
    }
  }, []);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("khetraah_locale");
      if (saved === "en" || saved === "hi" || saved === "mr") {
        setLocaleState(saved);
        document.documentElement.lang = saved === "en" ? "en-IN" : saved === "hi" ? "hi-IN" : "mr-IN";
      }
    } catch {
      // ignore
    }
  }, []);

  // Lazy-load native Devanagari subset only when Hindi or Marathi is selected
  useEffect(() => {
    if ((locale === "hi" || locale === "mr") && typeof document !== "undefined") {
      if (!document.getElementById(DEVANAGARI_FONT_LINK_ID)) {
        const link = document.createElement("link");
        link.id = DEVANAGARI_FONT_LINK_ID;
        link.rel = "stylesheet";
        link.href =
          "https://fonts.googleapis.com/css2?family=Noto+Sans+Devanagari:wght@400;600;700&display=swap";
        document.head.appendChild(link);
      }
    }
  }, [locale]);

  const value = useMemo<I18nContextValue>(() => {
    const catalog = CATALOGS[locale];
    return {
      locale,
      setLocale,
      t: (key: TranslationKey) => catalog[key],
      statusLabel: (status: string) => {
        const key = `status.${status}` as TranslationKey;
        return catalog[key] ?? status;
      },
      riskLabel: (risk: string) => {
        const key = `risk.${risk}` as TranslationKey;
        return catalog[key] ?? risk;
      },
    };
  }, [locale, setLocale]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error("useI18n must be used within I18nProvider");
  }
  return ctx;
}
