"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { I18nProvider } from "@/lib/i18n";
import { apiClient } from "@/lib/api/client";
import {
  clearAllDraftsOnLogout,
  listActiveDrafts,
  type OutboxDraft,
} from "@/lib/offline/outbox";

interface AppSessionContextValue {
  isOffline: boolean;
  simulatedOffline: boolean;
  toggleSimulatedOffline: () => void;
  drafts: OutboxDraft[];
  refreshDrafts: () => Promise<void>;
  logoutMessage: string | null;
  handleLogout: () => Promise<void>;
}

const AppSessionContext = createContext<AppSessionContextValue | null>(null);

function SessionProviderInner({ children }: { children: React.ReactNode }) {
  const [browserOffline, setBrowserOffline] = useState(false);
  const [simulatedOffline, setSimulatedOffline] = useState(false);
  const [drafts, setDrafts] = useState<OutboxDraft[]>([]);
  const [logoutMessage, setLogoutMessage] = useState<string | null>(null);

  const refreshDrafts = useCallback(async () => {
    try {
      const items = await listActiveDrafts();
      setDrafts(items);
    } catch {
      setDrafts([]);
    }
  }, []);

  useEffect(() => {
    if (typeof navigator !== "undefined") {
      setBrowserOffline(!navigator.onLine);
    }
    const onOffline = () => setBrowserOffline(true);
    const onOnline = () => setBrowserOffline(false);
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);

    void refreshDrafts();

    // Register public-static-only Service Worker
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // SW registration failure should never block core app usage
      });
    }

    return () => {
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
    };
  }, [refreshDrafts]);

  const toggleSimulatedOffline = useCallback(() => {
    setSimulatedOffline((prev) => !prev);
  }, []);

  const handleLogout = useCallback(async () => {
    try {
      await apiClient.logout();
    } catch {
      // still clear local drafts even if network is unreachable
    }
    try {
      await clearAllDraftsOnLogout();
    } catch {
      // ignore if IndexedDB is unavailable
    }
    setDrafts([]);
    setLogoutMessage("LOGGED_OUT");
  }, []);

  const value = useMemo<AppSessionContextValue>(
    () => ({
      isOffline: browserOffline || simulatedOffline,
      simulatedOffline,
      toggleSimulatedOffline,
      drafts,
      refreshDrafts,
      logoutMessage,
      handleLogout,
    }),
    [browserOffline, simulatedOffline, toggleSimulatedOffline, drafts, refreshDrafts, logoutMessage, handleLogout]
  );

  return (
    <AppSessionContext.Provider value={value}>
      {children}
    </AppSessionContext.Provider>
  );
}

export function AppProviders({ children }: { children: React.ReactNode }) {
  return (
    <I18nProvider>
      <SessionProviderInner>{children}</SessionProviderInner>
    </I18nProvider>
  );
}

export function useAppSession(): AppSessionContextValue {
  const ctx = useContext(AppSessionContext);
  if (!ctx) {
    throw new Error("useAppSession must be used within AppProviders");
  }
  return ctx;
}
