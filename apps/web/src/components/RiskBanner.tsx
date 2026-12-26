"use client";

import React from "react";
import Link from "next/link";

interface RiskBannerProps {
  title: string;
  detail: string;
  severity?: "warn" | "error" | "info";
  actionLabel?: string;
  actionHref?: string;
}

export function RiskBanner({
  title,
  detail,
  severity = "warn",
  actionLabel,
  actionHref,
}: RiskBannerProps) {
  const cls =
    severity === "error"
      ? "banner banner-error"
      : severity === "info"
        ? "banner banner-info"
        : "banner";

  return (
    <div className={cls} role="alert">
      <strong>{title}</strong>
      <p>{detail}</p>
      {actionLabel && actionHref && (
        <div className="btn-row" style={{ marginTop: "4px" }}>
          <Link href={actionHref} className="btn">
            {actionLabel}
          </Link>
        </div>
      )}
    </div>
  );
}
