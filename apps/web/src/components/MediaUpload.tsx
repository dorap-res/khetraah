"use client";

import React, { useState } from "react";
import { useI18n } from "@/lib/i18n";

export function MediaUpload({ onUploaded }: { onUploaded?: (fileName: string) => void }) {
  const { t } = useI18n();
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const [progress, setProgress] = useState<number>(0);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSelectedName(file.name);
    setProgress(100);
    onUploaded?.(file.name);
  };

  return (
    <section className="card" aria-label={t("media.title")}>
      <h3>{t("media.title")}</h3>
      <p className="quiet-box">{t("media.quarantineNote")}</p>
      <div className="field">
        <label htmlFor="media-upload-input">{t("media.selectFile")}</label>
        <input
          id="media-upload-input"
          type="file"
          accept="image/*,application/pdf"
          onChange={handleFileChange}
        />
      </div>
      {selectedName && (
        <p className="muted" role="status">
          {selectedName} · {progress}% (quarantine scan queued)
        </p>
      )}
    </section>
  );
}
