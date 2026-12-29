"use client";
import { Suspense, useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowRight, Key, LockSimple } from "@phosphor-icons/react";
import { requestJson } from "@/lib/api";
import { useLocale } from "@/lib/i18n/LocaleProvider";
import type { SessionResponse } from "@/lib/session";
import { LanguageToggle } from "@/components/LanguageToggle";
import { Brand } from "@/components/PilotShell";

function StartForm() {
  const params = useSearchParams();
  const { ui, t, settings } = useLocale();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = String(new FormData(event.currentTarget).get("code")).trim();
    await signIn(code);
  }
  async function signIn(code: string) {
    if (!code || busy) return;
    setBusy(true);
    setError("");
    try {
      const { ok, data } = await requestJson<SessionResponse>(
        "/api/v1/auth/session",
        { invite_code: code },
      );
      if (ok && data?.authenticated && data.session) {
        const routes =
          data.session.role === "OPS"
            ? [
                "/ops/compliance",
                "/ops/audit",
                "/ops/crews",
                "/ops/integrations",
              ]
            : ["/home", "/work", "/finance", "/privacy"];
        const next = params.get("next");
        window.location.replace(
          next && routes.includes(next) ? next : routes[0],
        );
        return;
      }
      setError(ui.invalid);
    } catch {
      setError(t.offline.connectionError);
    }
    setBusy(false);
  }
  return (
    <div className="entry">
      <a className="skip-link" href="#signin">
        {t.skipToMain}
      </a>
      <header className="entry-header">
        <Brand publicView />
        <LanguageToggle />
      </header>
      <main className="welcome" id="signin">
        <section className="sign-panel">
          <div className="tenant">
            <LockSimple />
            {ui.private}
          </div>
          <h1>{ui.signIn}</h1>
          <p className="muted">
            {params.get("reason") === "ops_required"
              ? ui.restricted
              : ui.invite}
          </p>
          {settings.demo.length > 0 && (
            <section className="demo-invites">
              <p>{ui.demo}</p>
              <div className="btn-row">
                {settings.demo.map((item) => (
                  <button
                    className="btn btn-secondary"
                    type="button"
                    key={item.code}
                    disabled={busy}
                    onClick={() => void signIn(item.code)}
                  >
                    {item.role === "FARMER" ? ui.demoFarmer : ui.demoOps}
                  </button>
                ))}
              </div>
            </section>
          )}
          <form onSubmit={submit}>
            <label htmlFor="inviteCode">{ui.code}</label>
            <div className="code">
              <Key size={22} />
              <input
                id="inviteCode"
                type="password"
                name="code"
                autoComplete="one-time-code"
                pattern=".*\S.*"
                required
                disabled={busy}
              />
            </div>
            {error && (
              <p role="alert" className="field-error">
                {error}
              </p>
            )}
            <button className="btn" disabled={busy}>
              {busy ? t.dialog.processing : ui.continue}
              <ArrowRight size={22} />
            </button>
          </form>
        </section>
        <section className="cover">
          <div className="cover-copy">
            <h2>{ui.hello}</h2>
            <p>{ui.intro}</p>
          </div>
          <div className="landscape" aria-hidden="true" />
        </section>
      </main>
    </div>
  );
}
export default function StartPage() {
  return (
    <Suspense>
      <StartForm />
    </Suspense>
  );
}
