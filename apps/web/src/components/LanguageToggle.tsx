"use client";
import { useLocale } from "@/lib/i18n/LocaleProvider";
import type { SupportedLocale } from "@/lib/i18n";

export function LanguageToggle() {
  const { settings, locale, setLocale, t } = useLocale();
  return (
    <div
      className="languages"
      role="group"
      aria-label={t.header.languageSwitcherLabel}
      data-testid="language-switcher"
    >
      {Object.entries(settings.locales).map(([code, item]) => (
        <button
          key={code}
          type="button"
          data-locale={code}
          lang={code}
          aria-pressed={code === locale}
          onClick={() => setLocale(code as SupportedLocale)}
        >
          {item.nativeLabel}
        </button>
      ))}
    </div>
  );
}
