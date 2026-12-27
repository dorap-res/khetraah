import type { SupportedLocale } from "./types";

export const ACCESSIBILITY = {
  "en-IN": {
    languageSwitched: "Language switched to English (en-IN).",
    header: {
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
  },
  "mr-IN": {
    languageSwitched: "भाषा मराठी (mr-IN) मध्ये बदलली आहे.",
    header: {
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
  },
  "hi-IN": {
    languageSwitched: "भाषा हिंदी (hi-IN) में बदल दी गई है।",
    header: {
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
  },
} satisfies Record<SupportedLocale, object>;
