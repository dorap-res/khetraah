"use client";

import React, { useEffect, useState } from "react";
import { apiClient } from "@/lib/api/client";
import type { AuditEntry } from "@/lib/api/generated";
import { useI18n } from "@/lib/i18n";
import { Audit, OfflineNotice } from "@/components";

export default function OpsAuditPage() {
  const { t } = useI18n();
  const [entries, setEntries] = useState<AuditEntry[]>([]);

  useEffect(() => {
    void apiClient.getOpsAudit().then((res) => setEntries(res.items));
  }, []);

  return (
    <>
      <OfflineNotice />
      <header>
        <h1>{t("ops.auditTitle")}</h1>
        <p className="muted">Append-only audit trail of farmer confirmations, partner acceptances, and ops decisions.</p>
      </header>
      <Audit entries={entries} />
    </>
  );
}
