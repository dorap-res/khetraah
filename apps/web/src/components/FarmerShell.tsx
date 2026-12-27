"use client";

import { useLocale } from "@/lib/i18n/LocaleProvider";
import { LanguageToggle } from "./LanguageToggle";
import { ACCESSIBILITY } from "@/lib/i18n/accessibility";
import { VoiceReadbackBar } from "./VoiceReadbackBar";
import { HeaderLockButton, PrivacyMaskedPanel, SharedPhonePrivacyCard, StepUpUnlockDialog } from "./SharedPhoneLock";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { handleRouteKey } from "./routeKeys";
import { PilotShell } from "@/components/PilotShell";
import { useSession } from "@/components/SessionContext";

export function FarmerShell({ children }: { children: ReactNode }) {
  const [expanded, setExpanded] = useState(false);
  const { locale, setLocale, t } = useLocale();
  const copy = ACCESSIBILITY[locale];
  const [isPrivacyLocked, setIsPrivacyLocked] = useState(false);
  const [unlockDialogOpen, setUnlockDialogOpen] = useState(false);
  const [unlockTriggerEl, setUnlockTriggerEl] = useState<HTMLElement | null>(null);
  const [announcement, announceStatus] = useState("");
  function handleTogglePrivacyLock(triggerEl: HTMLElement | null) {
    if (!isPrivacyLocked) {
      setIsPrivacyLocked(true);
      announceStatus(copy.privacy.lockedAnnouncement);
      return;
    }
    setUnlockTriggerEl(triggerEl);
    setUnlockDialogOpen(true);
  }

  function handleStepUpUnlocked() {
    setUnlockDialogOpen(false);
    setIsPrivacyLocked(false);
    announceStatus(copy.privacy.unlockedAnnouncement);
  }


  const items = [
    { href: "/home", label: t.tabs.labour },
    { href: "/finance", label: t.tabs.finance },
    { href: "/privacy", label: t.tabs.privacy },
  ];
  const pathname = usePathname();
  const { session, signOut } = useSession();

  const identityLabel = session
    ? `${session.display_name} · ${session.location}`
    : "Khed Pilot Farmer";

  return (
    <PilotShell skipLinkText={t.skipToMain}
      header={
        <div className="topbar-layout">
          <div className="topbar-header-row">
            <h1 className="brand-title">{locale === "en-IN" ? "Khed FPO Farmer Desk" : t.header.defaultTitle}</h1>
            <button type="button" id="pilot-details-toggle" className="topbar-details-toggle"
              aria-expanded={expanded} aria-controls="pilot-details-panel"
              onClick={() => setExpanded(!expanded)}>Details</button>
          </div>
          <div id="pilot-details-panel" className={`topbar-details-panel${expanded ? "" : " topbar-details-panel--collapsed"}`}>
            <div className="brand-meta">{t.header.subtitle}</div>
            <LanguageToggle locale={locale} onChange={(next) => { setLocale(next); announceStatus(ACCESSIBILITY[next].languageSwitched); }} ariaLabel={t.header.languageSwitcherLabel} />
            <HeaderLockButton
              locked={isPrivacyLocked}
              lockedLabel={copy.header.lockButtonLocked}
              unlockedLabel={copy.header.lockButtonUnlocked}
              onToggle={handleTogglePrivacyLock}
            />
            <div className="session-controls">
            <span className="session-badge" data-testid="farmer-session-badge">
              {isPrivacyLocked ? copy.privacy.maskedTitle : identityLabel}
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
          {items.map((item) => {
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
      <span className="sr-only" aria-live="polite">{announcement}</span>
      {isPrivacyLocked ? (
        <PrivacyMaskedPanel title={copy.privacy.maskedTitle}
          description={pathname === "/finance" ? copy.privacy.maskedFinanceDesc : pathname === "/privacy" ? copy.privacy.maskedConsentDesc : copy.privacy.maskedBookingDesc}
          unlockLabel={copy.privacy.unlockCta} onRequestUnlock={handleTogglePrivacyLock} />
      ) : children}
      <VoiceReadbackBar
            locale={locale}
            sectionLabel={copy.voice.sectionLabel}
            listenLabel={copy.voice.listenLabel}
            stopLabel={copy.voice.stopLabel}
            plotLine={copy.voice.plotLine}
            plotSubline={copy.voice.plotSubline}
            readbackText={copy.voice.statusReadback}
            transcriptLabel={copy.voice.transcriptLabel}
            fallbackNote={copy.voice.fallbackNote}
            speakingAnnouncement={copy.voice.speakingAnnouncement}
            stoppedAnnouncement={copy.voice.stoppedAnnouncement}
            fallbackAnnouncement={copy.voice.fallbackAnnouncement}
            onAnnounce={announceStatus}
          />
      <SharedPhonePrivacyCard
        locked={isPrivacyLocked}
        title={copy.privacy.cardTitle}
        description={copy.privacy.cardDesc}
        toggleLabel={copy.privacy.toggleLabel}
        onToggle={handleTogglePrivacyLock}
      />
      <StepUpUnlockDialog
        open={unlockDialogOpen}
        title={copy.privacy.stepUpTitle}
        description={copy.privacy.stepUpDesc}
        pinLabel={copy.privacy.pinLabel}
        pinPlaceholder={copy.privacy.pinPlaceholder}
        pinHint={copy.privacy.pinHint}
        pinErrorText={copy.privacy.pinError}
        confirmLabel={copy.privacy.unlockConfirm}
        cancelLabel={copy.privacy.cancel}
        returnFocusTo={unlockTriggerEl}
        onUnlock={handleStepUpUnlocked}
        onCancel={() => setUnlockDialogOpen(false)}
      />
    </PilotShell>
  );
}
