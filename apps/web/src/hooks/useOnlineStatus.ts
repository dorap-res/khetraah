"use client";

import { useCallback, useEffect, useState } from "react";

interface UseOnlineStatusOptions {
  onReconnect?: () => void;
}

export interface OnlineStatusState {
  isBrowserOnline: boolean;
  isApiReachable: boolean;
  isOffline: boolean;
  reportApiSuccess: () => void;
  reportApiFailure: () => void;
}

export function useOnlineStatus(
  options?: UseOnlineStatusOptions
): OnlineStatusState {
  const [isBrowserOnline, setIsBrowserOnline] = useState<boolean>(true);
  const [isApiReachable, setIsApiReachable] = useState<boolean>(true);
  const onReconnect = options?.onReconnect;

  useEffect(() => {
    if (typeof navigator !== "undefined") {
      setIsBrowserOnline(navigator.onLine);
    }

    const handleOnline = () => {
      setIsBrowserOnline(true);
      onReconnect?.();
    };

    const handleOffline = () => {
      setIsBrowserOnline(false);
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [onReconnect]);

  const reportApiSuccess = useCallback(() => {
    setIsApiReachable(true);
  }, []);

  const reportApiFailure = useCallback(() => {
    setIsApiReachable(false);
  }, []);

  const isOffline = !isBrowserOnline || !isApiReachable;

  return {
    isBrowserOnline,
    isApiReachable,
    isOffline,
    reportApiSuccess,
    reportApiFailure,
  };
}
