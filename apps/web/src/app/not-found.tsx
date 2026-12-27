"use client";
import Link from "next/link";
import { useLocale } from "@/lib/i18n/LocaleProvider";
export default function NotFound() {
  const { ui } = useLocale();
  return (
    <main className="boot">
      <div className="field-mark" />
      <h1>{ui.notFound}</h1>
      <Link className="btn" href="/">
        {ui.back}
      </Link>
    </main>
  );
}
