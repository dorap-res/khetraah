.PHONY: fmt lint test contract check run

fmt:
	cargo fmt --all

lint:
	cargo fmt --all -- --check
	cargo clippy --workspace --all-targets -- -D warnings

test:
	cargo test --workspace

contract:
	cargo test -p khetraah-adapters -- --nocapture

check: lint test

run:
	cargo run -p khetraah-api
