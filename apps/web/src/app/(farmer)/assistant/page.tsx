'use client';

import React from 'react';
import dynamic from 'next/dynamic';
import { SupportButton, VoiceInput } from '@/components';
import { useLocale } from '@/i18n/LocaleContext';
import { useFixture } from '@/state/FixtureContext';

// Lazy-load media uploader to keep initial compressed route shell under 250 KB.
const LazyMediaUpload = dynamic(
  () => import('@/components/MediaUpload').then((mod) => mod.MediaUpload),
  { ssr: false },
);

export default function AssistantPage() {
  const { messages } = useLocale();
  const { isOffline } = useFixture();

  return (
    <>
      <h1>{messages.navAssistant}</h1>
      <VoiceInput isOffline={isOffline} />
      <LazyMediaUpload id="kr-assistant-media" isOffline={isOffline} />
      <SupportButton />
    </>
  );
}
