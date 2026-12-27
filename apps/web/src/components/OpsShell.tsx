"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { handleRouteKey } from "./routeKeys";
import { PilotShell } from "@/components/PilotShell";
import { useSession } from "@/components/SessionContext";

const OPS_NAV_ITEMS = [
  { href: "/ops/compliance", label: "Compliance Control Plane" },
  { href: "/ops/audit", label: "Audit Log" },
] as const;

export function OpsShell({ children }: { children: ReactNode }) {
  const [expanded, setExpanded] = useState(false);
  const pathname = usePathname();
  const { session, signOut } = useSession();

  const officerLabel = session
    ? `${session.display_name} · ${session.role}`
    : "Operations Staff";

  return (
    <PilotShell
      header={
        <div className="topbar-layout">
          <div className="topbar-header-row">
            <h1 className="brand-title">Khed FPO Operations Desk</h1>
            <button type="button" id="pilot-details-toggle" className="topbar-details-toggle"
              aria-expanded={expanded} aria-controls="pilot-details-panel"
              onClick={() => setExpanded(!expanded)}>Details</button>
          </div>
          <div id="pilot-details-panel" className={`topbar-details-panel${expanded ? "" : " topbar-details-panel--collapsed"}`}>
            <div className="brand-meta">
              Compliance Control Plane · Role-Gated Staff Workspace
            </div>
            <div className="session-controls">
            <span className="session-badge" data-testid="ops-session-badge">
              {officerLabel}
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
        <nav className="route-nav" onKeyDown={handleRouteKey} aria-label="Operations Desk Sections">
          {OPS_NAV_ITEMS.map((item) => {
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
