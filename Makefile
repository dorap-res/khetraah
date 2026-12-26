.PHONY: fmt format lint test contract build check run dev-api dev-web

fmt:
	cargo fmt --all

format:
	cargo fmt --all -- --check

lint:
	cargo fmt --all -- --check
	cargo clippy --workspace --all-targets -- -D warnings
	cd apps/web && npm run lint

test:
	cargo test --workspace

contract:
	cargo test -p khetraah-adapters -- --nocapture

build:
	cargo build --workspace
	cd apps/web && npm run build

check: lint test

run: dev-api

dev-api:
	cargo run -p khetraah-api

dev-web:
	cd apps/web && npm run dev
