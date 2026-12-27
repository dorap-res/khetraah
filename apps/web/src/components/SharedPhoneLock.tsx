"use client";
import { LockKey } from "@phosphor-icons/react";
import { useLocale } from "@/lib/i18n/LocaleProvider";
import { useSession } from "./SessionContext";

// On a shared device require a fresh invite session, not a public client-side PIN.
export function SharedPhoneLock() {
  const { lock, ui } = useLocale();
  const { signOut } = useSession();
  return (
    <button
      className="icon"
      title={`${lock} · ${ui.signOut}`}
      aria-label={lock}
      onClick={() => void signOut()}
    >
      <LockKey size={18} />
    </button>
  );
}
