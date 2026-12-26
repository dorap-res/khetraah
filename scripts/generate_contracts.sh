#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "==> 1. Exporting OpenAPI 3.1.0 & JSON Schemas from crates/contracts and validating KR-001"
cargo run --quiet -p contracts --bin export_contracts

echo "==> 2. Generating Python Pydantic v2 models for services/ai (extra='forbid')"
mkdir -p services/ai/models
datamodel-codegen \
  --input contracts/schemas/interpretation.schema.json \
  --input-file-type jsonschema \
  --output services/ai/models/generated.py \
  --output-model-type pydantic_v2.BaseModel \
  --extra-fields forbid \
  --use-standard-collections \
  --use-union-operator \
  --target-python-version 3.11 \
  --disable-timestamp

echo "==> 3. Generating TypeScript API types for apps/web from OpenAPI 3.1.0"
mkdir -p apps/web/src/generated
npm --prefix apps/web run --silent generate:api

echo "==> Contract generation complete."
