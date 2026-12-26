# Milestone 2 Extension Boundary: `app/(partner)/` and `app/(ops)/`

Milestone 1 ships the farmer-first Harvest Ledger PWA (`app/(farmer)/`) so farmer quote confirmation, voice intake, Telegram deep links, and offline recovery reach field UAT quickly within the `< 250 KB` compressed shell budget.

Milestone 2 adds partner (`app/(partner)/`) and FPO operations (`app/(ops)/`) consoles **without refactoring `app/(farmer)/`** by reusing the shared modules established in Milestone 1:

## 1. Shared Design Tokens (`src/styles/tokens.css`)
- All Harvest Ledger palette, semantic status colors, focus rings, reduced-motion rules, and `>= 48px` touch target variables live in `src/styles/tokens.css`.
- Milestone 2 can add a dedicated `src/styles/console.css` imported only by `app/(partner)/layout.tsx` and `app/(ops)/layout.tsx` so desktop console styles never inflate the farmer PWA shell budget.

## 2. Shared OpenAPI Contract & Typed Client (`crates/contracts/openapi/openapi.yaml` -> `src/lib/api/generated.ts`)
- Add partner (`/providers/**`, `/bookings/{id}/accept`, `/warehouses/intakes/{id}/accept`) and ops (`/ops/queues`, `/ops/audit`, `/soil/{id}/decision`) paths to `crates/contracts/openapi/openapi.yaml`.
- Run `npm run generate:api` to extend `KhetRaahApiClient` additively without changing existing farmer method signatures.
- CI enforces zero contract drift via `npm run check:contracts`.

## 3. Shared Auth & URL Hygiene Middleware (`src/middleware.ts`, `src/lib/auth/deepLink.ts`)
- `src/middleware.ts` enforces private URL parameter stripping and security headers across all route groups.
- Object-level authorization (`role`, `organisation`, `relation`, `purpose`) remains enforced in the Rust backend rather than UI route guards.
- During Milestone 1, `/partner` and `/ops` render `RoleDeferredNotice` directing non-farmer roles to the interim Saathi Desk workflow. In Milestone 2, those routes transition to `app/(partner)/inbox` and `app/(ops)/queue`.

## 4. Shared Localization Loader (`src/lib/i18n/`, `src/locales/*.json`)
- Milestone 2 adds `partner.*` and `ops.*` namespaces to `en-IN.json`, `hi-IN.json`, and `mr-IN.json` and continues running `npm run check:i18n` in CI.
- Lazy-loaded locale bundles keep initial farmer shell weight unchanged.
