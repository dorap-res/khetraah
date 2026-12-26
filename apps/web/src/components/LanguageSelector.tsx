"use client";

import {
  SUPPORTED_LOCALES,
  type SupportedLocale,
} from "@/lib/i18n/messages";

export interface LanguageSelectorProps {
  locale: SupportedLocale;
  ariaLabel: string;
  onChange: (next: SupportedLocale) => void;
}

export function LanguageSelector({
  locale,
  ariaLabel,
  onChange,
}: LanguageSelectorProps) {
  return (
    <nav className="lang-bar-wrap" aria-label={ariaLabel}>
      <div className="lang-bar" role="group" aria-label={ariaLabel}>
        {SUPPORTED_LOCALES.map((item) => {
          const isActive = locale === item.code;
          return (
            <button
              key={item.code}
              type="button"
              data-locale={item.code}
              aria-pressed={isActive}
              className={`lang-btn ${isActive ? "active" : ""}`}
              onClick={() => onChange(item.code)}
            >
              {item.nativeLabel}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
