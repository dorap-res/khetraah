"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type FeedbackTone = "ok" | "danger";

export interface FeedbackAnnouncement {
  id: number;
  message: string;
  pending?: boolean;
}

export interface FeedbackAnnouncer {
  status: FeedbackAnnouncement | null;
  error: FeedbackAnnouncement | null;
  announceStatus: (message: string) => void;
  announceError: (message: string) => void;
  clearFeedback: () => void;
}

export function useFeedbackAnnouncer(): FeedbackAnnouncer {
  const [status, setStatus] = useState<FeedbackAnnouncement | null>(null);
  const [error, setError] = useState<FeedbackAnnouncement | null>(null);
  const counterRef = useRef(0);
  const lastStatusRef = useRef<string | null>(null);
  const lastErrorRef = useRef<string | null>(null);
  const rafRef = useRef<number | null>(null);

  const cancelPendingFrame = useCallback(() => {
    if (rafRef.current !== null && typeof window !== "undefined") {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      cancelPendingFrame();
    };
  }, [cancelPendingFrame]);

  const clearFeedback = useCallback(() => {
    cancelPendingFrame();
    lastStatusRef.current = null;
    lastErrorRef.current = null;
    setStatus(null);
    setError(null);
  }, [cancelPendingFrame]);

  const announceStatus = useCallback(
    (message: string) => {
      cancelPendingFrame();
      const nextId = ++counterRef.current;
      const isRepeat = lastStatusRef.current === message;
      lastStatusRef.current = message;
      lastErrorRef.current = null;
      setError(null);

      if (isRepeat && typeof window !== "undefined") {
        setStatus({ id: nextId, message, pending: true });
        rafRef.current = window.requestAnimationFrame(() => {
          rafRef.current = null;
          setStatus((current) =>
            current?.id === nextId ? { id: nextId, message, pending: false } : current
          );
        });
      } else {
        setStatus({ id: nextId, message, pending: false });
      }
    },
    [cancelPendingFrame]
  );

  const announceError = useCallback(
    (message: string) => {
      cancelPendingFrame();
      const nextId = ++counterRef.current;
      const isRepeat = lastErrorRef.current === message;
      lastErrorRef.current = message;
      lastStatusRef.current = null;
      setStatus(null);

      if (isRepeat && typeof window !== "undefined") {
        setError({ id: nextId, message, pending: true });
        rafRef.current = window.requestAnimationFrame(() => {
          rafRef.current = null;
          setError((current) =>
            current?.id === nextId ? { id: nextId, message, pending: false } : current
          );
        });
      } else {
        setError({ id: nextId, message, pending: false });
      }
    },
    [cancelPendingFrame]
  );

  return {
    status,
    error,
    announceStatus,
    announceError,
    clearFeedback,
  };
}

interface FeedbackBannerProps {
  tone: FeedbackTone;
  announcement: FeedbackAnnouncement | null;
}

export function FeedbackBanner({ tone, announcement }: FeedbackBannerProps) {
  const isError = tone === "danger";
  const hasMessage = Boolean(announcement?.message);
  const bannerClass = hasMessage
    ? isError
      ? "banner banner-danger"
      : "banner banner-ok"
    : "sr-only";

  return (
    <div
      role={isError ? "alert" : "status"}
      aria-live={isError ? "assertive" : "polite"}
      aria-atomic="true"
      data-announcement-id={announcement?.id ?? 0}
      className={bannerClass}
    >
      {announcement && !announcement.pending ? (
        <span key={announcement.id}>{announcement.message}</span>
      ) : null}
    </div>
  );
}

interface LiveFeedbackRegionProps {
  status: FeedbackAnnouncement | null;
  error: FeedbackAnnouncement | null;
}

export function LiveFeedbackRegion({ status, error }: LiveFeedbackRegionProps) {
  return (
    <>
      <FeedbackBanner tone="ok" announcement={status} />
      <FeedbackBanner tone="danger" announcement={error} />
    </>
  );
}
