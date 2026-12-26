# KhetRaah — Harvest Ledger PWA

Canonical Next.js App Router PWA (`apps/web/`) and OpenAPI contract (`crates/contracts/openapi/openapi.json`) for KhetRaah across Farmer, Partner, and FPO/Operations role surfaces.

## Architecture Boundaries

- **UI Route Groups as Navigation Boundaries Only**: `app/(farmer)`, `app/(partner)`, and `app/(ops)` separate role workflows in the UI, while the Rust backend enforces object-level authorization on every request.
- **Typed OpenAPI Client**: All API calls in `apps/web/` consume the generated TypeScript client derived from `crates/contracts/openapi/openapi.json`.
- **Offline Outbox (`CH-04`)**: The service worker caches public static assets only (never `/api/`, signed media URLs, private responses, or auth tokens). Non-sensitive local drafts are stored in IndexedDB with TTL and cleared on logout. Stale quote revisions are blocked from execution and forced into review.
- **Localization**: Reviewed English (`en`), Hindi (`hi`), and Marathi (`mr`) catalogs cover 100% of labels, statuses, errors, consent screens, and receipts, with integer-paise INR formatting and critical date/money/unit readback.

## Quick Start

```bash
cd apps/web
npm install
npm run generate:api
npm run dev
```

## Verification

```bash
cd apps/web
npm run check:openapi
npm run typecheck
npm run lint
npm run test:unit
npm run build
npm run check:budget
npm run test:e2e
```
