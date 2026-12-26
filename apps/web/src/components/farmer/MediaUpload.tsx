'use client';

import React, { useId, useState } from 'react';
import { useI18n } from '@/lib/i18n/context';

interface MediaUploadProps {
  title: string;
  accept?: string;
  onFileSelected?: (fileName: string) => void;
}

export function MediaUpload({
  title,
  accept = 'image/*,application/pdf',
  onFileSelected,
}: MediaUploadProps) {
  const { t } = useI18n();
  const inputId = useId();
  const [selectedName, setSelectedName] = useState<string | null>(null);

  return (
    <section className="kr-card" aria-label={title}>
      <h2 className="kr-h2">{title}</h2>
      <p className="kr-small">{t('common.uploadSafeNotice')}</p>
      <div className="kr-field">
        <label htmlFor={inputId} className="kr-btn kr-btn-secondary kr-btn-full">
          {t('common.uploadSelect')}
        </label>
        <input
          id={inputId}
          type="file"
          accept={accept}
          className="sr-only"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) {
              setSelectedName(file.name);
              onFileSelected?.(file.name);
            }
          }}
        />
      </div>
      {selectedName ? (
        <p className="kr-quiet" role="status">
          {t('common.uploadReady', { name: selectedName })}
        </p>
      ) : null}
    </section>
  );
}
