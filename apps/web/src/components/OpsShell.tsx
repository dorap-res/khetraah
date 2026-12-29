"use client";
import type { ReactNode } from "react";
import {
  Scroll,
  ShieldCheck,
  UsersThree,
  PlugsConnected,
} from "@phosphor-icons/react";
import { useLocale } from "@/lib/i18n/LocaleProvider";
import { PilotShell } from "./PilotShell";

export function OpsShell({ children }: { children: ReactNode }) {
  const {
    settings: { ops },
  } = useLocale();
  return (
    <PilotShell
      items={[
        {
          href: "/ops/compliance",
          label: ops.compliance,
          icon: <ShieldCheck />,
        },
        { href: "/ops/crews", label: ops.crewDesk, icon: <UsersThree /> },
        {
          href: "/ops/integrations",
          label: ops.integrations,
          icon: <PlugsConnected />,
        },
        { href: "/ops/audit", label: ops.audit, icon: <Scroll /> },
      ]}
    >
      {children}
    </PilotShell>
  );
}
