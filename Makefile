PYTHON ?= python3

.PHONY: format lint test eval build check migrate-check dev-api dev-web

format:
	ruff format --check src tests

lint:
	npm --prefix apps/web run check:tokens
	npm --prefix apps/web run lint
	npm --prefix apps/web run typecheck
	ruff check src tests

test:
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
	$(PYTHON) -c "from khetraah_api.main import app; print('FastAPI app OK:', app.title)"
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

check: format lint test build eval

dev-api:
	$(PYTHON) -m uvicorn khetraah_api.main:app --host 127.0.0.1 --port 8080 --reload

dev-web:
	cd apps/web && npm run dev
