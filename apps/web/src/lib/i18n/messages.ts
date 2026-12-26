export type SupportedLocale = "en-IN" | "mr-IN" | "hi-IN";

export const SUPPORTED_LOCALES: ReadonlyArray<{
  code: SupportedLocale;
  shortCode: "en" | "hi" | "mr";
  nativeLabel: string;
}> = [
  { code: "en-IN", shortCode: "en", nativeLabel: "English" },
  { code: "hi-IN", shortCode: "hi", nativeLabel: "हिंदी" },
  { code: "mr-IN", shortCode: "mr", nativeLabel: "मराठी" },
];

export interface LocaleMessages {
  localeName: string;
  skipToMain: string;
  languageSelectorLabel: string;
  languageSwitched: string;
  header: {
    defaultBrand: string;
    domainLabel: string;
    publicStoreLabel: string;
    publicStoreEnabled: string;
    publicStoreDisabled: string;
    inviteOnlyPill: string;
    financeGatePill: string;
    lockButtonLocked: string;
    lockButtonUnlocked: string;
  };
  voice: {
    sectionLabel: string;
    listenLabel: string;
    stopLabel: string;
    plotLine: string;
    plotSubline: string;
    statusReadback: string;
    transcriptLabel: string;
    fallbackNote: string;
    speakingAnnouncement: string;
    stoppedAnnouncement: string;
    fallbackAnnouncement: string;
  };
  privacy: {
    cardTitle: string;
    cardDesc: string;
    toggleLabel: string;
    lockedAnnouncement: string;
    unlockedAnnouncement: string;
    maskedTitle: string;
    maskedFinanceDesc: string;
    maskedConsentDesc: string;
    maskedBookingDesc: string;
    unlockCta: string;
    stepUpTitle: string;
    stepUpDesc: string;
    pinLabel: string;
    pinPlaceholder: string;
    pinHint: string;
    pinError: string;
    unlockConfirm: string;
    cancel: string;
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
    retryBtn: string;
    crewsPending: string;
    noCrews: string;
  };
  labour: {
    bookHeading: string;
    signoffsStrong: string;
    signoffsBody: string;
    dpdpLegend: string;
    dpdpNotice: string;
    labourTerms: string;
    consentHelperChecked: string;
    consentHelperUnchecked: string;
    dpdpError: string;
    labourError: string;
    bothConsentError: string;
    workersLabel: string;
    bookCrewBtn: string;
    confirmBookingTitle: string;
    confirmBookingDesc: string;
    confirmBookingBtn: string;
    grievanceHeading: string;
    grievanceDesc: string;
    grievanceLabel: string;
    grievancePlaceholder: string;
    draftPreserved: string;
    submitGrievanceBtn: string;
    responseHeading: string;
    bookingSuccess: string;
    grievanceSuccess: string;
  };
  finance: {
    fallbackHeading: string;
    rbiBannerStrong: string;
    rbiBannerBody: string;
    checklistHeading: string;
    borrowerRightsHeading: string;
    verifyBlockedBtn: string;
    estimateHeading: string;
    hypotheticalStrong: string;
    hypotheticalBody: string;
    commodityLabel: string;
    declaredValueLabel: string;
    ltvLabel: string;
    receiptRefLabel: string;
    calcEstimateBtn: string;
    handoffBtn: string;
    outputHeading: string;
  };
  dataRights: {
    heading: string;
    exportBtn: string;
    deleteBtn: string;
    recordedConsentsHeading: string;
    noConsents: string;
    withdrawBtn: string;
    outputHeading: string;
    outputDesc: string;
    awaitingAction: string;
    emptyOutput: string;
  };
  ops: {
    retentionHeading: string;
    rawMediaLabel: string;
    draftsLabel: string;
    transcriptsLabel: string;
    saveRetentionBtn: string;
    legalHoldBtn: string;
    featureFlagsHeading: string;
    signoffsHeading: string;
    partnersHeading: string;
    revokePartnerBtn: string;
    auditHeading: string;
  };
  common: {
    cancel: string;
    confirm: string;
    processing: string;
  };
}

