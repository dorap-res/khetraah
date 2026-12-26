.PHONY: contract format lint test build migrate

SHELL := /usr/bin/env bash

contract:
	./scripts/generate_contracts.sh

format:
	cargo fmt --all

lint:
	cargo fmt --all -- --check
	cargo clippy --workspace --all-targets -- -D warnings

test:
	cargo test -p contracts
	cd services/ai && python3 -m pytest -q
	cd apps/web && npm run typecheck

build:
	cargo build --workspace

migrate:
	sqlx migrate run --source db/migrations
