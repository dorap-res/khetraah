# Repository Agent Instructions (`dorap-res/khetraah`)

This repository contains three main codebases:

- **Rust workspace** (`Cargo.toml`, `crates/contracts`, `crates/domain`, `crates/api`): compliance API and domain logic.
- **Web PWA** (`apps/web`): Next.js TypeScript frontend.
- **Python AI evaluation harness** (`pyproject.toml`, `src/khetraah_eval`, `tests`, `eval`): synthetic corpus, schemas, audio harness, and Section 9.1 release gate checks.

## Branching & Promotion Flow

- Long-lived branches follow the promotion order: `develop` -> `preprod` -> `main`.
- Raise all pull requests against `develop` unless explicitly promoting `develop` -> `preprod` or `preprod` -> `main`.
- Both `.github/workflows/ci.yml` (`CI`) and `.github/workflows/ai-eval-ci.yml` (`AI Eval Harness CI`) run on every pull request regardless of target branch and on pushes to `develop`, `preprod`, and `main`.
- Never commit real database credentials or secrets; use `.env.example` as a reference for local environment variables.
- Do not weaken existing compiler, linter, or gate flags (for example, keep `-D warnings` for `cargo clippy` and `--assert-pilot-blocked` for `khetraah_eval.gates`).

## Local Setup

Install dependencies and enable Git pre-commit hooks once per clone:

```bash
# Python package and dev tools (includes pytest, ruff, pre-commit)
pip install -e ".[dev]"

# Web dependencies
cd apps/web && npm ci && cd ../..

# Install pre-commit Git hooks
pre-commit install
```

To run all pre-commit hooks manually across the repository:

```bash
pre-commit run --all-files
```

## Makefile Targets

Run the full CI-equivalent verification suite from the repository root:

```bash
make check
```

Available targets:

- `make format` — Check Rust formatting (`cargo fmt --all -- --check`) and Python formatting (`ruff format --check src tests`).
- `make lint` — Run Rust clippy (`cargo clippy --workspace --all-targets -- -D warnings`), web lint (`npm --prefix apps/web run lint`), web typecheck (`npm --prefix apps/web run typecheck`), and Python lint (`ruff check src tests`).
- `make test` — Run Rust workspace tests (`cargo test --workspace`) and Python tests (`pytest -v`).
- `make eval` — Run the 900-utterance Section 9.1 AI evaluation gate (`khetraah_eval.runner`) and verify the G3/G4/G5 pilot release blocker (`khetraah_eval.gates --assert-pilot-blocked`).
- `make build` — Build the Rust workspace (`cargo build --workspace`) and web app (`cd apps/web && npm run build`).
- `make check` — Run `format`, `lint`, `test`, `build`, and `eval` in sequence (mirrors `.github/workflows/ci.yml` and `.github/workflows/ai-eval-ci.yml`).
- `make migrate-check` — Apply SQL migrations and run the smoke assertions against a clean PostgreSQL 16 database using `DATABASE_URL`.
- `make dev-api` — Run the Rust compliance API locally on 127.0.0.1:8080 (`cargo run -p khetraah-api`).
- `make dev-web` — Run the Invite-Only Pilot PWA dev server on 127.0.0.1:3000 (`cd apps/web && npm run dev`).

## Direct Verification Commands

Run the relevant checks below before opening or updating a pull request.

### Rust Workspace

Matches `Makefile`, `README.md`, and `.github/workflows/ci.yml`:

```bash
# Format check (also included in `make format`)
cargo fmt --all -- --check

# Lint with clippy (also included in `make lint`)
cargo clippy --workspace --all-targets -- -D warnings

# Run Rust workspace tests (also included in `make test`)
cargo test --workspace

# Build Rust workspace (also included in `make build`)
cargo build --workspace

# Run Rust Compliance API locally on 127.0.0.1:8080 (or `make dev-api`)
cargo run -p khetraah-api
```

### Web PWA (`apps/web`)

Matches `Makefile`, `README.md`, and `.github/workflows/ci.yml`:

```bash
# Install dependencies (use `npm ci` in CI / clean installs, or `npm install` locally)
npm --prefix apps/web ci

# Lint (also included in `make lint`)
npm --prefix apps/web run lint

# Typecheck (also included in `make lint`)
npm --prefix apps/web run typecheck

# Production build (also included in `make build`)
npm --prefix apps/web run build

# Run Invite-Only Pilot PWA dev server on 127.0.0.1:3000 (or `make dev-web`)
cd apps/web && npm run dev
```

### SQL Migration & Constraint Validation (`make migrate-check`)

`make migrate-check` applies all `db/migrations/*.sql` files in lexical order using `psql -v ON_ERROR_STOP=1` and runs `db/tests/smoke_compliance_gates.sql` against a clean PostgreSQL 16 database.

1. Start an ephemeral local PostgreSQL 16 instance (if you do not already have a clean database running):

```bash
docker run --rm --name khetraah-pg-check \
  -e POSTGRES_USER=khetraah_local \
  -e POSTGRES_PASSWORD=khetraah_local \
  -e POSTGRES_DB=khetraah_pilot \
  -p 5432:5432 \
  -d postgres:16
```

2. Export `DATABASE_URL` using the format in `.env.example` and run `make migrate-check`:

```bash
export DATABASE_URL=postgres://khetraah_local:khetraah_local@127.0.0.1:5432/khetraah_pilot
make migrate-check
```

3. Stop the temporary container when finished:

```bash
docker stop khetraah-pg-check
```

### Python AI Evaluation Harness

Matches `docs/EVAL_HARNESS.md` and `.github/workflows/ai-eval-ci.yml`:

```bash
# Install package and dev dependencies
pip install -e ".[dev]"

# Lint Python sources and tests (also included in `make lint`)
ruff check src tests

# Format check Python sources and tests (also included in `make format`)
ruff format --check src tests

# Run unit, schema, corpus integrity, audio & release-gate tests (also included in `make test`)
pytest -v

# Run 900-utterance Section 9.1 AI Evaluation Gate (also included in `make eval`)
python -m khetraah_eval.runner \
  --corpus-dir eval/corpus/seed_v1 \
  --json-out /tmp/eval_report.json \
  --md-out /tmp/eval_report.md

# Evaluate holdout split only
python -m khetraah_eval.runner --corpus-dir eval/corpus/seed_v1 --split holdout

# Verify G3/G4/G5 pilot release blockers remain active (also included in `make eval`)
python -m khetraah_eval.gates \
  --gates-file eval/gates/release_gates.json \
  --corpus-dir eval/corpus/seed_v1 \
  --assert-pilot-blocked

# Check baseline freeze human sign-off status (native Marathi, native Hindi, agronomist)
python -m khetraah_eval.gates --require-freeze-signoff
```

### Auto-formatting

```bash
cargo fmt --all
ruff format src tests
```
