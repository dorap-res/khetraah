"use client";

import { Suspense, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { PilotShell } from "@/components/PilotShell";
import { LiveFeedbackRegion, useFeedbackAnnouncer } from "@/components/LiveFeedback";
import { getErrorDetail, requestJson } from "@/lib/api";
import type { SessionResponse } from "@/lib/session";

function StartSignInForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [inviteCode, setInviteCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const { status, error, announceStatus, announceError } = useFeedbackAnnouncer();

  const reason = searchParams.get("reason");
  const nextPath = searchParams.get("next");

  async function submitCode(codeToUse: string) {
    const trimmed = codeToUse.trim();
    if (!trimmed) {
      announceError("Please enter your pilot invite code to sign in.");
      return;
    }
    setSubmitting(true);
    try {
      const { ok, data } = await requestJson<SessionResponse & { detail?: string }>(
        "/api/v1/auth/session",
        { invite_code: trimmed }
      );
      if (!ok || !data?.authenticated || !data.session) {
        announceError(
          getErrorDetail(
            data,
            "Invalid pilot invite code. Check your invitation and try again."
          )
        );
        return;
      }

      announceStatus(`Signed in as ${data.session.display_name}. Redirecting...`);
      if (data.session.role === "OPS") {
        const dest =
          nextPath && nextPath.startsWith("/ops") ? nextPath : "/ops/compliance";
        router.push(dest);
      } else {
        const dest =
          nextPath &&
          (nextPath.startsWith("/home") ||
            nextPath.startsWith("/finance") ||
            nextPath.startsWith("/privacy"))
            ? nextPath
            : "/home";
        router.push(dest);
      }
      router.refresh();
    } catch {
      announceError("Unable to reach the pilot authentication service.");
    } finally {
      setSubmitting(false);
    }
  }

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    void submitCode(inviteCode);
  }

  return (
    <PilotShell
      header={
        <div className="topbar-row">
          <div>
            <h1 className="brand-title">Khed FPO Pilot Desk</h1>
            <div className="brand-meta">
              Invite-Only Pilot Sign-In · Verified Session Access
            </div>
          </div>
        </div>
      }
    >
      <div className="start-container">
        <LiveFeedbackRegion status={status} error={error} />

        {reason === "auth_required" && (
          <div className="banner banner-warning">
            Please sign in with your pilot invite code to continue.
          </div>
        )}
        {reason === "ops_required" && (
          <div className="banner banner-danger">
            Operations authorization is required to access compliance control plane
            routes.
          </div>
        )}

        <section className="card" aria-labelledby="start-signin-heading">
          <h2 id="start-signin-heading">Sign in with Pilot Invite Code</h2>
          <p className="muted">
            Enter the invitation code issued by Khed FPO to start a verified farmer or
            operations session.
          </p>

          <form onSubmit={handleSubmit}>
            <div className="field">
              <label htmlFor="inviteCode">Pilot Invite Code</label>
              <input
                id="inviteCode"
                name="invite_code"
                type="text"
                autoComplete="off"
                placeholder="e.g. KHED-FARMER-01"
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value)}
                disabled={submitting}
              />
            </div>

            <div className="btn-row">
              <button type="submit" className="btn" disabled={submitting}>
                {submitting ? "Signing in..." : "Sign in"}
              </button>
            </div>
          </form>

          <h3>Staged Pilot Access Codes</h3>
          <p className="muted">
            For staged pilot evaluation, select a verified role below to start a signed
            HTTP-only session:
          </p>
          <div className="start-presets">
            <button
              type="button"
              className="btn btn-secondary"
              disabled={submitting}
              onClick={() => {
                setInviteCode("KHED-FARMER-01");
                void submitCode("KHED-FARMER-01");
              }}
            >
              Farmer: Ramesh Patil
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={submitting}
              onClick={() => {
                setInviteCode("KHED-OPS-DPO");
                void submitCode("KHED-OPS-DPO");
              }}
            >
              Ops Officer: Anita Kulkarni (DPO)
            </button>
          </div>
        </section>
      </div>
    </PilotShell>
  );
}

export default function StartPage() {
  return (
    <Suspense fallback={null}>
      <StartSignInForm />
    </Suspense>
  );
}
