"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function NavBar() {
  const pathname = usePathname();
  const links = [
    { href: "/", label: "Farmer Intake" },
    { href: "/ops", label: "FPO Ops Desk" },
    { href: "/telemetry", label: "Unit Economics" },
    { href: "/compliance", label: "Compliance Gates" },
  ];

  return (
    <header className="topbar">
      <div className="topbar-inner">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            K
          </div>
          <div>
            <div className="brand-title">KhetRaah</div>
            <div className="brand-sub">Harvest Ledger · Khed Cluster</div>
          </div>
        </div>
        <nav className="nav-links" aria-label="Primary navigation">
          {links.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={`nav-link${pathname === item.href ? " active" : ""}`}
            >
              {item.label}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}
