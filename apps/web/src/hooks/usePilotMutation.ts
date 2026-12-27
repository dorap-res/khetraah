"use client";

import { useRef, useState } from "react";
import { apiMutate, generateIdempotencyKey } from "@/lib/apiClient";
import type { JsonResponse } from "@/lib/api";

// Retry identity is limited to this mounted page and this exact request body.
export function usePilotMutation() {
  const keys = useRef(new Map<string, string>());
  const active = useRef(false);
  const [busy, setBusy] = useState(false);

  async function requestJson<T = Record<string, unknown>>(
    path: string,
    body: Record<string, unknown>,
    options: {
      method?: "POST" | "PUT";
      parseJson?: boolean;
      retryKey?: string;
    } = {},
  ): Promise<JsonResponse<T>> {
    if (active.current) return { ok: false, status: 409, data: null };
    active.current = true;
    setBusy(true);
    const signature = JSON.stringify([options.method ?? "POST", path, body]);
    const key =
      options.retryKey ??
      keys.current.get(signature) ??
      generateIdempotencyKey();
    if (!options.retryKey) keys.current.set(signature, key);
    try {
      const result = await apiMutate<T>(path, body, {
        method: options.method,
        idempotencyKey: key,
      });
      if (!result.ok && result.isNetworkError) throw new Error(result.message);
      if (result.ok || result.status < 500) keys.current.delete(signature);
      if (!result.ok) {
        return {
          ok: false,
          status: result.status,
          data: { ...result.problem, detail: result.message } as T,
        };
      }
      return {
        ok: true,
        status: result.status,
        data: options.parseJson === false ? null : result.data,
      };
    } finally {
      active.current = false;
      setBusy(false);
    }
  }
  return { requestJson, busy };
}
