"use client";

export type TrustBannerTone = "warning" | "danger" | "ok";

export interface TrustBannerProps {
  tone: TrustBannerTone;
  title?: string;
  message: string;
  compact?: boolean;
  role?: "status" | "alert";
}

export function TrustBanner({
  tone,
  title,
  message,
  compact = false,
  role,
}: TrustBannerProps) {
  const toneClass =
    tone === "danger"
      ? "banner-danger"
      : tone === "ok"
      ? "banner-ok"
      : "banner-warning";
  const resolvedRole = role ?? (tone === "danger" ? "alert" : "status");

  return (
    <div
      className={`banner ${toneClass} trust-banner${compact ? " trust-banner-compact" : ""}`}
      role={resolvedRole}
      aria-live={resolvedRole === "alert" ? "assertive" : "polite"}
    >
      <svg
        aria-hidden="true"
        className="trust-banner-icon"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        viewBox="0 0 24 24"
      >
        {tone === "ok" ? (
          <path
            d="M5 13l4 4L19 7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : (
          <path
            d="M12 9v2m0 4h.01M10.29 3.86l-7.5 13A1 1 0 003.65 18.5h16.7a1 1 0 00.86-1.64l-7.5-13a1 1 0 00-1.72 0z"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
      </svg>
      <div className="trust-banner-body">
        {title && <strong>{title} </strong>}
        <span>{message}</span>
      </div>
    </div>
  );
}
