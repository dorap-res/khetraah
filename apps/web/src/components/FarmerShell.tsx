"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { handleRouteKey } from "./routeKeys";
import { PilotShell } from "@/components/PilotShell";
import { useSession } from "@/components/SessionContext";

const FARMER_NAV_ITEMS = [
  { href: "/home", label: "Farm Work" },
  { href: "/finance", label: "Storage & Finance" },
  { href: "/privacy", label: "Privacy & Data" },
] as const;

export function FarmerShell({ children }: { children: ReactNode }) {
  const [expanded, setExpanded] = useState(false);
  const pathname = usePathname();
  const { session, signOut } = useSession();

  const identityLabel = session
    ? `${session.display_name} · ${session.location}`
    : "Khed Pilot Farmer";

  return (
    <PilotShell
      header={
        <div className="topbar-layout">
          <div className="topbar-header-row">
            <h1 className="brand-title">Khed FPO Farmer Desk</h1>
            <button type="button" id="pilot-details-toggle" className="topbar-details-toggle"
              aria-expanded={expanded} aria-controls="pilot-details-panel"
              onClick={() => setExpanded(!expanded)}>Details</button>
          </div>
          <div id="pilot-details-panel" className={`topbar-details-panel${expanded ? "" : " topbar-details-panel--collapsed"}`}>
            <div className="brand-meta">Khed Pilot · Verified Farm Services</div>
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
        </div>
      }
      aboveMain={
        <nav className="route-nav" onKeyDown={handleRouteKey} aria-label="Farmer Desk Sections">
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
