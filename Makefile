.PHONY: format lint test build dev-api dev-web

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

dev-api:
	cargo run -p khetraah-api

dev-web:
	cd apps/web && npm run dev
