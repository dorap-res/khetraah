"use client";

import React, { useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { apiClient } from "@/lib/api/client";
import type { ConversationMessageResponse } from "@/lib/api/generated";
import { useI18n } from "@/lib/i18n";
import { useAppSession } from "@/components/AppProviders";
import { saveOfflineDraft } from "@/lib/offline/outbox";
import { OfflineNotice, TranscriptReview } from "@/components";

// Lazy-load VoiceInput to keep initial PWA shell under 250 KB compressed
const VoiceInput = dynamic(
  () => import("@/components/VoiceInput").then((m) => m.VoiceInput),
  { ssr: false, loading: () => <div className="card">Loading voice module…</div> }
);

export default function FarmerAssistantPage() {
  const { locale, t } = useI18n();
  const { isOffline, refreshDrafts } = useAppSession();
  const [transcript, setTranscript] = useState("");
  const [result, setResult] = useState<ConversationMessageResponse | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async () => {
    if (!transcript.trim()) return;
    setNotice(null);
    const idemKey = `voice-msg-${Date.now()}`;

    if (isOffline) {
      await saveOfflineDraft({
        id: `draft-voice-${Date.now()}`,
        kind: "VOICE_TEXT_DRAFT",
        targetPath: "/assistant",
        idempotencyKey: idemKey,
        payload: { text: transcript.trim(), locale },
      });
      await refreshDrafts();
      setNotice(t("error.network"));
      return;
    }

    setSubmitting(true);
    try {
      const resp = await apiClient.submitConversationMessage(
        "cv_demo",
        {
          client_event_id: idemKey,
          kind: "voice",
          text: transcript.trim(),
          locale,
          plan_id: "plan_demo_001",
        },
        idemKey
      );
      setResult(resp);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : t("error.network"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <OfflineNotice />
      <header>
        <h1>{t("voice.title")}</h1>
        <p className="muted">{t("voice.proposalOnlyNote")}</p>
      </header>

      <VoiceInput onTranscriptReady={(text) => setTranscript(text)} />

      <TranscriptReview
        transcript={transcript}
        onChange={setTranscript}
        onSubmit={handleSubmit}
        submitLabel={isOffline ? t("quote.saveOfflineDraft") : t("common.submit")}
        disabled={submitting}
      />

      {notice && (
        <div className="banner" role="status">
          <strong>{notice}</strong>
        </div>
      )}

      {result && (
        <section className="card" aria-label="Proposed tasks">
          <div className="card-header">
            <h2>Proposed task drafts</h2>
            <span className="badge badge-info">
              business_action_executed: {String(result.business_action_executed)}
            </span>
          </div>
          {result.proposed_tasks.map((pt) => (
            <div key={`${pt.skill}-${pt.operation}`} className="quiet-box">
              <strong>
                {pt.skill} · {pt.operation}
              </strong>
              <p>{pt.summary}</p>
              <p className="muted">
                Needs confirmation: {pt.needs_confirmation.join(", ")}
              </p>
            </div>
          ))}
          <Link href="/plan" className="btn btn-secondary btn-full">
            {t("nav.farmer.plan")}
          </Link>
        </section>
      )}
    </>
  );
}
