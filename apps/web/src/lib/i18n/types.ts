export type SupportedLocale = "en-IN" | "mr-IN" | "hi-IN";

export const DEFAULT_LOCALE: SupportedLocale = "en-IN";

export interface LocaleOption {
  code: SupportedLocale;
  nativeLabel: string;
}

export const LOCALE_OPTIONS: readonly LocaleOption[] = [
  { code: "en-IN", nativeLabel: "English" },
  { code: "mr-IN", nativeLabel: "मराठी" },
  { code: "hi-IN", nativeLabel: "हिंदी" },
] as const;

export interface FarmerMessages {
  skipToMain: string;
  header: {
    defaultTitle: string;
    subtitle: string;
    languageSwitcherLabel: string;
  };
  tabs: {
    ariaLabel: string;
    labour: string;
    finance: string;
    privacy: string;
    ops: string;
  };
  offline: {
    banner: string;
    retryButton: string;
    connectionError: string;
    draftNotSent: string;
  };
  dialog: {
    cancel: string;
    processing: string;
  };
  labour: {
    bookCardTitle: string;
    consentLegend: string;
    dpdpCheckbox: string;
    labourCheckboxWithWage: (wagePerDay: string) => string;
    labourCheckboxFallback: string;
    consentHelperChecked: string;
    consentHelperUnchecked: string;
    quoteSummaryTitle: string;
    quoteSummaryBody: (workers: number, totalWage: string) => string;
    workersLabel: string;
    noCrewsOffline: string;
    noCrewsEmpty: string;
    crewMeta: (region: string, capacity: number, perWorker: string, total: string) => string;
    bookButton: string;
    checkBoxesHelper: string;
    confirmBookingTitle: string;
    confirmBookingDesc: string;
    confirmBookingAction: string;
    bookingSentBanner: (crewName: string) => string;
    bookingFailed: string;
    consentFailed: string;
    grievanceCardTitle: string;
    grievanceCardDesc: string;
    grievanceLabel: string;
    grievancePlaceholder: string;
    grievanceRequired: string;
    offlineIssue: string;
    reloadCrews: string;
    workerLimit: (capacity: number) => string;
    grievanceSubmit: string;
    grievanceSentBanner: string;
    grievanceFailed: string;
    receiptSectionTitle: string;
    grievanceReceiptTitle: string;
    receiptLabels: {
      status: string;
      crew: string;
      workersAndWage: string;
      workersAndWageValue: (workers: number, perWorker: string) => string;
      estimatedTotal: string;
      privacy: string;
      privacyValue: string;
      grievanceRef: string;
      protection: string;
      protectionValue: string;
      summary: string;
      offlineNote: string;
    };
  };
  finance: {
    fallbackTitle: string;
    fallbackNoticeTitle: string;
    fallbackNoticeBody: string;
    checklistHeading: string;
    rightsHeading: string;
    checkLoanStatusButton: string;
    estimateCardTitle: string;
    estimateNoticeTitle: string;
    estimateNoticeBody: string;
    commodityLabel: string;
    declaredValueLabel: string;
    ltvLabel: string;
    receiptRefLabel: string;
    calculateButton: string;
    handoffButton: string;
    outputHeading: string;
    estimateSuccessBanner: (commodity: string) => string;
    estimateFailed: string;
    handoffSuccessBanner: string;
    handoffFailed: string;
    loanBlockedBanner: string;
    loanCheckedBanner: string;
    cards: {
      estimateTitle: string;
      estimateSubtitle: string;
      commodity: string;
      declaredValue: string;
      indicativePrincipal: string;
      indicativeInterest: string;
      indicativeTotal: string;
      tenure: string;
      tenureDays: (days: number) => string;
      offerType: string;
      offerTypeEstimate: string;
      offerTypeLive: string;
      handoffTitle: string;
      handoffSubtitle: string;
      handoffRef: string;
      warehouseReceipt: string;
      notProvided: string;
      loanSubmitted: string;
      yes: string;
      no: string;
      loanStatusTitle: string;
      loanStatusBlockedSubtitle: string;
      loanStatusOutcomeLabel: string;
      loanStatusBlockedValue: string;
      loanStatusNextStepLabel: string;
      loanStatusNextStepValue: string;
    };
  };
  privacy: {
    cardTitle: string;
    retentionSummary: (mediaDays: number, draftsDays: number, transcriptsDays: number) => string;
    exportButton: string;
    deleteButton: string;
    activePermissionsHeading: string;
    noPermissionsYet: string;
    statusLabel: string;
    withdrawButton: string;
    outputHeading: string;
    outputDesc: string;
    emptyOutputTitle: string;
    emptyOutputMessage: string;
    confirmWithdrawTitle: string;
    confirmWithdrawDesc: string;
    confirmWithdrawAction: string;
    confirmDeleteTitle: string;
    confirmDeleteDesc: string;
    confirmDeleteAction: string;
    detailPurpose: string;
    detailSharedWith: string;
    detailScope: string;
    detailScopeValue: string;
    detailRetention: string;
    exportSuccessBanner: string;
    exportFailed: string;
    withdrawSuccessBanner: string;
    withdrawFailed: string;
    deleteSuccessBanner: string;
    deleteFailed: string;
    cards: {
      exportTitle: string;
      exportSubtitle: string;
      withdrawalTitle: string;
      withdrawalSubtitle: string;
      deletionTitle: string;
      deletionSubtitle: string;
      referenceId: string;
      sharedWith: string;
      futureSharing: string;
      futureSharingStopped: string;
      futureSharingActive: string;
      recordedPermissions: string;
      savedItems: string;
      itemsRemoved: string;
      legalHoldsPreserved: string;
      legalHoldNote: string;
    };
  };
  statuses: Record<string, string>;
  purposes: Record<string, string>;
}
