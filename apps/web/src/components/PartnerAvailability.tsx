"use client";

import React from "react";
import { useI18n } from "@/lib/i18n";
import type { AvailabilitySlot } from "@/lib/api/generated";

interface PartnerAvailabilityProps {
  slots: AvailabilitySlot[];
  onToggleSlot?: (slotId: string, nextState: "AVAILABLE" | "MAINTENANCE") => Promise<void> | void;
  busySlotId?: string | null;
}

export function PartnerAvailability({
  slots,
  onToggleSlot,
  busySlotId,
}: PartnerAvailabilityProps) {
  const { t, statusLabel } = useI18n();

  return (
    <section aria-label={t("partner.availabilityTitle")} className="grid-cards">
      {slots.map((slot) => {
        const canEdit = slot.state === "AVAILABLE" || slot.state === "MAINTENANCE";
        const badgeClass =
          slot.state === "MAINTENANCE"
            ? "badge-error"
            : slot.state === "HELD"
              ? "badge-warn"
              : "";
        return (
          <article key={slot.slot_id} className="card">
            <div className="card-header">
              <div>
                <h3>{slot.resource_name}</h3>
                <p className="muted">{slot.window_label}</p>
              </div>
              <span className={`badge ${badgeClass}`}>{statusLabel(slot.state)}</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Type</span>
              <span className="kv-val">{slot.resource_type}</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Reserved / Capacity</span>
              <span className="kv-val">
                {slot.reserved} / {slot.capacity}
              </span>
            </div>
            {canEdit && onToggleSlot && (
              <button
                type="button"
                className="btn btn-secondary btn-full"
                disabled={busySlotId === slot.slot_id}
                onClick={() =>
                  onToggleSlot(
                    slot.slot_id,
                    slot.state === "AVAILABLE" ? "MAINTENANCE" : "AVAILABLE"
                  )
                }
              >
                {slot.state === "AVAILABLE"
                  ? t("partner.markMaintenance")
                  : t("partner.markAvailable")}
              </button>
            )}
          </article>
        );
      })}
    </section>
  );
}
