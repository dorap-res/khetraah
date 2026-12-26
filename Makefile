.PHONY: format lint test build migrate-check dev-api dev-web

format:
	cargo fmt --all -- --check

lint:
	cargo clippy --workspace --all-targets -- -D warnings
	cd apps/web && npm run lint

test:
	cargo test --workspace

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

dev-api:
	cargo run -p khetraah-api

dev-web:
	cd apps/web && npm run dev
