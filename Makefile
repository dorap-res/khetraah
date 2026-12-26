PYTHON := services/ai/.venv/bin/python
PYTEST := services/ai/.venv/bin/pytest
RUFF := services/ai/.venv/bin/ruff
MYPY := services/ai/.venv/bin/mypy
UVICORN := services/ai/.venv/bin/uvicorn

export PYTHONPATH := .

.PHONY: install format lint typecheck test eval dev smoke

install:
	cd services/ai && uv venv .venv --python 3.12 && uv pip install --python .venv/bin/python -e ".[dev]"

format:
	$(RUFF) format services/ai

lint:
	$(RUFF) check services/ai
	$(RUFF) format --check services/ai

typecheck:
	$(MYPY) --config-file services/ai/pyproject.toml services/ai

test:
	$(PYTEST) -c services/ai/pyproject.toml services/ai/tests

eval:
	$(PYTHON) -m services.ai.eval.harness

dev:
	$(UVICORN) services.ai.app.main:app --host 127.0.0.1 --port 8081 --reload

smoke:
	$(PYTHON) -c "from fastapi.testclient import TestClient; from services.ai.app.main import app; r = TestClient(app).get('/health'); assert r.status_code == 200, r.text; print(r.json())"
