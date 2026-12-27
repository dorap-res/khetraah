import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";

const editorialSerif = localFont({
  src: "../../node_modules/@fontsource-variable/playfair-display/files/playfair-display-latin-wght-normal.woff2",
  weight: "400 900",
  display: "swap",
  variable: "--font-editorial-serif",
});

const uiSans = localFont({
  src: "../../node_modules/@fontsource-variable/noto-sans/files/noto-sans-latin-wght-normal.woff2",
  weight: "100 900",
  display: "swap",
  variable: "--font-noto-sans",
});

const devanagariSans = localFont({
  src: "../../node_modules/@fontsource-variable/noto-sans-devanagari/files/noto-sans-devanagari-devanagari-wght-normal.woff2",
  weight: "100 900",
  display: "swap",
  variable: "--font-noto-sans-devanagari",
});

export type SupportedLocale = "en-IN" | "mr-IN" | "hi-IN";

const DEFAULT_LOCALE: SupportedLocale = "en-IN";

export const metadata: Metadata = {
  title: "Khed FPO Pilot Desk — Staged Non-Lending Compliance Pilot",
  description:
    "Invitation-only FPO pilot for non-lending farm execution with hard-closed RBI finance gates and DPDP data rights.",
  manifest: "/manifest.webmanifest",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang={DEFAULT_LOCALE}
      className={`${editorialSerif.variable} ${uiSans.variable} ${devanagariSans.variable}`}
    >
      <body>{children}</body>
    </html>
  );
}
