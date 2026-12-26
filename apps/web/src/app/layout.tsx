import type { Metadata, Viewport } from "next";
import { NavBar } from "@/components/NavBar";
import "./globals.css";

export const metadata: Metadata = {
  title: "KhetRaah · Harvest Ledger PWA",
  description:
    "Deterministic form-first farm work intake, lean FPO-hosted ops desk, staged compliance gates, and dual-acknowledged cash settlement.",
  manifest: "/manifest.json",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#164C36",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>
        <NavBar />
        <main className="page">{children}</main>
        <footer className="footer">
          KhetRaah · Harvest Ledger PWA · Sandbox demo mode. No live funds held;
          all monetary values computed in integer paise by Rust API.
        </footer>
      </body>
    </html>
  );
}
