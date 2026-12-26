"use client";

import React from "react";
import Link from "next/link";
import { useI18n } from "@/lib/i18n";
import { useAppSession } from "./AppProviders";
import type { OutboxDraft } from "@/lib/offline/outbox";

interface OfflineNoticeProps {
  onRetryDraft?: (draft: OutboxDraft) => Promise<void> | void;
}

export function OfflineNotice({ onRetryDraft }: OfflineNoticeProps) {
  const { t } = useI18n();
  const { isOffline, drafts } = useAppSession();

  if (!isOffline && drafts.length === 0) {
    return null;
  }

  return (
    <section aria-live="polite" aria-label={t("offline.bannerTitle")} className="card" style={{ borderColor: "var(--warning-border)", background: "var(--warning)" }}>
      <div className="card-header">
        <strong style={{ color: "var(--amber)" }}>{t("offline.bannerTitle")}</strong>
        <span className="badge badge-warn">{t("offline.notSentBadge")}</span>
      </div>
      <p style={{ color: "var(--amber)", fontSize: "0.9rem" }}>{t("offline.bannerBody")}</p>

      {drafts.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
          <h3 style={{ color: "var(--ink)" }}>{t("offline.pendingDraftsTitle")} ({drafts.length})</h3>
          {drafts.map((draft) => {
            const isStale = draft.status === "STALE_REQUIRES_REVIEW";
            return (
              <div key={draft.id} className="card" style={{ background: "var(--paper)" }}>
                <div className="card-header">
                  <strong>{draft.kind}</strong>
                  <span className={`badge ${isStale ? "badge-error" : "badge-warn"}`}>
                    {isStale ? t("offline.staleBadge") : t("offline.notSentBadge")}
                  </span>
                </div>
                <p className="muted">
                  Idempotency-Key: <code>{draft.idempotencyKey}</code>
                </p>
                {draft.lastError && (
                  <p style={{ color: "var(--red)", fontSize: "0.86rem" }}>{draft.lastError}</p>
                )}
                <div className="btn-row">
                  {isStale ? (
                    <Link href={draft.targetPath} className="btn btn-secondary">
                      {t("offline.reviewRefreshedButton")}
                    </Link>
                  ) : (
                    onRetryDraft && (
                      <button
                        type="button"
                        className="btn"
                        disabled={isOffline}
                        onClick={() => onRetryDraft(draft)}
                      >
                        {t("offline.retryButton")}
                      </button>
                    )
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
