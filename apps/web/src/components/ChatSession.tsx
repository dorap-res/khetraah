"use client";

import {
  createContext,
  useContext,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { SupportedLocale } from "@/lib/i18n";

export type CrewReceipt = {
  id: string;
  status: string;
  day: string;
  crew: string;
  count: number;
  total: number;
  crewId?: string;
};
// `protected` mirrors the API's anti_retaliation_protected flag. A report without it failed.
export type ReportReceipt = {
  id: string;
  status: string;
  summary: string;
  protected: boolean;
};
// A local clarification the app asked for. Answers patch the draft deterministically.
export type Ask = "count" | "day" | "report";
// "ask" forwards the farmer's own words (Message.forward) to the model on request.
export type NextStep =
  "status" | "plan" | "weather" | "report" | "ask" | "privacy" | "finance";
export type Message = {
  role: "user" | "assistant";
  content: string;
  locale: SupportedLocale;
  images?: File[];
  // Local activity, including private receipts, must never become model history.
  local?: boolean;
  // Report text stays out of titles, history labels and readback on a shared phone.
  sensitive?: boolean;
  chooseRequest?: boolean;
  receipt?: CrewReceipt;
  report?: ReportReceipt;
  ask?: Ask;
  next?: NextStep[];
  forward?: string;
  // Advisory replies proposed by the model. Tapping one only asks the model again.
  suggestions?: string[];
  // The farmer dictated this turn, so the answer is also spoken.
  voice?: boolean;
};
// `voice` marks a spoken task: it lasts through chip taps and ends on a typed turn.
export interface CrewDraft {
  count?: number;
  day?: string;
  crewId?: string;
  voice?: boolean;
  // Booking retry identity and an unconfirmed outcome survive remounts (language switch),
  // so a retry reuses the same keys and closing never claims "nothing was sent".
  attempt?: { signature: string; consent: string; dispatch: string };
  uncertain?: boolean;
}
export interface ReportDraft {
  summary: string;
  crewId?: string;
  voice?: boolean;
  // Retry identity survives remounts, so an uncertain submit is never recorded twice.
  attempt?: string;
  uncertain?: boolean;
}
interface Thread {
  id: number;
  messages: Message[];
  draft: string;
  voice: boolean;
  images: File[];
  plan?: CrewDraft;
  report?: ReportDraft;
}
interface Chats {
  current: Thread;
  recent: Thread[];
  select: (id: number) => void;
  create: () => void;
  remove: () => void;
  update: (patch: Partial<Omit<Thread, "id">>) => void;
  muted: boolean;
  setMuted: (value: boolean) => void;
  consent: string;
  setConsent: (id: string) => void;
}
const Context = createContext<Chats | null>(null);
const blank = (id: number): Thread => ({
  id,
  messages: [],
  draft: "",
  images: [],
  voice: false,
});

// Only the signed-in farmer layout owns history. Never write shared-phone text to storage.
export function ChatSession({ children }: { children: ReactNode }) {
  const sequence = useRef(1);
  const [threads, setThreads] = useState<Thread[]>([blank(0)]);
  const [id, select] = useState(0);
  const [muted, setMuted] = useState(false);
  const [consent, setConsent] = useState("");
  const current = threads.find((thread) => thread.id === id)!;
  function create() {
    const next = blank(sequence.current++);
    setThreads((all) => [
      next,
      ...all.filter(
        (thread) =>
          thread.messages.length || thread.images.length || thread.draft,
      ),
    ]);
    select(next.id);
  }
  function remove() {
    const next = threads.filter((thread) => thread.id !== id);
    if (!next.length) next.push(blank(sequence.current++));
    setThreads(next);
    select(next[0].id);
  }
  function update(patch: Partial<Omit<Thread, "id">>) {
    setThreads((all) =>
      all.map((thread) =>
        thread.id === id ? { ...thread, ...patch } : thread,
      ),
    );
  }
  const recent = threads.filter(
    (thread) =>
      thread.messages.length > 0 || thread.images.length || thread.draft.trim(),
  );
  return (
    <Context.Provider
      value={{
        current,
        recent,
        select,
        create,
        remove,
        update,
        consent,
        setConsent,
        muted,
        setMuted,
      }}
    >
      {children}
    </Context.Provider>
  );
}
export const useChats = () => useContext(Context);
