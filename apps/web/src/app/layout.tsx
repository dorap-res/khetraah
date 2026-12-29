import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import { LocaleProvider } from "@/lib/i18n/LocaleProvider";
import "./globals.css";
import "./styles/feedback.css";
import "./styles/tasks.css";
import "./styles/photos.css";
import "./styles/voice.css";
import "./styles/reply.css";

const sans = localFont({
  src: "../../node_modules/@fontsource-variable/noto-sans/files/noto-sans-latin-wght-normal.woff2",
  variable: "--sans",
  weight: "100 900",
});
const serif = localFont({
  src: "../../node_modules/@fontsource-variable/noto-serif/files/noto-serif-latin-wght-normal.woff2",
  variable: "--serif",
  weight: "100 900",
});
const indic = localFont({
  src: "../../node_modules/@fontsource-variable/noto-sans-devanagari/files/noto-sans-devanagari-devanagari-wght-normal.woff2",
  variable: "--indic",
  weight: "100 900",
});

// Even the invite screen is tenant-specific. Never prerender a shared app shell.
export const dynamic = "force-dynamic";

// Safe-area insets need viewport-fit=cover. Resizing content keeps the composer above the
// on-screen keyboard instead of panning the page behind it.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  themeColor: "#164C36",
};

export const metadata: Metadata = {
  robots: { index: false, follow: false },
  manifest: "/api/v1/assistant/manifest.webmanifest",
  icons: { icon: "/field-mark.svg" },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang={DEFAULT_LOCALE}
      className={`${sans.variable} ${serif.variable} ${indic.variable}`}
    >
      <body>
        <LocaleProvider>{children}</LocaleProvider>
      </body>
    </html>
  );
}
