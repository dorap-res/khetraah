"use client";
import type { ReactNode } from "react";
import {
  ChatsCircle,
  ShieldCheck,
  UsersThree,
  Wallet,
} from "@phosphor-icons/react";
import { useLocale } from "@/lib/i18n/LocaleProvider";
import { PilotShell } from "./PilotShell";

export function FarmerShell({ children }: { children: ReactNode }) {
  const { t, ui } = useLocale();
  return (
    <PilotShell
      items={[
        { href: "/home", label: ui.chat, icon: <ChatsCircle /> },
        { href: "/work", label: t.tabs.labour, icon: <UsersThree /> },
        { href: "/finance", label: t.tabs.finance, icon: <Wallet /> },
        { href: "/privacy", label: t.tabs.privacy, icon: <ShieldCheck /> },
      ]}
    >
      {children}
    </PilotShell>
  );
}
