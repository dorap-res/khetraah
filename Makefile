.PHONY: dev lint format test eval check

PYTHON ?= python3
AI_DIR := services/ai

dev:
	PYTHONPATH=$(AI_DIR) $(PYTHON) -m uvicorn app.main:app --host 127.0.0.1 --port 8001 --reload

lint:
	ruff check $(AI_DIR)

format:
	ruff format $(AI_DIR)

test:
	PYTHONPATH=$(AI_DIR) $(PYTHON) -m pytest $(AI_DIR)/tests -v

eval:
	PYTHONPATH=$(AI_DIR) $(PYTHON) -m eval.harness

check: lint test eval
