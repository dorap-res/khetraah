PYTHON ?= python3

.PHONY: format lint test eval build check dev-api dev-web

format:
	cargo fmt --all -- --check
	ruff format --check src tests

lint:
	cargo clippy --workspace --all-targets -- -D warnings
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

check: format lint test build eval

dev-api:
	cargo run -p khetraah-api

dev-web:
	cd apps/web && npm run dev
