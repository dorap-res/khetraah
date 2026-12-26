export type Locale = 'en' | 'hi' | 'mr';

export interface MessageCatalog {
  appName: string;
  tagline: string;
  skipToMain: string;
  sampleDataNotice: string;
  authBoundaryNotice: string;
  languageLabel: string;
  roleLabel: string;
  roleFarmer: string;
  rolePartner: string;
  roleOps: string;
  connectivityOnline: string;
  connectivityOffline: string;
  toggleOffline: string;
  toggleOnline: string;
  simulateBreakdown: string;
  resetScenario: string;

  // Navigation
  navStart: string;
  navHome: string;
  navPlan: string;
  navAssistant: string;
  navSupport: string;
  navProfile: string;
  navPartnerInbox: string;
  navPartnerCalendar: string;
  navPartnerIntake: string;
  navPartnerRecords: string;
  navOpsQueue: string;
  navOpsReview: string;
  navOpsVerification: string;
  navOpsAudit: string;

  // Onboarding (/start)
  startHeading: string;
  startSubheading: string;
  listenSample: string;
  listenSampleText: string;
  continueToHome: string;
  sharedPhoneNotice: string;

  // Home & Plan
  greeting: string;
  homeSubheading: string;
  plotLabel: string;
  seasonCropLabel: string;
  planSummaryTitle: string;
  estimatedLabel: string;
  committedLabel: string;
  actualPaidLabel: string;
  budgetLabel: string;
  estimateNotPayable: string;
  remainingEstimate: string;
  budgetProgressLabel: string;
  speakOrTypeCta: string;
  nextActionHeading: string;
  viewFullPlan: string;
  farmServicesHeading: string;
  serviceLabour: string;
  serviceMachine: string;
  serviceSoil: string;
  serviceSeed: string;
  serviceWarehouse: string;
  serviceFinance: string;
  workTimelineHeading: string;
  addWorkTask: string;

  // Risk & Offline Banners
  riskMachineCancelledTitle: string;
  riskMachineCancelledBody: string;
  riskAwaitingProviderTitle: string;
  riskAwaitingProviderBody: string;
  riskReviewReplacementCta: string;
  offlineBannerTitle: string;
  offlineBannerBody: string;
  offlineActionDisabled: string;

  // Status labels
  statusConfirmed: string;
  statusCancelledBreakdown: string;
  statusAwaitingProvider: string;
  statusCompleted: string;
  statusNeedsCorrection: string;
  statusReviewPending: string;
  statusApproved: string;
  statusSourceUnavailable: string;
  statusManualPending: string;
  statusInquiryOnly: string;
  statusIntakeRequested: string;
  statusIntakeAccepted: string;
  statusReceiptVerified: string;
  statusNotSubmitted: string;
  statusReferralDraft: string;

  // VoiceInput & TranscriptReview
  voiceHeading: string;
  voiceSubheading: string;
  voiceConsentLabel: string;
  voiceStartRecord: string;
  voiceStopRecord: string;
  voiceCancelRecord: string;
  voiceRecordingTimer: string;
  voiceTranscriptLabel: string;
  voiceTranscriptPlaceholder: string;
  voiceUseSampleTranscript: string;
  voiceUploadSubmit: string;
  voiceUploadRetry: string;
  voiceUploadSuccess: string;
  voiceUploadError: string;
  voiceTextFallbackNote: string;
  voiceReadbackButton: string;

  // Quotes, Terms, Consent
  quoteCompareHeading: string;
  quoteFeasibleLabel: string;
  quoteInfeasibleLabel: string;
  quotePriorEstimate: string;
  quoteNewEstimate: string;
  quoteDelta: string;
  quoteNewForecast: string;
  quoteExpiryLabel: string;
  quoteSelectAction: string;
  termsHeading: string;
  termsEquipment: string;
  termsTransport: string;
  termsServiceFee: string;
  termsEstimatedTotal: string;
  termsDisclaimer: string;
  consentHeading: string;
  consentCheckboxQuote: string;
  consentConfirmCta: string;
  consentCancelCta: string;

  // Evidence (Soil & Seed)
  evidenceHeading: string;
  evidenceScopeLabel: string;
  evidenceSourceLabel: string;
  evidenceDateLabel: string;
  soilMismatchAlertTitle: string;
  soilMismatchAlertBody: string;
  soilUnclearUnitAlert: string;
  soilConfirmPlotLabel: string;
  soilRequestReviewCta: string;
  seedDisclaimer: string;
  seedRequestManualCta: string;

  // Media Upload
  mediaUploadHeading: string;
  mediaUploadChooseFile: string;
  mediaUploadNote: string;
  mediaUploadRemove: string;
  mediaUploadRetry: string;

  // Meter / Attendance & Receipt
  meterHeading: string;
  meterDeclaredLabel: string;
  meterActualLabel: string;
  meterVarianceWarning: string;
  meterAcknowledgeCta: string;
  receiptHeading: string;
  receiptRepositoryLabel: string;
  receiptReferenceLabel: string;
  receiptUnverifiedDisclaimer: string;

  // Warehouse & Finance
  warehouseHeading: string;
  warehouseRequestIntakeCta: string;
  financeHeading: string;
  financeNoLenderNotice: string;
  financeConsentLabel: string;
  financeSaveDraftCta: string;

  // Support
  supportButtonLabel: string;
  supportHeading: string;
  supportIssueLabel: string;
  supportSubmitCta: string;
  supportTicketCreated: string;

  // Partner & Ops
  partnerInboxHeading: string;
  partnerAcceptJobCta: string;
  partnerCompleteJobCta: string;
  partnerAvailabilityHeading: string;
  partnerSlotColumn: string;
  partnerAssetColumn: string;
  partnerStatusColumn: string;
  opsQueueHeading: string;
  opsCaseColumn: string;
  opsRiskColumn: string;
  opsImpactColumn: string;
  opsActionColumn: string;
  opsReviewHeading: string;
  opsReviewReasonLabel: string;
  opsReviewSubmitCta: string;
  opsVerificationHeading: string;
  opsAuditHeading: string;
  opsAuditTimeColumn: string;
  opsAuditActorColumn: string;
  opsAuditEventColumn: string;
}
