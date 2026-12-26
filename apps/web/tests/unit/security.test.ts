import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { isPublicStaticCacheable, isResponseCacheable } from "@/lib/security/sw-policy";
import { isApprovedExternalUrl, validateDeepLink } from "@/lib/security/deeplink";

describe("Service Worker public-static-only security policy", () => {
  it("allows caching only public static assets", () => {
    expect(isPublicStaticCacheable("https://khetraah.local/_next/static/chunks/app.js", "GET")).toBe(true);
    expect(isPublicStaticCacheable("https://khetraah.local/icons/icon-192.svg", "GET")).toBe(true);
    expect(isPublicStaticCacheable("https://khetraah.local/manifest.webmanifest", "GET")).toBe(true);
  });

  it("blocks /api/, /media/, signed URLs, POST requests, and auth headers", () => {
    expect(isPublicStaticCacheable("https://khetraah.local/api/v1/plans/plan_demo_001", "GET")).toBe(false);
    expect(isPublicStaticCacheable("https://khetraah.local/media/soil_card.jpg", "GET")).toBe(false);
    expect(
      isPublicStaticCacheable(
        "https://khetraah.local/_next/static/file.png?X-Amz-Signature=deadbeef",
        "GET"
      )
    ).toBe(false);
    expect(
      isPublicStaticCacheable("https://khetraah.local/_next/static/app.js", "GET", {
        Authorization: "Bearer secret",
      })
    ).toBe(false);
    expect(isPublicStaticCacheable("https://khetraah.local/_next/static/app.js", "POST")).toBe(false);
    expect(isResponseCacheable("private, no-store")).toBe(false);
    expect(isResponseCacheable("public, max-age=31536000, immutable")).toBe(true);
  });

  it("public/sw.js enforces /api/ and signed-URL exclusions", () => {
    const swPath = path.resolve(process.cwd(), "public/sw.js");
    const swSource = fs.readFileSync(swPath, "utf8");
    expect(swSource).toContain('"/api/"');
    expect(swSource).toContain('"/media/"');
    expect(swSource).toContain("x-amz-signature");
    expect(swSource).toContain("no-store");
  });
});

describe("Deep link and approved PSP/lender URL guardrails", () => {
  const futureExp = Math.floor(Date.now() / 1000) + 3600;
  const pastExp = Math.floor(Date.now() / 1000) - 60;

  it("requires authentication and non-expired exp timestamp with zero private params", () => {
    expect(
      validateDeepLink(`/quotes/quote_machine_b?exp=${futureExp}`, { isAuthenticated: true })
    ).toEqual({ valid: true });

    expect(
      validateDeepLink(`/quotes/quote_machine_b?exp=${futureExp}`, { isAuthenticated: false })
    ).toEqual({ valid: false, reason: "UNAUTHENTICATED" });

    expect(
      validateDeepLink(`/quotes/quote_machine_b?exp=${pastExp}`, { isAuthenticated: true })
    ).toEqual({ valid: false, reason: "EXPIRED" });

    expect(
      validateDeepLink("/quotes/quote_machine_b", { isAuthenticated: true })
    ).toEqual({ valid: false, reason: "MISSING_EXPIRY" });

    expect(
      validateDeepLink(`/quotes/quote_machine_b?exp=${futureExp}&phone=9999999999`, {
        isAuthenticated: true,
      })
    ).toEqual({ valid: false, reason: "PRIVATE_PARAM_DETECTED", offendingParam: "phone" });
  });

  it("allows only HTTPS approved PSP and lender hosts", () => {
    expect(isApprovedExternalUrl("https://checkout.razorpay.com/v1/pay", "PSP")).toBe(true);
    expect(isApprovedExternalUrl("http://checkout.razorpay.com/v1/pay", "PSP")).toBe(false);
    expect(isApprovedExternalUrl("https://evil.example.com/pay", "PSP")).toBe(false);
    expect(isApprovedExternalUrl("https://lender.example.invalid/kfs", "LENDER")).toBe(true);
    expect(isApprovedExternalUrl("https://lender.example.invalid/kfs?otp=1234", "LENDER")).toBe(false);
  });
});