export const MESSAGES: Record<SupportedLocale, LocaleMessages> = {
  "en-IN": {
    localeName: "English",
    skipToMain: "Skip to main content",
    languageSelectorLabel: "Language selector",
    languageSwitched: "Language switched to English (en-IN).",
    header: {
      defaultBrand: "Khed FPO Pilot Desk",
      domainLabel: "Domain",
      publicStoreLabel: "Public Store Listing",
      publicStoreEnabled: "Enabled",
      publicStoreDisabled: "Disabled (Pending Trademark Clearance)",
      inviteOnlyPill: "INVITE-ONLY FPO PILOT",
      financeGatePill: "FINANCE GATE: NO_OUTBOUND_REFERRAL",
      lockButtonLocked: "Shared-phone locked",
      lockButtonUnlocked: "Shared-phone lock",
    },
    voice: {
      sectionLabel: "Active work status",
      listenLabel: "Listen",
      stopLabel: "Stop",
      plotLine: "East field · 2 acres",
      plotSubline: "Khed FPO Pilot · Non-lending work ready",
      statusReadback:
        "East field, two acres. Crew booking ready; live lending gate closed.",
      transcriptLabel: "Readable voice transcript",
      fallbackNote:
        "Device speech playback is unavailable; showing the readable status transcript.",
      speakingAnnouncement: "Reading localized work status aloud.",
      stoppedAnnouncement: "Voice readback stopped.",
      fallbackAnnouncement:
        "Speech playback unavailable on this device; readable transcript displayed.",
    },
    privacy: {
      cardTitle: "Shared-phone privacy",
      cardDesc:
        "Hide personal consents and finance details before handing this phone to someone else.",
      toggleLabel: "Shared-phone privacy lock",
      lockedAnnouncement:
        "Shared-phone lock active. Sensitive finance and consent details are masked.",
      unlockedAnnouncement:
        "Shared-phone session unlocked after step-up confirmation.",
      maskedTitle: "Hidden in shared-phone privacy mode",
      maskedFinanceDesc:
        "Finance estimates, receipt references, and handoff outputs are masked while shared-phone lock is on.",
      maskedConsentDesc:
        "Recorded DPDP consents, export reports, and deletion controls are masked while shared-phone lock is on.",
      maskedBookingDesc:
        "Booking response details and consent references are hidden while shared-phone lock is on.",
      unlockCta: "Unlock shared-phone session",
      stepUpTitle: "Step-up unlock required",
      stepUpDesc:
        "Confirm your 4-digit pilot PIN to reveal personal consents and finance details on this shared phone.",
      pinLabel: "4-digit pilot PIN",
      pinPlaceholder: "Enter 1234",
      pinHint: "Pilot verification PIN: 1234",
      pinError: "Incorrect PIN. Enter 1234 to unlock this pilot session.",
      unlockConfirm: "Unlock Session",
      cancel: "Cancel",
    },
    tabs: {
      ariaLabel: "Pilot Compliance Surfaces",
      labour: "1. Farm Work (Mazdoor Pilot)",
      finance: "2. Storage & Finance (Fallback)",
      privacy: "3. Privacy & Data Rights",
      ops: "4. Ops Compliance Control Plane",
    },
    offline: {
      banner:
        "Offline — submissions paused. Reconnect and retry before submitting.",
      retryBtn: "Retry connection",
      crewsPending: "Verified crews will load once connection returns.",
      noCrews: "No verified crews available yet.",
    },
    labour: {
      bookHeading: "Book Verified Mazdoor Crew",
      signoffsStrong: "Active Pilot Signoffs:",
      signoffsBody:
        "DPDP Notices (COUNSEL-DPDP-2026-01), Labour Terms (COUNSEL-LAB-2026-01), Sarvam AI & India Cloud DPAs archived.",
      dpdpLegend:
        "Required DPDP privacy and Mazdoor labour consent acknowledgements",
      dpdpNotice:
        "I have reviewed the counsel-approved DPDP privacy notice (minimal sharing, 30-day raw audio / 180-day transcript retention, withdrawable anytime).",
      labourTerms:
        "I acknowledge the Mazdoor labour platform terms: verified adult crews, lawful minimum wage protection, and zero continuous worker location surveillance.",
      consentHelperChecked:
        "Both notices reviewed. Review the booking details before confirming.",
      consentHelperUnchecked:
        "Check both boxes to review terms before booking.",
      dpdpError:
        "Please acknowledge the DPDP privacy notice before booking a crew.",
      labourError:
        "Please acknowledge the Mazdoor labour platform terms before booking a crew.",
      bothConsentError:
        "Please review and acknowledge both the DPDP privacy notice and Mazdoor labour terms before booking.",
      workersLabel: "Workers Requested",
      bookCrewBtn: "Grant Consent & Book Crew",
      confirmBookingTitle: "Confirm Consent & Crew Booking",
      confirmBookingDesc:
        "Review the booking and consent details below. Confirming will record your DPDP consent and dispatch the verified Mazdoor crew.",
      confirmBookingBtn: "Confirm & Book Crew",
      grievanceHeading: "Non-Retaliatory Worker / Service Grievance",
      grievanceDesc:
        "Farmers, workers, or FPO coordinators may submit safety, wage, or service complaints without retaliation or dispatch penalty.",
      grievanceLabel: "Grievance Details",
      grievancePlaceholder:
        "Describe any safety, wage, or service concern...",
      draftPreserved: "Draft preserved",
      submitGrievanceBtn: "Submit Protected Grievance",
      responseHeading: "Verified Rust Policy Response",
      bookingSuccess:
        "Crew booking dispatched under verified labour & DPDP controls.",
      grievanceSuccess:
        "Non-retaliatory grievance logged with anti-retaliation shield.",
    },
    finance: {
      fallbackHeading: "Credit Exploration — Truthful Fallback",
      rbiBannerStrong: "RBI Finance Gate Hard-Closed (NO_OUTBOUND_REFERRAL):",
      rbiBannerBody:
        "Live lender referrals (FIN-01 through FIN-07) are disabled until RBI counsel and regulated lender contracts are signed. No financial credentials are collected.",
      checklistHeading: "Educational Eligibility Checklist",
      borrowerRightsHeading: "Borrower Rights Notice",
      verifyBlockedBtn: "Verify FIN-04 Live Referral Blocked",
      estimateHeading: "Hypothetical Estimate & Manual Handoff",
      hypotheticalStrong: "Hypothetical Only:",
      hypotheticalBody:
        "Calculations below are educational illustrations, not an underwriting decision, lender offer, or loan approval.",
      commodityLabel: "Stored Commodity",
      declaredValueLabel: "Declared Produce Value (INR)",
      ltvLabel: "Illustrative LTV (%)",
      receiptRefLabel: "Warehouse Receipt Ref (Optional)",
      calcEstimateBtn: "Calculate Hypothetical Estimate",
      handoffBtn: "Generate NOT_SUBMITTED Handoff Receipt",
      outputHeading: "Finance Gate Output",
    },
    dataRights: {
      heading: "Consent Withdrawal & Data Rights (DPDP 2025)",
      exportBtn: "Export My Data",
      deleteBtn: "Request Deletion (Purge Eligible Media & Drafts)",
      recordedConsentsHeading: "Recorded Consents",
      noConsents:
        "No consents recorded yet. Book a crew in Tab 1 to create one.",
      withdrawBtn: "Withdraw Consent Immediately",
      outputHeading: "Deterministic Rights Execution Output",
      outputDesc:
        "Deletion propagates across object storage, search indexes, and caches while preserving disclosed statutory legal holds. External third-party erasure is never falsely promised.",
      awaitingAction: "AWAITING ACTION",
      emptyOutput:
        "Trigger a data export, consent withdrawal, or deletion request to inspect the audited report.",
    },
    ops: {
      retentionHeading: "DPDP Retention Policy & Legal Holds (No Redeploy)",
      rawMediaLabel: "Raw Media Retention (days)",
      draftsLabel: "Unverified Drafts Retention (days)",
      transcriptsLabel: "Transcripts Retention (days)",
      saveRetentionBtn: "Save Retention Policy",
      legalHoldBtn: "Place Dispute Legal Hold",
      featureFlagsHeading: "Region / Category / Channel Feature Flags",
      signoffsHeading: "Counsel Signoffs & Partner DPA Register",
      partnersHeading: "Vendor & Partner DPAs",
      revokePartnerBtn: "Revoke Partner Immediately",
      auditHeading: "Recent Compliance Audit Events",
    },
    common: {
      cancel: "Cancel",
      confirm: "Confirm",
      processing: "Processing...",
    },
  },
  "mr-IN": {
    localeName: "मराठी",
    skipToMain: "मुख्य मजकुराकडे जा",
    languageSelectorLabel: "भाषा निवडा",
    languageSwitched: "भाषा मराठी (mr-IN) मध्ये बदलली आहे.",
    header: {
      defaultBrand: "खेड FPO पायलट डेस्क",
      domainLabel: "डोमेन",
      publicStoreLabel: "पब्लिक स्टोअर लिस्टिंग",
      publicStoreEnabled: "सुरू",
      publicStoreDisabled: "बंद (ट्रेडमार्क मंजुरी प्रलंबित)",
      inviteOnlyPill: "आमंत्रण-आधारित FPO पायलट",
      financeGatePill: "कर्ज गेट: थेट संदर्भ बंद",
      lockButtonLocked: "सामायिक फोन लॉक सुरू",
      lockButtonUnlocked: "सामायिक फोन लॉक",
    },
    voice: {
      sectionLabel: "सक्रिय कामाची स्थिती",
      listenLabel: "ऐका (Listen)",
      stopLabel: "थांबा (Stop)",
      plotLine: "पूर्व शेत · २ एकर",
      plotSubline: "East field · 2 acres · काम सुरू आहे",
      statusReadback:
        "पूर्व शेत, दोन एकर. मजुरी नोंदणी तयार आहे; थेट कर्ज संदर्भ बंद आहे.",
      transcriptLabel: "वाचण्यायोग्य आवाज मजकूर",
      fallbackNote:
        "या फोनवर आवाज प्लेबॅक उपलब्ध नाही; खाली वाचण्यायोग्य मजकूर दिला आहे.",
      speakingAnnouncement: "मराठीत कामाची स्थिती वाचून दाखवली जात आहे.",
      stoppedAnnouncement: "आवाज वाचन थांबवले आहे.",
      fallbackAnnouncement:
        "या डिव्हाइसवर आवाज प्लेबॅक उपलब्ध नाही; मजकूर दाखवला आहे.",
    },
    privacy: {
      cardTitle: "सामायिक फोन गोपनीयता",
      cardDesc:
        "इतरांना फोन देताना आर्थिक आणि वैयक्तिक संमती माहिती लपवा.",
      toggleLabel: "सामायिक फोन गोपनीयता लॉक",
      lockedAnnouncement:
        "सामायिक फोन लॉक सुरू आहे. संवेदनशील आर्थिक आणि संमती तपशील लपवले आहेत.",
      unlockedAnnouncement:
        "पडताळणीनंतर सामायिक फोन सत्र अनलॉक झाले आहे.",
      maskedTitle: "सामायिक फोन गोपनीयता मोडमध्ये लपवलेले",
      maskedFinanceDesc:
        "सामायिक फोन लॉक सुरू असताना आर्थिक अंदाज, पावती क्रमांक आणि आउटपुट लपवले आहेत.",
      maskedConsentDesc:
        "सामायिक फोन लॉक सुरू असताना नोंदवलेल्या DPDP संमती, डेटा निर्यात आणि हटवण्याचे नियंत्रण लपवले आहे.",
      maskedBookingDesc:
        "सामायिक फोन लॉक सुरू असताना नोंदणी तपशील आणि संमती संदर्भ लपवले आहेत.",
      unlockCta: "सामायिक फोन सत्र अनलॉक करा",
      stepUpTitle: "अनलॉक करण्यासाठी पडताळणी आवश्यक",
      stepUpDesc:
        "या सामायिक फोनवरील वैयक्तिक संमती आणि आर्थिक तपशील पाहण्यासाठी तुमचा ४-अंकी पायलट पिन प्रविष्ट करा.",
      pinLabel: "४-अंकी पायलट पिन",
      pinPlaceholder: "1234 प्रविष्ट करा",
      pinHint: "पायलट पडताळणी पिन: 1234",
      pinError: "चुकीचा पिन. हे पायलट सत्र अनलॉक करण्यासाठी 1234 प्रविष्ट करा.",
      unlockConfirm: "सत्र अनलॉक करा",
      cancel: "रद्द करा",
    },
    tabs: {
      ariaLabel: "पायलट अनुपालन विभाग",
      labour: "१. शेतकाम (मजूर पायलट)",
      finance: "२. साठवणूक व वित्त (माहिती)",
      privacy: "३. गोपनीयता व डेटा हक्क",
      ops: "४. ऑप्स अनुपालन नियंत्रण",
    },
    offline: {
      banner:
        "ऑफलाइन — सबमिशन थांबवले आहेत. सबमिट करण्यापूर्वी पुन्हा कनेक्ट करा.",
      retryBtn: "पुन्हा कनेक्ट करा",
      crewsPending: "कनेक्शन परत आल्यावर प्रमाणित मजूर गट दिसतील.",
      noCrews: "अद्याप कोणतेही प्रमाणित मजूर गट उपलब्ध नाहीत.",
    },
    labour: {
      bookHeading: "प्रमाणित मजूर गट नोंदणी करा",
      signoffsStrong: "सक्रिय पायलट मंजुरी:",
      signoffsBody:
        "DPDP सूचना (COUNSEL-DPDP-2026-01), मजूर अटी (COUNSEL-LAB-2026-01), Sarvam AI आणि India Cloud DPA जतन केले आहेत.",
      dpdpLegend: "आवश्यक DPDP गोपनीयता आणि मजूर अटी संमती",
      dpdpNotice:
        "मी वकिलांनी मंजूर केलेली DPDP गोपनीयता सूचना वाचली आहे (किमान शेअरिंग, ३० दिवस कच्चा ऑडिओ / १८० दिवस मजकूर जतन, कधीही मागे घेता येईल).",
      labourTerms:
        "मी मजूर प्लॅटफॉर्म अटी स्वीकारतो: प्रमाणित प्रौढ मजूर गट, किमान वेतन संरक्षण आणि सतत लोकेशन ट्रॅकिंग नाही.",
      consentHelperChecked:
        "दोन्ही सूचना वाचल्या आहेत. निश्चित करण्यापूर्वी नोंदणी तपशील तपासा.",
      consentHelperUnchecked:
        "नोंदणी करण्यापूर्वी दोन्ही अटींवर खूण करा.",
      dpdpError: "मजूर गट नोंदणीपूर्वी कृपया DPDP गोपनीयता सूचना स्वीकारा.",
      labourError: "मजूर गट नोंदणीपूर्वी कृपया मजूर प्लॅटफॉर्म अटी स्वीकारा.",
      bothConsentError:
        "नोंदणीपूर्वी कृपया DPDP गोपनीयता सूचना आणि मजूर अटी दोन्ही स्वीकारा.",
      workersLabel: "आवश्यक मजूर संख्या",
      bookCrewBtn: "संमती द्या व मजूर गट नोंदणी करा",
      confirmBookingTitle: "संमती व मजूर नोंदणी निश्चित करा",
      confirmBookingDesc:
        "खालील नोंदणी आणि संमती तपशील तपासा. निश्चित केल्यावर तुमची DPDP संमती नोंदवली जाईल.",
      confirmBookingBtn: "निश्चित करा व नोंदणी करा",
      grievanceHeading: "मदत व तक्रार नोंद (सुरक्षित)",
      grievanceDesc:
        "शेतकरी, मजूर किंवा FPO समन्वयक सुरक्षितता, वेतन किंवा सेवेबाबत कोणत्याही भीतीशिवाय तक्रार नोंदवू शकतात.",
      grievanceLabel: "काय झाले? (तक्रार तपशील)",
      grievancePlaceholder: "सुरक्षितता, वेतन किंवा सेवेची समस्या येथे लिहा...",
      draftPreserved: "मसुदा जतन केला (Draft preserved)",
      submitGrievanceBtn: "सुरक्षित तक्रार नोंदवा",
      responseHeading: "प्रमाणित पॉलिसी प्रतिसाद",
      bookingSuccess:
        "प्रमाणित मजूर व DPDP नियंत्रणाखाली गट नोंदणी पूर्ण झाली.",
      grievanceSuccess:
        "सुरक्षित तक्रार संरक्षणासह नोंदवली गेली आहे.",
    },
    finance: {
      fallbackHeading: "कर्ज माहिती — सत्य स्थिती",
      rbiBannerStrong: "RBI वित्त गेट बंद आहे (NO_OUTBOUND_REFERRAL):",
      rbiBannerBody:
        "RBI मंजुरी आणि अधिकृत कर्ज करार होईपर्यंत थेट कर्ज संदर्भ बंद आहेत. कोणतीही बँक माहिती गोळा केली जात नाही.",
      checklistHeading: "शैक्षणिक पात्रता यादी",
      borrowerRightsHeading: "कर्जदार हक्क सूचना",
      verifyBlockedBtn: "FIN-04 थेट संदर्भ बंद असल्याचे तपासा",
      estimateHeading: "अंदाजित हिशोब व स्वतःची बँक पावती",
      hypotheticalStrong: "केवळ अंदाजासाठी:",
      hypotheticalBody:
        "खालील आकडे केवळ माहितीसाठी आहेत; ही कोणतीही कर्ज मंजुरी किंवा ऑफर नाही.",
      commodityLabel: "साठवलेले पीक",
      declaredValueLabel: "घोषित पीक मूल्य (INR)",
      ltvLabel: "अंदाजित LTV (%)",
      receiptRefLabel: "गोदाम पावती क्रमांक (पर्यायी)",
      calcEstimateBtn: "अंदाजित हिशोब काढा",
      handoffBtn: "NOT_SUBMITTED पावती तयार करा",
      outputHeading: "वित्त गेट निकाल",
    },
    dataRights: {
      heading: "संमती मागे घेणे व डेटा हक्क (DPDP 2025)",
      exportBtn: "माझा डेटा निर्यात करा",
      deleteBtn: "डेटा हटवण्याची विनंती करा",
      recordedConsentsHeading: "नोंदवलेल्या संमती",
      noConsents:
        "अद्याप कोणतीही संमती नोंदवलेली नाही. टॅब १ मध्ये नोंदणी करा.",
      withdrawBtn: "संमती तात्काळ मागे घ्या",
      outputHeading: "डेटा हक्क कार्यवाही निकाल",
      outputDesc:
        "कायदेशीर होल्ड वगळता पात्र ऑडिओ आणि मसुदे स्टोरेज, शोध आणि कॅशेमधून हटवले जातात.",
      awaitingAction: "कारवाई प्रलंबित",
      emptyOutput:
        "अहवाल पाहण्यासाठी डेटा निर्यात, संमती मागे घेणे किंवा हटवण्याची विनंती करा.",
    },
    ops: {
      retentionHeading: "DPDP जतन धोरण व कायदेशीर होल्ड",
      rawMediaLabel: "कच्चा मीडिया जतन कालावधी (दिवस)",
      draftsLabel: "अप्रमाणित मसुदे जतन (दिवस)",
      transcriptsLabel: "मजकूर जतन कालावधी (दिवस)",
      saveRetentionBtn: "जतन धोरण जतन करा",
      legalHoldBtn: "तंटा कायदेशीर होल्ड लावा",
      featureFlagsHeading: "विभाग / श्रेणी / चॅनेल फीचर फ्लॅग्स",
      signoffsHeading: "वकील मंजुरी व भागीदार DPA नोंद",
      partnersHeading: "भागीदार व विक्रेता DPA",
      revokePartnerBtn: "भागीदार तात्काळ रद्द करा",
      auditHeading: "अलीकडील अनुपालन ऑडिट नोंदी",
    },
    common: {
      cancel: "रद्द करा",
      confirm: "निश्चित करा",
      processing: "प्रक्रिया सुरू...",
    },
  },
  "hi-IN": {
    localeName: "हिंदी",
    skipToMain: "मुख्य सामग्री पर जाएं",
    languageSelectorLabel: "भाषा चुनें",
    languageSwitched: "भाषा हिंदी (hi-IN) में बदल दी गई है।",
    header: {
      defaultBrand: "खेड़ FPO पायलट डेस्क",
      domainLabel: "डोमेन",
      publicStoreLabel: "पब्लिक स्टोर लिस्टिंग",
      publicStoreEnabled: "सक्रिय",
      publicStoreDisabled: "बंद (ट्रेडमार्क स्वीकृति लंबित)",
      inviteOnlyPill: "आमंत्रण-आधारित FPO पायलट",
      financeGatePill: "वित्त गेट: सीधा ऋण संदर्भ बंद",
      lockButtonLocked: "साझा फोन लॉक सक्रिय",
      lockButtonUnlocked: "साझा फोन लॉक",
    },
    voice: {
      sectionLabel: "सक्रिय कार्य स्थिति",
      listenLabel: "सुनें (Listen)",
      stopLabel: "रोकें (Stop)",
      plotLine: "पूर्व खेत · 2 एकड़",
      plotSubline: "East field · 2 acres · काम जारी है",
      statusReadback:
        "पूर्व खेत, दो एकड़। मजदूरी बुकिंग तैयार है; सीधा ऋण संदर्भ बंद है।",
      transcriptLabel: "पढ़ने योग्य आवाज़ पाठ",
      fallbackNote:
        "इस डिवाइस पर आवाज़ प्लेबैक उपलब्ध नहीं है; नीचे लिखित स्थिति दिखाई गई है।",
      speakingAnnouncement: "हिंदी में कार्य स्थिति सुनाई जा रही है।",
      stoppedAnnouncement: "आवाज़ पढ़ना बंद कर दिया गया है।",
      fallbackAnnouncement:
        "आवाज़ प्लेबैक उपलब्ध नहीं है; पढ़ने योग्य पाठ दिखाया गया है।",
    },
    privacy: {
      cardTitle: "साझा फोन गोपनीयता",
      cardDesc:
        "किसी और को फोन देने से पहले व्यक्तिगत सहमति और वित्तीय विवरण छिपाएं।",
      toggleLabel: "साझा फोन गोपनीयता लॉक",
      lockedAnnouncement:
        "साझा फोन लॉक सक्रिय है। संवेदनशील वित्तीय और सहमति विवरण छिपा दिए गए हैं।",
      unlockedAnnouncement:
        "सत्यापन के बाद साझा फोन सत्र अनलॉक हो गया है।",
      maskedTitle: "साझा फोन गोपनीयता मोड में छिपा हुआ",
      maskedFinanceDesc:
        "साझा फोन लॉक चालू रहने पर वित्तीय अनुमान, रसीद संदर्भ और आउटपुट छिपे रहते हैं।",
      maskedConsentDesc:
        "साझा फोन लॉक चालू रहने पर दर्ज DPDP सहमति, डेटा निर्यात और हटाने के विकल्प छिपे रहते हैं।",
      maskedBookingDesc:
        "साझा फोन लॉक चालू रहने पर बुकिंग विवरण और सहमति संदर्भ छिपे रहते हैं।",
      unlockCta: "साझा फोन सत्र अनलॉक करें",
      stepUpTitle: "अनलॉक के लिए सत्यापन आवश्यक",
      stepUpDesc:
        "इस साझा फोन पर व्यक्तिगत सहमति और वित्तीय विवरण देखने के लिए अपना 4-अंकीय पायलट पिन दर्ज करें।",
      pinLabel: "4-अंकीय पायलट पिन",
      pinPlaceholder: "1234 दर्ज करें",
      pinHint: "पायलट सत्यापन पिन: 1234",
      pinError: "गलत पिन। इस पायलट सत्र को अनलॉक करने के लिए 1234 दर्ज करें।",
      unlockConfirm: "सत्र अनलॉक करें",
      cancel: "रद्द करें",
    },
    tabs: {
      ariaLabel: "पायलट अनुपालन अनुभाग",
      labour: "1. खेती कार्य (मजदूर पायलट)",
      finance: "2. भंडारण व वित्त (जानकारी)",
      privacy: "3. गोपनीयता व डेटा अधिकार",
      ops: "4. ऑप्स अनुपालन नियंत्रण",
    },
    offline: {
      banner:
        "ऑफ़लाइन — सबमिशन रुके हुए हैं। सबमिट करने से पहले पुनः कनेक्ट करें।",
      retryBtn: "पुनः कनेक्ट करें",
      crewsPending: "कनेक्शन लौटते ही सत्यापित मजदूर दल लोड होंगे।",
      noCrews: "अभी कोई सत्यापित मजदूर दल उपलब्ध नहीं है।",
    },
    labour: {
      bookHeading: "सत्यापित मजदूर दल बुक करें",
      signoffsStrong: "सक्रिय पायलट स्वीकृतियां:",
      signoffsBody:
        "DPDP सूचना (COUNSEL-DPDP-2026-01), मजदूरी शर्तें (COUNSEL-LAB-2026-01), Sarvam AI और India Cloud DPA सुरक्षित हैं।",
      dpdpLegend: "आवश्यक DPDP गोपनीयता और मजदूरी शर्तों की सहमति",
      dpdpNotice:
        "मैंने वकील-स्वीकृत DPDP गोपनीयता सूचना पढ़ ली है (न्यूनतम साझाकरण, 30 दिन ऑडियो / 180 दिन पाठ संरक्षण, कभी भी वापस ली जा सकती है)।",
      labourTerms:
        "मैं मजदूर प्लेटफ़ॉर्म शर्तें स्वीकार करता हूँ: सत्यापित वयस्क दल, न्यूनतम मजदूरी सुरक्षा और कोई निरंतर लोकेशन निगरानी नहीं।",
      consentHelperChecked:
        "दोनों सूचनाएं पढ़ ली गई हैं। पुष्टि से पहले बुकिंग विवरण जांचें।",
      consentHelperUnchecked:
        "बुकिंग से पहले दोनों बॉक्स पर टिक करें।",
      dpdpError: "दल बुक करने से पहले कृपया DPDP गोपनीयता सूचना स्वीकार करें।",
      labourError: "दल बुक करने से पहले कृपया मजदूर प्लेटफ़ॉर्म शर्तें स्वीकार करें।",
      bothConsentError:
        "बुकिंग से पहले कृपया DPDP गोपनीयता सूचना और मजदूर शर्तें दोनों स्वीकार करें।",
      workersLabel: "आवश्यक मजदूरों की संख्या",
      bookCrewBtn: "सहमति दें व दल बुक करें",
      confirmBookingTitle: "सहमति व दल बुकिंग की पुष्टि करें",
      confirmBookingDesc:
        "नीचे दिए गए बुकिंग और सहमति विवरण जांचें। पुष्टि करने पर आपकी DPDP सहमति दर्ज होगी।",
      confirmBookingBtn: "पुष्टि करें व बुक करें",
      grievanceHeading: "सुरक्षित मजदूर / सेवा शिकायत",
      grievanceDesc:
        "किसान, मजदूर या FPO समन्वयक बिना किसी डर या दंड के सुरक्षा, मजदूरी या सेवा की शिकायत दर्ज कर सकते हैं।",
      grievanceLabel: "क्या हुआ? (शिकायत विवरण)",
      grievancePlaceholder: "सुरक्षा, मजदूरी या सेवा की समस्या लिखें...",
      draftPreserved: "ड्राफ्ट सुरक्षित है (Draft preserved)",
      submitGrievanceBtn: "सुरक्षित शिकायत दर्ज करें",
      responseHeading: "सत्यापित पॉलिसी प्रतिक्रिया",
      bookingSuccess:
        "सत्यापित मजदूरी और DPDP नियंत्रण के साथ दल बुकिंग पूरी हुई।",
      grievanceSuccess:
        "सुरक्षा कवच के साथ शिकायत दर्ज कर दी गई है।",
    },
    finance: {
      fallbackHeading: "ऋण जानकारी — वास्तविक स्थिति",
      rbiBannerStrong: "RBI वित्त गेट बंद है (NO_OUTBOUND_REFERRAL):",
      rbiBannerBody:
        "RBI स्वीकृति और विनियमित ऋणदाता अनुबंध तक सीधे ऋण संदर्भ बंद हैं। कोई वित्तीय पासवर्ड या विवरण नहीं लिया जाता।",
      checklistHeading: "शैक्षिक पात्रता सूची",
      borrowerRightsHeading: "उधारकर्ता अधिकार सूचना",
      verifyBlockedBtn: "FIN-04 सीधा संदर्भ बंद जांचें",
      estimateHeading: "अनुमानित गणना व स्व-शाखा रसीद",
      hypotheticalStrong: "केवल अनुमान:",
      hypotheticalBody:
        "नीचे दी गई गणना केवल जानकारी के लिए है; यह कोई ऋण प्रस्ताव या स्वीकृति नहीं है।",
      commodityLabel: "संग्रहीत फसल",
      declaredValueLabel: "घोषित फसल मूल्य (INR)",
      ltvLabel: "अनुमानित LTV (%)",
      receiptRefLabel: "गोदाम रसीद संदर्भ (वैकल्पिक)",
      calcEstimateBtn: "अनुमानित गणना करें",
      handoffBtn: "NOT_SUBMITTED रसीद बनाएं",
      outputHeading: "वित्त गेट परिणाम",
    },
    dataRights: {
      heading: "सहमति वापसी व डेटा अधिकार (DPDP 2025)",
      exportBtn: "मेरा डेटा निर्यात करें",
      deleteBtn: "डेटा हटाने का अनुरोध करें",
      recordedConsentsHeading: "दर्ज की गई सहमतियां",
      noConsents:
        "अभी कोई सहमति दर्ज नहीं है। टैब 1 में दल बुक करें।",
      withdrawBtn: "सहमति तुरंत वापस लें",
      outputHeading: "डेटा अधिकार कार्यवाही परिणाम",
      outputDesc:
        "कानूनी होल्ड को छोड़कर पात्र ऑडियो और ड्राफ्ट स्टोरेज, सर्च और कैश से हटा दिए जाते हैं।",
      awaitingAction: "कार्रवाई प्रतीक्षित",
      emptyOutput:
        "रिपोर्ट देखने के लिए डेटा निर्यात, सहमति वापसी या हटाने का अनुरोध करें।",
    },
    ops: {
      retentionHeading: "DPDP संरक्षण नीति व कानूनी होल्ड",
      rawMediaLabel: "कच्चा मीडिया संरक्षण (दिन)",
      draftsLabel: "असत्यापित ड्राफ्ट संरक्षण (दिन)",
      transcriptsLabel: "पाठ संरक्षण (दिन)",
      saveRetentionBtn: "संरक्षण नीति सहेजें",
      legalHoldBtn: "विवाद कानूनी होल्ड लगाएं",
      featureFlagsHeading: "क्षेत्र / श्रेणी / चैनल फीचर फ्लैग्स",
      signoffsHeading: "वकील स्वीकृतियां व भागीदार DPA रजिस्टर",
      partnersHeading: "विक्रेता व भागीदार DPA",
      revokePartnerBtn: "भागीदार तुरंत रद्द करें",
      auditHeading: "हाल की अनुपालन ऑडिट घटनाएं",
    },
    common: {
      cancel: "रद्द करें",
      confirm: "पुष्टि करें",
      processing: "प्रक्रिया जारी...",
    },
  },
};
