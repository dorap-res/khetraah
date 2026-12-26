import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "KhetRaah · Khed Local-Supply Pilot",
  description:
    "Harvest Ledger PWA for locally contracted Machinery (Yantra), Labour (Mazdoor), and agronomist-reviewed Soil Health Cards (Mitti).",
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
