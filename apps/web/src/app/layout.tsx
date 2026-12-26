import type { Metadata } from "next";
import "./globals.css";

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
    <html lang="en-IN">
      <body>{children}</body>
    </html>
  );
}
