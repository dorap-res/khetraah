"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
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
  const router = useRouter();
  const [session, setSession] = useState<SessionIdentity | null>(initialSession);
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

  const signOut = useCallback(async () => {
    try {
      await apiFetch("/api/v1/auth/session", { method: "DELETE" });
    } catch {
      // Best-effort cookie clear; redirect to /start regardless
    }
    setSession(null);
    router.push("/start");
    router.refresh();
  }, [router]);

  return (
    <SessionContext.Provider value={{ session, loading, signOut }}>
      {children}
    </SessionContext.Provider>
  );
}

export function useSession(): SessionContextValue {
  return useContext(SessionContext);
}
