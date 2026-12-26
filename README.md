# KhetRaah v2.0 — Harvest Ledger Web Foundation

## Baseline Package & Documentation

Read `KhetRaah_Product_PRD_v2.0.pdf` first, then `KhetRaah_Engineering_Buildbook_v2.0.pdf`. The Markdown files (`KhetRaah_Product_PRD_v2.0.md`, `KhetRaah_Engineering_Buildbook_v2.0.md`) are editable input for coding agents. `KhetRaah_Implementation_Traceability_v2.0.csv` maps requirements to test groups; `KhetRaah_Golden_Scenario_KR-001.json` is a sandbox-only golden fixture. All records are synthetic; no live transactions. Proposed brand and all external permissions require approval.

## Production Web Application (`apps/web/`)

Production-intent Next.js App Router frontend in `apps/web/` implementing the **Harvest Ledger** design system, all 23 Buildbook Section 7 components, role-separated route groups (`(farmer)`, `(partner)`, `(ops)`), Marathi/Hindi/English localization, and automated `KR-20` accessibility CI gates.

### Architectural Guardrails
- **Authorization boundary**: Next.js route groups organize farmer, partner, and operations views only. They are never authorization boundaries; the Rust backend enforces all object access.
- **PWA security**: `apps/web/public/sw.js` caches only explicit public static assets (`/manifest.webmanifest`, `/icon.svg`) and never caches signed media URLs, private responses, or auth tokens.
- **Fixture mode**: Until the Rust API services ship, `apps/web/` runs on typed sandbox fixtures derived from `KR-001` (`apps/web/src/fixtures/kr001.ts`).
- **Deprecated prototype**: `KhetRaah_Harvest_Ledger_Prototype.html` is archived and deprecated in favor of `apps/web/` (retained with its KR-001 interactive reference flow).

### Local Development & KR-20 Verification

```bash
cd apps/web
npm install
npm run lint
npm run typecheck
npm run check:i18n
npm run build
npm run check:budget
npm run test:kr20
```
