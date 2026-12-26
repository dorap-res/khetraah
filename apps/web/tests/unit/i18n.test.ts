import { describe, expect, it } from "vitest";
import { enCatalog } from "@/lib/i18n/catalogs/en";
import { hiCatalog } from "@/lib/i18n/catalogs/hi";
import { mrCatalog } from "@/lib/i18n/catalogs/mr";
import { formatPaise, formatSignedDeltaPaise } from "@/lib/format/money";

describe("Localization catalogs (en, hi, mr)", () => {
  const enKeys = Object.keys(enCatalog).sort();
  const hiKeys = Object.keys(hiCatalog).sort();
  const mrKeys = Object.keys(mrCatalog).sort();

  it("has 100% key parity across English, Hindi, and Marathi with zero missing keys", () => {
    expect(hiKeys).toEqual(enKeys);
    expect(mrKeys).toEqual(enKeys);
    expect(enKeys.length).toBeGreaterThan(80);
  });

  it("contains non-empty reviewed translations for every key", () => {
    for (const key of enKeys) {
      const k = key as keyof typeof enCatalog;
      expect(enCatalog[k].trim().length).toBeGreaterThan(0);
      expect(hiCatalog[k].trim().length).toBeGreaterThan(0);
      expect(mrCatalog[k].trim().length).toBeGreaterThan(0);
    }
  });

  it("uses Devanagari script in Hindi and Marathi catalogs for farmer-facing labels, consent, and receipts", () => {
    const devanagari = /[\u0900-\u097F]/;
    const criticalKeys: Array<keyof typeof enCatalog> = [
      "home.greeting",
      "consent.checkboxLabel",
      "offline.bannerTitle",
      "receipt.title",
      "error.staleQuote",
      "status.AWAITING_PROVIDER",
    ];
    for (const key of criticalKeys) {
      expect(hiCatalog[key]).toMatch(devanagari);
      expect(mrCatalog[key]).toMatch(devanagari);
    }
  });

  it("formats integer paise accurately without floating-point drift", () => {
    expect(formatPaise(464000, "en")).toBe("₹4,640");
    expect(formatPaise(494000, "en")).toBe("₹4,940");
    expect(formatPaise(270050, "en")).toBe("₹2,700.50");
    expect(formatSignedDeltaPaise(30000, "en")).toBe("+₹300");
    expect(formatSignedDeltaPaise(-15000, "en")).toBe("-₹150");
  });
});
