.PHONY: format format-ai lint lint-ai test test-ai eval check build dev-api dev-web dev-ai

PYTHON ?= python3
AI_DIR := services/ai

format:
	cargo fmt --all -- --check

format-ai:
	ruff format $(AI_DIR)

lint: lint-ai
	cargo clippy --workspace --all-targets -- -D warnings
	cd apps/web && npm run lint

lint-ai:
	ruff check $(AI_DIR)

test: test-ai
	cargo test --workspace

test-ai:
	PYTHONPATH=$(AI_DIR) $(PYTHON) -m pytest $(AI_DIR)/tests -v

eval:
	PYTHONPATH=$(AI_DIR) $(PYTHON) -m eval.harness

check: lint test eval

build:
	cargo build --workspace
	cd apps/web && npm run build

dev-api:
	cargo run -p khetraah-api

dev-web:
	cd apps/web && npm run dev

dev-ai:
	PYTHONPATH=$(AI_DIR) $(PYTHON) -m uvicorn app.main:app --host 127.0.0.1 --port 8001 --reload
