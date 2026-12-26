"use client";

import React, { useEffect, useState } from "react";
import { apiClient } from "@/lib/api/client";
import type { AvailabilitySlot } from "@/lib/api/generated";
import { useI18n } from "@/lib/i18n";
import { OfflineNotice, PartnerAvailability } from "@/components";

export default function PartnerFleetPage() {
  const { t } = useI18n();
  const [slots, setSlots] = useState<AvailabilitySlot[]>([]);

  useEffect(() => {
    void apiClient.getPartnerAvailability().then((res) => {
      setSlots(res.slots.filter((s) => s.resource_type === "MACHINE"));
    });
  }, []);

  return (
    <>
      <OfflineNotice />
      <header>
        <h1>{t("nav.partner.fleet")}</h1>
        <p className="muted">Machinery assets, implements, maintenance blocks, and active booking holds.</p>
      </header>
      <PartnerAvailability slots={slots} />
    </>
  );
}
