export type Locale = "en" | "hi" | "mr";

export const SUPPORTED_LOCALES: readonly Locale[] = ["en", "hi", "mr"] as const;

export interface TranslationCatalog {
  // Brand & common
  "app.name": string;
  "app.tagline": string;
  "app.sandboxBadge": string;
  "app.authBoundaryNote": string;
  "common.loading": string;
  "common.retry": string;
  "common.cancel": string;
  "common.save": string;
  "common.submit": string;
  "common.back": string;
  "common.openDetail": string;
  "common.logout": string;
  "common.logoutCleared": string;
  "common.language": string;
  "common.readbackTitle": string;
  "common.readbackNote": string;

  // Roles & navigation
  "role.farmer": string;
  "role.partner": string;
  "role.ops": string;
  "nav.farmer.start": string;
  "nav.farmer.home": string;
  "nav.farmer.plan": string;
  "nav.farmer.assistant": string;
  "nav.farmer.support": string;
  "nav.farmer.profile": string;
  "nav.partner.inbox": string;
  "nav.partner.calendar": string;
  "nav.partner.fleet": string;
  "nav.partner.crew": string;
  "nav.partner.intake": string;
  "nav.partner.records": string;
  "nav.ops.queue": string;
  "nav.ops.case": string;
  "nav.ops.verification": string;
  "nav.ops.review": string;
  "nav.ops.disputes": string;
  "nav.ops.reconciliation": string;
  "nav.ops.audit": string;
  "nav.ops.settings": string;

  // Status badges
  "status.CONFIRMED": string;
  "status.CANCELLED": string;
  "status.AWAITING_PROVIDER": string;
  "status.COMPLETED": string;
  "status.OFFERED": string;
  "status.INFEASIBLE": string;
  "status.NEEDS_CORRECTION": string;
  "status.REVIEW_PENDING": string;
  "status.APPROVED": string;
  "status.SOURCE_UNAVAILABLE": string;
  "status.MANUAL_PENDING": string;
  "status.INQUIRY_ONLY": string;
  "status.NO_OUTBOUND_REFERRAL": string;
  "status.AVAILABLE": string;
  "status.HELD": string;
  "status.MAINTENANCE": string;
  "status.OPEN": string;
  "status.REVIEW_REQUIRED": string;
  "status.WAITING_PARTY": string;
  "status.NEEDS_MORE_EVIDENCE": string;
  "status.REJECTED": string;

  // Risk overlays
  "risk.NONE": string;
  "risk.SUPPLY_RISK": string;
  "risk.PREDECESSOR_RISK": string;
  "risk.SOURCE_UNCERTAIN": string;
  "risk.DEADLINE_RISK": string;

  // Plan & Home
  "home.greeting": string;
  "home.subtitle": string;
  "home.speakOrType": string;
  "home.servicesTitle": string;
  "plan.title": string;
  "plan.subtitle": string;
  "plan.estimated": string;
  "plan.committed": string;
  "plan.actualPaid": string;
  "plan.budget": string;
  "plan.estimateDisclaimer": string;
  "plan.individualConfirmRule": string;
  "plan.confirmThisTask": string;
  "plan.taskConfirmed": string;
  "plot.selectorLabel": string;

  // Quotes, Terms, Consent, Provider Response
  "quote.title": string;
  "quote.compareTitle": string;
  "quote.priceEstimateNote": string;
  "quote.priceFixedNote": string;
  "quote.deltaLabel": string;
  "quote.totalLabel": string;
  "quote.expiresLabel": string;
  "quote.confirmButton": string;
  "quote.saveOfflineDraft": string;
  "quote.staleWarningTitle": string;
  "quote.staleWarningBody": string;
  "terms.title": string;
  "terms.versionLabel": string;
  "terms.hashLabel": string;
  "consent.title": string;
  "consent.checkboxLabel": string;
  "consent.requiredError": string;
  "provider.awaitingLabel": string;
  "provider.confirmedLabel": string;
  "provider.notConfirmedNote": string;

  // Offline & Outbox (CH-04)
  "offline.bannerTitle": string;
  "offline.bannerBody": string;
  "offline.notSentBadge": string;
  "offline.staleBadge": string;
  "offline.retryButton": string;
  "offline.reviewRefreshedButton": string;
  "offline.toggleSimulate": string;
  "offline.toggleRestore": string;
  "offline.pendingDraftsTitle": string;

  // Voice & Transcript
  "voice.title": string;
  "voice.micConsentTitle": string;
  "voice.micConsentBody": string;
  "voice.grantMicConsent": string;
  "voice.startRecording": string;
  "voice.stopRecording": string;
  "voice.cancelRecording": string;
  "voice.timerLabel": string;
  "voice.transcriptLabel": string;
  "voice.uploadProgress": string;
  "voice.uploadRetry": string;
  "voice.fallbackNotice": string;
  "voice.useSampleTranscript": string;
  "voice.proposalOnlyNote": string;

  // Evidence, Receipts, Meter/Attendance, Media
  "evidence.sourceLabel": string;
  "evidence.observedLabel": string;
  "evidence.scopeLabel": string;
  "receipt.title": string;
  "receipt.referenceLabel": string;
  "receipt.statusLabel": string;
  "receipt.notIssuedNote": string;
  "receipt.noPlatformFunds": string;
  "meter.title": string;
  "meter.estimatedLabel": string;
  "meter.actualLabel": string;
  "meter.twoPartyRule": string;
  "media.title": string;
  "media.quarantineNote": string;
  "media.selectFile": string;

  // Support, Partner, Ops
  "support.buttonLabel": string;
  "support.title": string;
  "support.subjectLabel": string;
  "support.summaryLabel": string;
  "partner.inboxTitle": string;
  "partner.acceptJob": string;
  "partner.availabilityTitle": string;
  "partner.markAvailable": string;
  "partner.markMaintenance": string;
  "ops.queueTitle": string;
  "ops.reviewFormTitle": string;
  "ops.decisionLabel": string;
  "ops.reasonLabel": string;
  "ops.recordDecision": string;
  "ops.verificationTitle": string;
  "ops.auditTitle": string;

  // Errors
  "error.network": string;
  "error.staleQuote": string;
  "error.unauthorized": string;
  "error.validation": string;
}

export type TranslationKey = keyof TranslationCatalog;
