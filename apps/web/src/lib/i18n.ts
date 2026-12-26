export type LocaleCode = "en-IN" | "mr-IN" | "hi-IN";

export const LOCALE_LABELS: Record<LocaleCode, string> = {
  "en-IN": "English",
  "mr-IN": "मराठी",
  "hi-IN": "हिन्दी",
};

export const COPY: Record<
  LocaleCode,
  {
    heroTitle: string;
    heroSub: string;
    formTitle: string;
    formBadge: string;
    plotLabel: string;
    serviceLabel: string;
    machinery: string;
    labour: string;
    operationLabel: string;
    quantityLabel: string;
    paymentLabel: string;
    cashOption: string;
    pspOption: string;
    submitForm: string;
    voiceTitle: string;
    voiceSub: string;
    tapSpeak: string;
    uploadSoil: string;
    uploadSeed: string;
    askFpo: string;
    settlementTitle: string;
    ackFarmer: string;
    ackProvider: string;
  }
> = {
  "en-IN": {
    heroTitle: "Book farm work in 4 taps — zero AI cost",
    heroSub:
      "Deterministic form-first intake routes directly to Rust. Voice & FPO help stay one tap away.",
    formTitle: "Tap-first work request",
    formBadge: "Direct Rust · 0 AI calls",
    plotLabel: "1. Select plot",
    serviceLabel: "2. Select service",
    machinery: "Machinery (Yantra)",
    labour: "Farm labour (Mazdoor)",
    operationLabel: "3. Operation & quantity",
    quantityLabel: "Quantity (hours or worker-days)",
    paymentLabel: "4. Settlement method",
    cashOption: "Dual-confirmed cash (₹0 PSP fee)",
    pspOption: "Contracted PSP checkout (₹9 fee)",
    submitForm: "Create deterministic work order",
    voiceTitle: "Need voice, photo, or human help? (CH-02)",
    voiceSub:
      "AI, Sarvam STT/TTS, and Document AI OCR run ONLY when you explicitly tap below, with a strict per-session cost cap.",
    tapSpeak: "Tap to Speak (Marathi / Hindi)",
    uploadSoil: "Upload Soil Health Card (OCR)",
    uploadSeed: "Upload Seed Pack (OCR)",
    askFpo: "Ask FPO Field Associate (Saathi Desk)",
    settlementTitle: "Dual-acknowledged cash settlement",
    ackFarmer: "Farmer confirms cash paid",
    ackProvider: "Provider confirms cash received",
  },
  "mr-IN": {
    heroTitle: "४ टॅपमध्ये शेती काम बुक करा — AI खर्च शून्य",
    heroSub:
      "थेट फॉर्मद्वारे Rust API वर बुकिंग. आवाज किंवा FPO मदतीसाठी खालील बटण दाबा.",
    formTitle: "थेट काम मागणी फॉर्म",
    formBadge: "थेट Rust · ० AI कॉल",
    plotLabel: "१. शेत निवडा",
    serviceLabel: "२. सेवा निवडा",
    machinery: "यंत्र भाडे (Yantra)",
    labour: "शेतमजूर (Mazdoor)",
    operationLabel: "३. काम आणि प्रमाण",
    quantityLabel: "प्रमाण (तास किंवा मजूर-दिवस)",
    paymentLabel: "४. पेमेंट पद्धत",
    cashOption: "दुहेरी रोख खात्री (₹० PSP शुल्क)",
    pspOption: "PSP डिजिटल पेमेंट (₹९ शुल्क)",
    submitForm: "थेट कामाची नोंद करा",
    voiceTitle: "आवाज, फोटो किंवा FPO मदत हवी आहे का? (CH-02)",
    voiceSub:
      "तुम्ही बटण दाबल्यावरच Sarvam आवाज किंवा OCR सुरू होईल. सत्र खर्च मर्यादा लागू आहे.",
    tapSpeak: "बोलण्यासाठी दाबा (मराठी / हिन्दी)",
    uploadSoil: "माती आरोग्य पत्रिका अपलोड (OCR)",
    uploadSeed: "बियाणे पाकीट अपलोड (OCR)",
    askFpo: "FPO सहाय्यकाची मदत घ्या (साथी डेस्क)",
    settlementTitle: "दुहेरी खात्रीशीर रोख व्यवहार",
    ackFarmer: "शेतकरी रोख पेमेंट खात्री",
    ackProvider: "सेवा देणारा रोख प्राप्ती खात्री",
  },
  "hi-IN": {
    heroTitle: "4 टैप में खेती काम बुक करें — AI खर्च शून्य",
    heroSub:
      "सीधा फॉर्म Rust API पर जाता है। आवाज़ या FPO सहायता एक टैप पर उपलब्ध है।",
    formTitle: "सीधा काम अनुरोध फॉर्म",
    formBadge: "सीधा Rust · 0 AI कॉल",
    plotLabel: "1. खेत चुनें",
    serviceLabel: "2. सेवा चुनें",
    machinery: "मशीन किराया (Yantra)",
    labour: "खेती मजदूर (Mazdoor)",
    operationLabel: "3. काम और मात्रा",
    quantityLabel: "मात्रा (घंटे या मजदूर-दिन)",
    paymentLabel: "4. भुगतान का तरीका",
    cashOption: "दोहरी नकद पुष्टि (₹0 PSP शुल्क)",
    pspOption: "PSP डिजिटल भुगतान (₹9 शुल्क)",
    submitForm: "सीधा काम ऑर्डर बनाएं",
    voiceTitle: "आवाज़, फोटो या FPO मदद चाहिए? (CH-02)",
    voiceSub:
      "Sarvam आवाज़ या OCR केवल आपके टैप करने पर चलता है, सत्र खर्च सीमा के साथ।",
    tapSpeak: "बोलने के लिए दबाएं (मराठी / हिन्दी)",
    uploadSoil: "मृदा स्वास्थ्य कार्ड अपलोड (OCR)",
    uploadSeed: "बीज पैकेट अपलोड (OCR)",
    askFpo: "FPO फील्ड एसोसिएट से मदद लें",
    settlementTitle: "दोहरी पुष्टि वाला नकद निपटान",
    ackFarmer: "किसान नकद भुगतान पुष्टि",
    ackProvider: "प्रदाता नकद प्राप्ति पुष्टि",
  },
};

export function formatPaiseToInr(paise: number): string {
  const neg = paise < 0;
  const abs = Math.abs(Math.trunc(paise));
  const rupees = Math.floor(abs / 100);
  const rem = abs % 100;
  const formattedRupees = rupees.toLocaleString("en-IN");
  const sign = neg ? "-" : "";
  return rem === 0
    ? `${sign}₹${formattedRupees}`
    : `${sign}₹${formattedRupees}.${String(rem).padStart(2, "0")}`;
}

export function formatPercentX100(val: number): string {
  return `${(val / 100).toFixed(2)}%`;
}
