"use client";

import React, { useEffect, useState } from "react";
import { apiClient } from "@/lib/api/client";
import type { AvailabilitySlot } from "@/lib/api/generated";
import { useI18n } from "@/lib/i18n";
import { useAppSession } from "@/components/AppProviders";
import { OfflineNotice, PartnerAvailability } from "@/components";

export default function PartnerCalendarPage() {
  const { t } = useI18n();
  const { isOffline } = useAppSession();
  const [slots, setSlots] = useState<AvailabilitySlot[]>([]);
  const [busySlotId, setBusySlotId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    void apiClient.getPartnerAvailability().then((res) => setSlots(res.slots));
  }, []);

  const handleToggle = async (slotId: string, nextState: "AVAILABLE" | "MAINTENANCE") => {
    if (isOffline) {
      setNotice(t("error.network"));
      return;
    }
    setBusySlotId(slotId);
    setNotice(null);
    try {
      const updated = await apiClient.updatePartnerAvailability(
        { slot_id: slotId, state: nextState },
        `avail-${slotId}-${nextState}-${Date.now()}`
      );
      setSlots(updated.slots);
      setNotice(`Slot ${slotId} updated to ${nextState}.`);
    } finally {
      setBusySlotId(null);
    }
  };

  return (
    <>
      <OfflineNotice />
      <header>
        <h1>{t("partner.availabilityTitle")}</h1>
        <p className="muted">
          PostgreSQL exclusion constraints enforce non-overlapping machine claims, travel buffers, maintenance blocks, and crew capacity.
        </p>
      </header>

      {notice && (
        <div className="banner banner-info" role="status">
          <strong>{notice}</strong>
        </div>
      )}

      <PartnerAvailability slots={slots} onToggleSlot={handleToggle} busySlotId={busySlotId} />
    </>
  );
}
