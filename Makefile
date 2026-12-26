.PHONY: contract format lint test build migrate dev-api dev-web

SHELL := /usr/bin/env bash

contract:
	./scripts/generate_contracts.sh

format:
	cargo fmt --all

lint:
	cargo fmt --all -- --check
	cargo clippy --workspace --all-targets -- -D warnings
	cd apps/web && npm run lint

test:
	cargo test --workspace
	cd services/ai && PYTHONPATH=. python3 -m pytest -q
	cd apps/web && npm run typecheck

build:
	cargo build --workspace
	cd apps/web && npm run build

migrate:
	sqlx migrate run --source db/migrations

dev-api:
	cargo run -p khetraah-api

dev-web:
	cd apps/web && npm run dev
