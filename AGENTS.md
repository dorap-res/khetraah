# Repository Agent Instructions (`dorap-res/khetraah`)

## Branching & Promotion Flow

- Long-lived branches follow the promotion order: `develop` -> `preprod` -> `main`.
- Raise all pull requests against `develop` unless explicitly promoting `develop` -> `preprod` or `preprod` -> `main`.
- Both `.github/workflows/ci.yml` (`CI`) and `.github/workflows/ai-eval-ci.yml` (`AI Eval Harness CI`) run on every pull request regardless of target branch and on pushes to `develop`, `preprod`, and `main`.

## Local Verification Commands

Run the relevant checks below before opening or updating a pull request.

### Rust Workspace

Matches `Makefile`, `README.md`, and `.github/workflows/ci.yml`:

```bash
# Format check (or `make format`)
cargo fmt --all -- --check

# Lint with clippy (also included in `make lint`)
cargo clippy --workspace --all-targets -- -D warnings

# Run Rust workspace tests (or `make test`)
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
cd apps/web && npm ci

# Lint (also included in `make lint`)
cd apps/web && npm run lint

# Typecheck
cd apps/web && npm run typecheck

# Production build (also included in `make build`)
cd apps/web && npm run build

# Run Invite-Only Pilot PWA dev server on 127.0.0.1:3000 (or `make dev-web`)
cd apps/web && npm run dev
```

### Python AI Evaluation Harness

Matches `docs/EVAL_HARNESS.md` and `.github/workflows/ai-eval-ci.yml`:

```bash
# Install package and dev dependencies
pip install -e ".[dev]"

# Lint Python sources and tests
ruff check src tests

# Run unit, schema, corpus integrity, audio & release-gate tests
pytest -v

# Run 900-utterance Section 9.1 AI Evaluation Gate
python -m khetraah_eval.runner \
  --corpus-dir eval/corpus/seed_v1 \
  --json-out /tmp/eval_report.json \
  --md-out /tmp/eval_report.md

# Evaluate holdout split only
python -m khetraah_eval.runner --corpus-dir eval/corpus/seed_v1 --split holdout

# Verify G3/G4/G5 pilot release blockers remain active
python -m khetraah_eval.gates \
  --gates-file eval/gates/release_gates.json \
  --corpus-dir eval/corpus/seed_v1 \
  --assert-pilot-blocked

# Check baseline freeze human sign-off status (native Marathi, native Hindi, agronomist)
python -m khetraah_eval.gates --require-freeze-signoff
```

## Makefile Shortcuts

- `make format` — `cargo fmt --all -- --check`
- `make lint` — `cargo clippy --workspace --all-targets -- -D warnings` and `cd apps/web && npm run lint`
- `make test` — `cargo test --workspace`
- `make build` — `cargo build --workspace` and `cd apps/web && npm run build`
- `make dev-api` — `cargo run -p khetraah-api`
- `make dev-web` — `cd apps/web && npm run dev`
