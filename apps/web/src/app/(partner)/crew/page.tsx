"use client";

import React, { useEffect, useState } from "react";
import { apiClient } from "@/lib/api/client";
import type { AvailabilitySlot } from "@/lib/api/generated";
import { useI18n } from "@/lib/i18n";
import { OfflineNotice, PartnerAvailability } from "@/components";

export default function PartnerCrewPage() {
  const { t } = useI18n();
  const [slots, setSlots] = useState<AvailabilitySlot[]>([]);

  useEffect(() => {
    void apiClient.getPartnerAvailability().then((res) => {
      setSlots(res.slots.filter((s) => s.resource_type === "CREW"));
    });
  }, []);

  return (
    <>
      <OfflineNotice />
      <header>
        <h1>{t("nav.partner.crew")}</h1>
        <p className="muted">Crew capacity shifts (4 reserved of 6 capacity). Atomic locks prevent over-allocation.</p>
      </header>
      <PartnerAvailability slots={slots} />
    </>
  );
}
