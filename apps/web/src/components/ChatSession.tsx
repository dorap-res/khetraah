"use client";

import {
  createContext,
  useContext,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { SupportedLocale } from "@/lib/i18n";

export type Message = {
  role: "user" | "assistant";
  content: string;
  locale: SupportedLocale;
};
interface Thread {
  id: number;
  messages: Message[];
  draft: string;
}
interface Chats {
  current: Thread;
  recent: Thread[];
  select: (id: number) => void;
  create: () => void;
  remove: () => void;
  update: (patch: Partial<Pick<Thread, "messages" | "draft">>) => void;
  consent: string;
  setConsent: (id: string) => void;
}
const Context = createContext<Chats | null>(null);
const blank = (id: number): Thread => ({ id, messages: [], draft: "" });

// Only the signed-in farmer layout owns history. Never write shared-phone text to storage.
export function ChatSession({ children }: { children: ReactNode }) {
  const sequence = useRef(1);
  const [threads, setThreads] = useState<Thread[]>([blank(0)]);
  const [id, select] = useState(0);
  const [consent, setConsent] = useState("");
  const current = threads.find((thread) => thread.id === id)!;
  function create() {
    const next = blank(sequence.current++);
    setThreads((all) => [
      next,
      ...all.filter((thread) => thread.messages.length || thread.draft),
    ]);
    select(next.id);
  }
  function remove() {
    const next = threads.filter((thread) => thread.id !== id);
    if (!next.length) next.push(blank(sequence.current++));
    setThreads(next);
    select(next[0].id);
  }
  function update(patch: Partial<Pick<Thread, "messages" | "draft">>) {
    setThreads((all) =>
      all.map((thread) =>
        thread.id === id ? { ...thread, ...patch } : thread,
      ),
    );
  }
  const recent = threads.filter(
    (thread) => thread.messages.length > 0 || thread.draft.trim(),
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
      }}
    >
      {children}
    </Context.Provider>
  );
}
export const useChats = () => useContext(Context);
