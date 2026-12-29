"use client";
import { useRef } from "react";
import { generateIdempotencyKey } from "@/lib/apiClient";
import { useLocale } from "@/lib/i18n/LocaleProvider";
import type { CrewProfile } from "@/lib/api";
import type { usePilotMutation } from "./usePilotMutation";

// A dispatch retry must reuse the original consent as well as the dispatch, so both keys
// travel together with the request they were made for.
export interface CrewAttempt {
  signature: string;
  consent: string;
  dispatch: string;
}
export interface CrewKeys {
  // Keys the caller keeps, e.g. in a chat draft that outlives this component. Without them
  // the hook keeps its own for as long as it is mounted.
  attempt?: CrewAttempt;
  // New keys: a refused consent gets a fresh consent key, and once the API has answered
  // the dispatch (recorded or refused) the keys are dropped with undefined.
  onAttempt?: (attempt: CrewAttempt | undefined) => void;
}

// The same request keeps its keys until the API has answered it, in any language: the
// consent's locale travels in the body, and a language switch is not a new request.
export function crewAttempt(
  crew: CrewProfile,
  day: string,
  workers: number,
  policy: string | null,
  prior?: CrewAttempt,
): CrewAttempt {
  const signature = JSON.stringify([
    crew.crew_id,
    day,
    crew.wage_paise,
    workers,
    policy,
  ]);
  return prior?.signature === signature
    ? prior
    : {
        signature,
        consent: generateIdempotencyKey(),
        dispatch: generateIdempotencyKey(),
      };
}

// Both the conversation and the full form submit the same consented, retry-safe operation.
// The answer is a receipt; `{ error, refused: true }` when the API refused the dispatch, so
// nothing was recorded; `{ error, uncertain: true }` when it may have been recorded (a
// server error, or a success without its details), so the keys stay for a retry that
// replays the stored answer; or `{ error }` when the consent failed and no dispatch was sent.
// A dropped connection throws, and the keys stay as well.
export function useCrewBooking(
  requestJson: ReturnType<typeof usePilotMutation>["requestJson"],
) {
  const { t, locale, settings } = useLocale();
  const own = useRef<CrewAttempt>(undefined);
  return async function book(
    crew: CrewProfile,
    day: string,
    safeWorkersCount: number,
    labourAck: boolean,
    keys?: CrewKeys,
  ) {
    const prior = keys ? keys.attempt : own.current;
    const attempt = crewAttempt(
      crew,
      day,
      safeWorkersCount,
      settings.booking_consent.policy_version,
      prior,
    );
    function keep(next: CrewAttempt | undefined) {
      own.current = next;
      keys?.onAttempt?.(next);
    }
    if (attempt !== prior) keep(attempt);
    const consentRes = await requestJson<{
      consent_id?: string;
      detail?: string;
    }>(
      "/api/v1/consents",
      {
        ...settings.booking_consent,
        recipient: crew.crew_name,
        locale,
      },
      { retryKey: attempt.consent },
    );
    if (!consentRes.ok || !consentRes.data?.consent_id) {
      // No dispatch was sent. An earlier try may have sent one, so its key stays.
      if (consentRes.status < 500)
        keep({ ...attempt, consent: generateIdempotencyKey() });
      return { error: t.labour.consentFailed } as const;
    }

    const dispatchRes = await requestJson<{
      detail?: string;
      status?: string;
      dispatch_id?: string;
      workers_allocated?: number;
      wage_paise_per_worker?: number;
      total_wage_paise?: number;
    }>(
      "/api/v1/labour/dispatch",
      {
        crew_id: crew.crew_id,
        work_date: day,
        quoted_wage_paise: crew.wage_paise,
        region: crew.region,
        channel: "PWA",
        workers_requested: safeWorkersCount,
        consent_id: consentRes.data.consent_id,
        labour_disclaimer_acknowledged: labourAck,
        continuous_location_surveillance: false,
      },
      { retryKey: attempt.dispatch },
    );
    if (!dispatchRes.ok && dispatchRes.status < 500) {
      keep(undefined);
      return { error: t.labour.bookingFailed, refused: true } as const;
    }
    const data = dispatchRes.data;
    if (
      !dispatchRes.ok ||
      !data?.status ||
      !data.dispatch_id ||
      data.workers_allocated == null ||
      data.wage_paise_per_worker == null ||
      data.total_wage_paise == null
    ) {
      return { error: t.labour.bookingFailed, uncertain: true } as const;
    }
    keep(undefined);
    return {
      receipt: {
        id: data.dispatch_id,
        status: data.status,
        count: data.workers_allocated,
        wage: data.wage_paise_per_worker,
        total: data.total_wage_paise,
      },
    } as const;
  };
}
