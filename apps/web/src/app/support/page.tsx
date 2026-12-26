import Link from "next/link";
import { HARD_DISABLED_VERTICALS } from "@/lib/pilot-config";

export default async function SupportPage({
  searchParams,
}: {
  searchParams: Promise<{ topic?: string }>;
}) {
  const { topic } = await searchParams;

  return (
    <div>
      <header className="topbar">
        <Link href="/" className="brand">
          <div className="mark" aria-hidden="true">
            K
          </div>
          <div>
            <div className="brand-title">KhetRaah · Saathi Desk</div>
            <div className="brand-sub">
              Khed FPO Human Support &amp; Official Referrals
            </div>
          </div>
        </Link>
        <div className="topbar-actions">
          <Link href="/" className="btn btn-secondary">
            Back to Pilot Home
          </Link>
        </div>
      </header>

      <main className="container">
        <section className="hero">
          <span className="pill">Human Support · Mon–Sat 08:00–19:00 IST</span>
          <h1>Saathi Desk (Khed FPO)</h1>
          <p>
            Official human referral desk for services that remain hard-disabled
            during the Khed local-supply pilot. No unapproved claims, scraped
            portal data, or simulated referrals are created.
          </p>
        </section>

        {topic && (
          <div className="alert">
            <strong>Referral Topic Selected: {topic}</strong>
            A Khed FPO coordinator can share official government portal steps
            and verified contact numbers without creating an unapproved platform
            case.
          </div>
        )}

        <section className="grid-3">
          {HARD_DISABLED_VERTICALS.map((v) => (
            <article key={v.code} className="card">
              <div className="card-head">
                <h3>{v.name_en}</h3>
                <span className="pill error">Pilot Disabled</span>
              </div>
              <p className="muted">{v.notice_en}</p>
              <p className="muted">{v.notice_mr}</p>
              <div className="quiet">
                Official referral path only · Zero platform writes.
              </div>
            </article>
          ))}
        </section>
      </main>
    </div>
  );
}
