# Agent & Developer Guide

## Branching & Pull Requests

- Target all pull requests against the `develop` branch unless explicitly instructed otherwise.
- Never commit real database credentials or secrets; use `.env.example` as a reference for local environment variables.

## Local CI Checks

Run these checks locally before pushing changes. They mirror the jobs in `.github/workflows/ci.yml`:

### Rust & Web Checks

```bash
# Check Rust formatting
make format

# Run Rust clippy and web ESLint
make lint

# Run web TypeScript typecheck
cd apps/web && npm run typecheck

# Run Rust workspace tests
make test

# Build Rust workspace and Next.js web app
make build
```

### SQL Migration & Constraint Validation (`make migrate-check`)

`make migrate-check` applies all `db/migrations/*.sql` files in lexical order using `psql -v ON_ERROR_STOP=1` and runs `db/tests/smoke_compliance_gates.sql` against a clean PostgreSQL 16 database.

1. Start an ephemeral local PostgreSQL 16 instance (if you do not already have a clean database running):

```bash
docker run --rm --name khetraah-pg-check \
  -e POSTGRES_USER=khetraah_local \
  -e POSTGRES_PASSWORD=khetraah_local \
  -e POSTGRES_DB=khetraah_pilot \
  -p 5432:5432 \
  -d postgres:16
```

2. Export `DATABASE_URL` using the format in `.env.example` and run `make migrate-check`:

```bash
export DATABASE_URL=postgres://khetraah_local:khetraah_local@127.0.0.1:5432/khetraah_pilot
make migrate-check
```

3. Stop the temporary container when finished:

```bash
docker stop khetraah-pg-check
```
