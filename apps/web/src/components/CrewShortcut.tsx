"use client";
import Link from "next/link";
import { ArrowRight, UsersThree } from "@phosphor-icons/react";
import { useLocale } from "@/lib/i18n/LocaleProvider";
import { crewHint, crewTarget, dateLabel } from "@/lib/crewPlan";

// Only the proposed headcount and date travel to the work form. No message content is shared.
export function CrewShortcut({ text }: { text: string }) {
  const { ui, locale } = useLocale();
  const hint = crewHint(text);
  if (text.trim() && !hint) return null;
  return (
    <Link className="crew-shortcut" href={crewTarget(hint)}>
      <UsersThree />
      <span>
        <strong>{hint ? ui.reviewPlan : ui.planCrew}</strong>
        <small>
          {hint
            ? `${ui.crewCount}: ${hint.workers}${hint.when ? ` · ${dateLabel(hint.when, locale)}` : ""}`
            : ui.planHint}
        </small>
      </span>
      <ArrowRight />
    </Link>
  );
}
