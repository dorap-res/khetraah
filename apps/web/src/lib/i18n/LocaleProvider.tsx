"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import { ArrowClockwise } from "@phosphor-icons/react";
import {
  DEFAULT_LOCALE,
  type FarmerMessages,
  type SupportedLocale,
} from "./types";
import { revive } from "./messages";
import { apiFetch } from "@/lib/api";

interface Catalog {
  nativeLabel: string;
  messages: FarmerMessages;
  ui: Record<string, string>;
  listen: string;
  stop: string;
  lock: string;
}
interface Settings {
  tenant: string;
  enabled: boolean;
  provider: string;
  voice: boolean;
  // Operator switch for tap-to-listen with the device's own speech engine.
  device_voice?: boolean;
  vision: boolean;
  weather: boolean;
  demo: { code: string; name: string; role: "FARMER" | "OPS" }[];
  photos: {
    count: number;
    fileBytes: number;
    totalBytes: number;
    formats: string[];
  };
  locales: Record<SupportedLocale, Catalog>;
  ops: Record<string, string>;
  booking_consent: Omit<Settings["consent"], "recipient">;
  consent: {
    policy_version: string | null;
    ttl_days: number;
    purpose: string;
    recipient: string;
    field_scope: string[];
  };
}
interface LocaleContextValue extends Catalog {
  locale: SupportedLocale;
  setLocale: (next: SupportedLocale) => void;
  t: FarmerMessages;
  settings: Settings;
}
const LocaleContext = createContext<LocaleContextValue | null>(null);

function readLocale(): SupportedLocale {
  try {
    return (
      (sessionStorage.getItem("locale") as SupportedLocale) ?? DEFAULT_LOCALE
    );
  } catch {
    return DEFAULT_LOCALE;
  }
}

export function LocaleProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [locale, setLocale] = useState<SupportedLocale>(DEFAULT_LOCALE);
  const [settings, setSettings] = useState<Settings>();
  const [error, setError] = useState("");
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let active = true;
    async function load() {
      setError("");
      try {
        const res = await apiFetch("/api/v1/assistant/ui", {
          cache: "no-store",
        });
        if (!res.ok) throw new Error(res.statusText);
        const config: Settings = JSON.parse(await res.text(), revive);
        if (!active) return;
        const saved = readLocale();
        if (Object.hasOwn(config.locales, saved)) setLocale(saved);
        setSettings(config);
      } catch (e) {
        if (active) setError(String(e));
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [attempt]);
  useEffect(() => {
    if (!settings) return;
    document.documentElement.lang = locale;
    document.title =
      pathname === "/start"
        ? settings.tenant
        : `${settings.locales[locale].ui.brand} · ${settings.tenant}`;
    try {
      sessionStorage.setItem("locale", locale);
    } catch {
      /* Storage may be disabled on shared phones. */
    }
  }, [locale, settings, pathname]);
  if (!settings)
    return (
      <main className="boot" aria-busy={!error}>
        <div className="field-mark" />
        {error ? (
          <>
            <p role="alert">{error}</p>
            <button className="btn" onClick={() => retry(attempt + 1)}>
              <ArrowClockwise size={24} />
              Retry
            </button>
          </>
        ) : (
          <div className="skeleton-line" />
        )}
      </main>
    );
  const catalog = settings.locales[locale];
  return (
    <LocaleContext.Provider
      value={{ ...catalog, locale, setLocale, settings, t: catalog.messages }}
    >
      {children}
    </LocaleContext.Provider>
  );
}

export function useLocale() {
  const ctx = useContext(LocaleContext);
  if (!ctx) throw new Error("LocaleProvider is required");
  return ctx;
}
