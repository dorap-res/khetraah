"use client";

import type { ReactNode } from "react";

export interface PilotShellProps {
  header: ReactNode;
  aboveMain?: ReactNode;
  children: ReactNode;
  skipLinkText?: string;
  mainId?: string;
}

export function PilotShell({
  header,
  aboveMain,
  children,
  skipLinkText = "Skip to main content",
  mainId = "main-content",
}: PilotShellProps) {
  function handleSkipToMain() {
    const mainEl = document.getElementById(mainId);
    if (mainEl) {
      mainEl.focus();
    }
  }

  return (
    <div className="shell">
      <a
        href={`#${mainId}`}
        className="skip-link"
        onClick={handleSkipToMain}
      >
        {skipLinkText}
      </a>
      <header className="topbar">{header}</header>
      {aboveMain}
      <main id={mainId} tabIndex={-1}>
        {children}
      </main>
    </div>
  );
}
