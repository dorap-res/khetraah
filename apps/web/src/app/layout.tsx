import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "KhetRaah · Khed Local-Supply & Compliance Pilot",
  description:
    "Harvest Ledger PWA for locally contracted Machinery (Yantra), Labour (Mazdoor), agronomist-reviewed Soil Health Cards (Mitti), hard-closed RBI finance gates, and DPDP data rights.",
  manifest: "/manifest.webmanifest",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
