PYTHON ?= python3

.PHONY: format lint test eval build check migrate-check dev-api dev-web

format:
	cargo fmt --all -- --check
	ruff format --check src tests

lint:
	cargo clippy --workspace --all-targets -- -D warnings
	node scripts/check_harvest_ledger_tokens.mjs
	npm --prefix apps/web run lint
	npm --prefix apps/web run typecheck
	ruff check src tests

test:
	cargo test --workspace
	pytest -v

eval:
	$(PYTHON) -m khetraah_eval.runner \
		--corpus-dir eval/corpus/seed_v1 \
		--json-out /tmp/eval_report.json \
		--md-out /tmp/eval_report.md
	$(PYTHON) -m khetraah_eval.gates \
		--gates-file eval/gates/release_gates.json \
		--corpus-dir eval/corpus/seed_v1 \
		--assert-pilot-blocked

build:
	cargo build --workspace
	cd apps/web && npm run build

migrate-check:
	@test -n "$$DATABASE_URL" || (echo "ERROR: DATABASE_URL is not set. See .env.example for the expected format." >&2; exit 1)
	@command -v psql >/dev/null 2>&1 || (echo "ERROR: psql is not installed or not in PATH." >&2; exit 1)
	@set -eu; \
	for file in $$(LC_ALL=C ls db/migrations/*.sql); do \
		echo "Applying migration: $$file"; \
		psql "$$DATABASE_URL" -v ON_ERROR_STOP=1 -f "$$file"; \
	done; \
	echo "Running migration smoke assertions: db/tests/smoke_compliance_gates.sql"; \
	psql "$$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/tests/smoke_compliance_gates.sql

check: format lint test build eval

dev-api:
	cargo run -p khetraah-api

dev-web:
	cd apps/web && npm run dev
