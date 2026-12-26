import type { Metadata } from "next";
import { Inter, Noto_Sans_Devanagari, Playfair_Display } from "next/font/google";
import "./globals.css";

const editorialSerif = Playfair_Display({
  subsets: ["latin"],
  weight: ["600", "700"],
  display: "swap",
  variable: "--font-editorial-serif",
});

const uiSans = Inter({
  subsets: ["latin"],
  weight: ["400", "600", "700"],
  display: "swap",
  variable: "--font-ui-sans",
});

const devanagariSans = Noto_Sans_Devanagari({
  subsets: ["devanagari", "latin"],
  weight: ["400", "600", "700"],
  display: "swap",
  variable: "--font-devanagari",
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
