"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { PilotShell } from "@/components/PilotShell";
import { useSession } from "@/components/SessionContext";

const FARMER_NAV_ITEMS = [
  { href: "/home", label: "Farm Work" },
  { href: "/finance", label: "Storage & Finance" },
  { href: "/privacy", label: "Privacy & Data" },
] as const;

export function FarmerShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { session, signOut } = useSession();

  const identityLabel = session
    ? `${session.display_name} · ${session.location}`
    : "Khed Pilot Farmer";

  return (
    <PilotShell
      header={
        <div className="topbar-row">
          <div>
            <h1 className="brand-title">Khed FPO Farmer Desk</h1>
            <div className="brand-meta">Khed Pilot · Verified Farm Services</div>
          </div>
          <div className="session-controls">
            <span className="session-badge" data-testid="farmer-session-badge">
              {identityLabel}
            </span>
            <button
              type="button"
              className="btn-signout"
              onClick={() => void signOut()}
            >
              Sign out
            </button>
          </div>
        </div>
      }
      aboveMain={
        <nav className="route-nav" aria-label="Farmer Desk Sections">
          {FARMER_NAV_ITEMS.map((item) => {
            const isActive =
              pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={isActive ? "page" : undefined}
                className={`route-nav-link ${isActive ? "active" : ""}`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      }
    >
      {children}
    </PilotShell>
  );
}
