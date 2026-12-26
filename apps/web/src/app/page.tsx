import Link from 'next/link';

export default function HomePage() {
  return (
    <main className="shell">
      <section className="card">
        <h1>KhetRaah · Harvest Ledger Guardrail Surfaces</h1>
        <p className="muted">
          Production-intent Next.js route groups separating Farmer, Provider, and FPO / Operations
          surfaces. Every domain status enum is exhaustively mapped in TypeScript, and offline
          drafts, dual-party completion, consent disclosures, and warehouse receipt boundaries are
          enforced by tested React components.
        </p>

        <div className="banner banner-info" role="note">
          <strong>Authorization boundary</strong>
          <p className="small">
            UI route groups separate workflows but never replace backend authorization. Rust domain
            services enforce every object-level permission check.
          </p>
        </div>

        <div className="actions-row">
          <Link href="/farmer" className="btn btn-primary">
            Open Farmer surface
          </Link>
          <Link href="/farmer/help" className="btn btn-secondary">
            Open Help &amp; Saathi Desk
          </Link>
          <Link href="/provider" className="btn btn-secondary">
            Open Provider surface
          </Link>
          <Link href="/ops" className="btn btn-secondary">
            Open FPO / Operations desk
          </Link>
        </div>
      </section>
    </main>
  );
}
