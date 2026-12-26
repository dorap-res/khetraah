"use client";

import React from "react";
import Link from "next/link";
import { useI18n } from "@/lib/i18n";

export function SupportButton({ href = "/support" }: { href?: string }) {
  const { t } = useI18n();
  return (
    <Link href={href} className="btn btn-secondary btn-full">
      {t("support.buttonLabel")}
    </Link>
  );
}
