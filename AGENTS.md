# KhetRaah Agent & Contributor Guide

This repository contains three main codebases:

- **Rust workspace** (`Cargo.toml`, `crates/contracts`, `crates/domain`, `crates/api`): compliance API and domain logic.
- **Web PWA** (`apps/web`): Next.js TypeScript frontend.
- **Python AI evaluation harness** (`pyproject.toml`, `src/khetraah_eval`, `tests`, `eval`): synthetic corpus, schemas, audio harness, and Section 9.1 release gate checks.

## Branching & Pull Requests

- Always raise pull requests for `dorap-res/khetraah` against the `develop` branch.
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
- `make dev-api` — Run the Rust compliance API locally (`cargo run -p khetraah-api`).
- `make dev-web` — Run the Next.js web app locally (`cd apps/web && npm run dev`).

## Direct Verification Commands

These commands match `.github/workflows/ci.yml` and `.github/workflows/ai-eval-ci.yml`:

### Rust

```bash
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```

### Web (`apps/web`)

```bash
npm --prefix apps/web run lint
npm --prefix apps/web run typecheck
npm --prefix apps/web run build
```

### Python (`src/`, `tests/`, `eval/`)

```bash
ruff check src tests
ruff format --check src tests
pytest -v
python3 -m khetraah_eval.runner \
  --corpus-dir eval/corpus/seed_v1 \
  --json-out /tmp/eval_report.json \
  --md-out /tmp/eval_report.md
python3 -m khetraah_eval.gates \
  --gates-file eval/gates/release_gates.json \
  --corpus-dir eval/corpus/seed_v1 \
  --assert-pilot-blocked
```

### Auto-formatting

```bash
cargo fmt --all
ruff format src tests
```
