.PHONY: dev migrate seed-test format lint test build smoke

DATABASE_URL ?= postgres://khetraah:khetraah@localhost:5432/khetraah_test
KHETRAAH_ENV ?= development

dev:
	KHETRAAH_ENV=$(KHETRAAH_ENV) DATABASE_URL=$(DATABASE_URL) cargo run -p khetraah-api

migrate:
	DATABASE_URL=$(DATABASE_URL) cargo test -p khetraah-storage --lib migrations_apply_cleanly -- --nocapture

seed-test:
	@if [ "$(KHETRAAH_ENV)" = "production" ]; then \
		echo "ERROR: seed-test is forbidden in production environment" >&2; \
		exit 1; \
	fi
	KHETRAAH_ENV=development ALLOW_SANDBOX_FIXTURES=true DATABASE_URL=$(DATABASE_URL) cargo test -p khetraah-api --test kr_golden_001 -- --nocapture

format:
	cargo fmt --all

lint:
	cargo fmt --all -- --check
	cargo clippy --workspace --all-targets -- -D warnings

test:
	DATABASE_URL=$(DATABASE_URL) TEST_DATABASE_URL=$(DATABASE_URL) cargo test --workspace

build:
	cargo build --workspace

smoke:
	DATABASE_URL=$(DATABASE_URL) TEST_DATABASE_URL=$(DATABASE_URL) cargo test -p khetraah-api --test kr_golden_001
