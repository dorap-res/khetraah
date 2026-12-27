"use client";
import { useLocale } from "@/lib/i18n/LocaleProvider";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { apiFetch } from "@/lib/api";
import type { SessionIdentity, SessionResponse } from "@/lib/session";

interface SessionContextValue {
  session: SessionIdentity | null;
  loading: boolean;
  signOut: () => Promise<void>;
}

const SessionContext = createContext<SessionContextValue>({
  session: null,
  loading: true,
  signOut: async () => {},
});

export function SessionProvider({
  initialSession = null,
  children,
}: {
  initialSession?: SessionIdentity | null;
  children: ReactNode;
}) {
  const [session, setSession] = useState<SessionIdentity | null>(
    initialSession,
  );
  const [loading, setLoading] = useState(initialSession === null);

  useEffect(() => {
    if (initialSession !== null) {
      return;
    }
    let active = true;
    async function fetchSession() {
      try {
        const res = await apiFetch("/api/v1/auth/session");
        if (!active) return;
        if (res.ok) {
          const data = (await res.json()) as SessionResponse;
          setSession(data.session ?? null);
        } else {
          setSession(null);
        }
      } catch {
        if (active) setSession(null);
      } finally {
        if (active) setLoading(false);
      }
    }
    void fetchSession();
    return () => {
      active = false;
    };
  }, [initialSession]);

  const [locked, setLocked] = useState(false);
  const [failed, setFailed] = useState(false);
  const signOut = useCallback(async () => {
    setLocked(true);
    setFailed(false);
    try {
      const result = await apiFetch("/api/v1/auth/session", {
        method: "DELETE",
      });
      if (!result.ok && result.status !== 401) throw new Error();
      window.location.replace("/start");
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    if (!session) return;
    const expiry = Date.parse(session.expires_at);
    const timeout = window.setTimeout(
      () => window.location.replace("/start?reason=auth_required"),
      Math.max(0, expiry - Date.now()),
    );
    return () => window.clearTimeout(timeout);
  }, [session]);
  const { t, lock } = useLocale();
  if (locked)
    return (
      <main className="boot">
        <div className="field-mark" />
        <h1>{lock}</h1>
        {failed && (
          <>
            <p role="alert">{t.offline.connectionError}</p>
            <button className="btn" onClick={() => void signOut()}>
              {t.offline.retryButton}
            </button>
          </>
        )}
      </main>
    );

  return (
    <SessionContext.Provider value={{ session, loading, signOut }}>
      {children}
    </SessionContext.Provider>
  );
}

export function useSession(): SessionContextValue {
  return useContext(SessionContext);
}
