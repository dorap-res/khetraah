"use client";

import { LOCALE_OPTIONS, type SupportedLocale } from "@/lib/i18n";

export interface LanguageToggleProps {
  locale: SupportedLocale;
  onChange: (next: SupportedLocale) => void;
  ariaLabel: string;
}

export function LanguageToggle({
  locale,
  onChange,
  ariaLabel,
}: LanguageToggleProps) {
  return (
    <div
      className="lang-toggle"
      role="group"
      aria-label={ariaLabel}
      data-testid="language-switcher"
    >
      {LOCALE_OPTIONS.map((option) => {
        const active = option.code === locale;
        return (
          <button
            key={option.code}
            data-locale={option.code}
            type="button"
            className={`lang-toggle-btn ${active ? "active" : ""}`}
            aria-pressed={active}
            lang={option.code}
            onClick={() => onChange(option.code)}
          >
            {option.nativeLabel}
          </button>
        );
      })}
    </div>
  );
}
