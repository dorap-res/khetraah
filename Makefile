SHELL := /usr/bin/env bash
.DEFAULT_GOAL := help

DATABASE_URL ?= postgres://postgres:postgres@127.0.0.1:5432/khetraah_dev
TEST_DATABASE_URL ?= postgres://postgres:postgres@127.0.0.1:5432/khetraah_test
KHETRAAH_ENV ?= development
OPENAPI_SPEC := contracts/openapi/khetraah.v1.openapi.json

.PHONY: help dev dev-api dev-web migrate seed-test format lint test eval build contract smoke deploy-staging

help:
	@echo "KhetRaah v2.0 Task Runner"
	@echo "  make dev            - Run API server in local development mode"
	@echo "  make dev-api        - Run API server"
	@echo "  make dev-web        - Run Next.js pilot PWA dev server"
	@echo "  make migrate        - Apply all 22-aggregate + compliance SQLx migrations to DATABASE_URL"
	@echo "  make seed-test      - Validate and load sandbox-only KR-GOLDEN-001 fixture (refuses prod)"
	@echo "  make format         - Format Rust workspace"
	@echo "  make lint           - Run rustfmt check, clippy (-D warnings), and SQLx offline check"
	@echo "  make test           - Run all Rust workspace unit, contract, and DB constraint tests"
	@echo "  make eval           - Run contract & golden fixture schema evaluation checks"
	@echo "  make build          - Build all workspace crates"
	@echo "  make contract       - Export OpenAPI spec, validate, diff-check, and generate+compile TS client"
	@echo "  make smoke          - Run fail-closed HTTP smoke tests against API router"
	@echo "  make deploy-staging - Placeholder staging deployment guard"

dev:
	KHETRAAH_ENV=$(KHETRAAH_ENV) DATABASE_URL=$(DATABASE_URL) cargo run -p khetraah-api

dev-api:
	KHETRAAH_ENV=$(KHETRAAH_ENV) DATABASE_URL=$(DATABASE_URL) cargo run -p khetraah-api

dev-web:
	cd apps/web && npm run dev

migrate:
	DATABASE_URL=$(DATABASE_URL) cargo run -p khetraah-storage --bin khetraah-migrate

seed-test:
	@if [ "$$KHETRAAH_ENV" = "production" ] || [ "$$APP_ENV" = "production" ] || [ "$$NODE_ENV" = "production" ]; then \
		echo "ERROR: seed-test is forbidden in production environments" >&2; \
		exit 1; \
	fi
	KHETRAAH_ENV=$(KHETRAAH_ENV) DATABASE_URL=$(DATABASE_URL) cargo run -p khetraah-storage --bin khetraah-seed-test

format:
	cargo fmt --all

lint:
	cargo fmt --all -- --check
	cargo clippy --workspace --all-targets -- -D warnings
	SQLX_OFFLINE=true cargo check --workspace --all-targets

test:
	TEST_DATABASE_URL=$(TEST_DATABASE_URL) DATABASE_URL=$(TEST_DATABASE_URL) cargo test --workspace

eval:
	cargo test -p khetraah-contracts golden_fixture

build:
	cargo build --workspace --all-targets

contract:
	mkdir -p contracts/openapi apps/web/src/generated/api
	cargo run -p khetraah-contracts --bin export-openapi -- --output $(OPENAPI_SPEC)
	node contracts/scripts/check-contract.mjs --spec $(OPENAPI_SPEC) --out apps/web/src/generated/api/index.ts
	cd apps/web && npm run typecheck

smoke:
	cargo test -p khetraah-api fail_closed

deploy-staging:
	@echo "Staging deployment requires signed artifacts and approved infrastructure runbook (see Buildbook Section 8)."
	@exit 1
