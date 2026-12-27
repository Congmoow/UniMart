# Testing & Acceptance Guide

> Detailed breakdown of the multi-layer test suite, acceptance commands, report locations, and CI/Gitee Go configuration.

Back to README: [README.md](../README.md) | [README-zh-CN.md](../README-zh-CN.md)

---

## Test Layers

### Layer 1 — Go service tests

| Service       | Command                                | Coverage focus                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `api/`        | `cd api && go test ./...`              | JWT/session lifecycle (`internal/auth`), config parsing (`internal/config`), handler contracts for auth, products, users, favorites, orders, chat, admin, uploads and order reports (`internal/handler`), Meilisearch POST/facet/delete client (`internal/search`), migration runner (`internal/migrate`), transactional order/contact snapshots, active-order protection and PostgreSQL integration tests (`internal/store/pgx_integration_test.go` when `TEST_DATABASE_URL` is set) |
| `worker/`     | `cd worker && go test ./...`           | image resize/compression, no-op guard, path traversal rejection, corrupt-file safety, Redis Stream event contract, OTLP log/trace telemetry                                                                                                                                                                                                                                                                                                                                           |
| `realtime/`   | `cd realtime && go test ./...`         | WebSocket JWT/denylist/session auth, origin allowlist, two-client broadcast, disconnect/reconnect, OTLP log/trace telemetry                                                                                                                                                                                                                                                                                                                                                           |
| `codec-rust/` | `cd codec-rust && cargo test --locked` | AVIF and WebP encoding sidecar                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

Handler tests use in-memory `store.Store` doubles so they run fast without a database; SQL queries and concurrent oversell protection in `api/internal/store` are verified by `pgx_integration_test.go` against `postgres:16-alpine` in CI (and locally when `TEST_DATABASE_URL` is set).

### Layer 2 — Frontend tests

| Tool                       | Key directories                                                                              |
| -------------------------- | -------------------------------------------------------------------------------------------- |
| Vitest 1 + Testing Library | `frontend/src/components/__tests__/`, `pages/__tests__/`, `lib/__tests__/`, `api/__tests__/` |

Goal: catch regressions in component rendering, user interactions, form validation and API request shaping before they reach the Docker stack.

### Layer 3 — Contract tests

| Tool                     | Files                                   |
| ------------------------ | --------------------------------------- |
| `node --test` + Ajv 2020 | `contracts/__tests__/contract.test.mjs` |

Validates that `contracts/openapi.yaml` still exposes the documented surface, that request examples satisfy both the OpenAPI schemas and the Zod schemas in `@unimart/shared`, and that generated TS/Go artifacts match the versioned event schema. `npm run check:contracts` re-runs generation and fails if the committed artifacts drifted.

### Layer 4 — Docker API regression

Entry point: `scripts/docker-acceptance.mjs`
Root command: `npm run test:acceptance`

The runner issues HTTP requests against an already running Compose stack and checks the following behavior.

- `/api`, `/uploads`, and `/minio/` proxy routing through nginx
- Authentication (register, login, refresh cookie exchange, logout revocation)
- Presigned direct MinIO upload, `/uploads` 404 on missing keys, and `Accept: image/avif,image/webp` content negotiation
- Extended user profile persistence (`campus`, `major`, `grade`, `bio`)
- Product creation, Meilisearch facets, typo-tolerant search, and suggestions
- Chat session hydration, `IMAGE` message persistence, and read receipts
- Hydrated order lists, order creation, and status transitions
- Contact and remark snapshots, order-scoped chat sessions and creation of an order report with a tracking ID
- Rejection of manual relisting while a product is reserved
- Data persistence across container restarts

### Layer 5 — Browser and performance smoke

| Tool       | Command                                                 | Scope                                                                                                                                        |
| ---------- | ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Playwright | `E2E_BASE_URL=http://127.0.0.1:<port> npm run test:e2e` | loads the app through nginx, checks auth, private-account switching, exact order chat participants, report submission, and the realtime path |
| k6         | `k6 run perf/k6-smoke.js`                               | search/API latency smoke against a running stack                                                                                             |

---

## Local Full Acceptance Flow

Run in the repository root in an isolated Compose project. The acceptance overlay publishes only the frontend entry point and keeps PostgreSQL, Redis, MinIO and Meilisearch private. Do not point browser tests at an unrelated stack that happens to be listening on `localhost`.

```bash
npm ci
npm run lint
npm run typecheck
npm run check:contracts
npm run test:go
npm run test:contract
npm run test:coverage:frontend
npm run build
export COMPOSE_PROJECT_NAME="unimart-acceptance-${RANDOM}-$$"
export UNIMART_ACCEPTANCE_PORT="${UNIMART_ACCEPTANCE_PORT:-18080}"
export COMPOSE_FILE="docker-compose.yml:docker-compose.acceptance.yml"
export DOCKER_ACCEPTANCE_FRONTEND_URL="http://127.0.0.1:${UNIMART_ACCEPTANCE_PORT}"
export DOCKER_ACCEPTANCE_BACKEND_URL="$DOCKER_ACCEPTANCE_FRONTEND_URL"
export E2E_BASE_URL="$DOCKER_ACCEPTANCE_FRONTEND_URL"
docker compose --env-file .env.docker.example up -d --build --wait frontend realtime image-worker search-sync
npm run test:acceptance
E2E_BASE_URL="$DOCKER_ACCEPTANCE_FRONTEND_URL" npm run test:e2e
BASE_URL="$DOCKER_ACCEPTANCE_FRONTEND_URL/api" npm run perf:smoke
BASE_URL="$DOCKER_ACCEPTANCE_FRONTEND_URL/api" npm run perf:mixed
docker compose --env-file .env.docker.example down
```

The equivalent PowerShell commands use a semicolon to separate the Compose filenames.

```powershell
$env:COMPOSE_PROJECT_NAME = "unimart-acceptance-" + [guid]::NewGuid().ToString('N').Substring(0, 10)
$env:UNIMART_ACCEPTANCE_PORT = if ($env:UNIMART_ACCEPTANCE_PORT) { $env:UNIMART_ACCEPTANCE_PORT } else { '18080' }
$env:COMPOSE_FILE = 'docker-compose.yml;docker-compose.acceptance.yml'
$env:DOCKER_ACCEPTANCE_FRONTEND_URL = "http://127.0.0.1:$env:UNIMART_ACCEPTANCE_PORT"
$env:DOCKER_ACCEPTANCE_BACKEND_URL = $env:DOCKER_ACCEPTANCE_FRONTEND_URL
$env:E2E_BASE_URL = $env:DOCKER_ACCEPTANCE_FRONTEND_URL
docker compose --env-file .env.docker.example up -d --build --wait frontend realtime image-worker search-sync
npm run test:acceptance
$env:BASE_URL = "$env:DOCKER_ACCEPTANCE_FRONTEND_URL/api"
npm run perf:smoke
npm run perf:mixed
npm run test:e2e
docker compose --env-file .env.docker.example down
```

The acceptance runner creates accounts, products, orders, uploads and feedback records, and it restarts services to check persistence. Keep `COMPOSE_PROJECT_NAME` and `UNIMART_ACCEPTANCE_PORT` unique when another UniMart stack is running. The runner and its child processes inherit `DOCKER_ACCEPTANCE_FRONTEND_URL`, `DOCKER_ACCEPTANCE_BACKEND_URL`, `E2E_BASE_URL` and `BASE_URL`. Inspect the project and its volumes before any separate cleanup. Do not run a volume-deleting cleanup command against an existing development or production project.

### Per-layer commands

```bash
# Go services
npm run test:go            # api/ + realtime/ + worker/
npm run test:api
npm run test:realtime
npm run test:worker

# Contracts
npm run test:contract
npm run check:contracts

# Frontend
npm run test:frontend
npm run test:coverage:frontend

# Docker regression
npm run test:acceptance

# Browser and interaction regression
E2E_BASE_URL=http://127.0.0.1:18080 npm run test:e2e
```

### Notes on composite commands

| Command                                        | What it does                                                          |
| ---------------------------------------------- | --------------------------------------------------------------------- |
| `npm run test:code`                            | `test:acceptance-report` + `test:contract` + `test:coverage:frontend` |
| `npm run test:all`                             | `test:go` + `test:code`                                               |
| `npm run test:ci`                              | lint + typecheck + contract drift + `test:code` + build (used by CI)  |
| `npm run test:acceptance-report`               | Validates acceptance report helper success/failure paths              |
| `npm --workspace unimart-frontend run test:ci` | Frontend coverage + JUnit XML via Vitest                              |

---

## Coverage

| Area        | Gate                                                 | Notes                                                                                                                                                                                          |
| ----------- | ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frontend    | statements / lines / functions ≥ 80%, branches ≥ 70% | The thresholds apply to the five core files grouped in `frontend/vitest.config.ts`. The same report measures pages, admin components and other application code under `src/`.                  |
| Go services | reported, not gated                                  | `go test -cover ./...` runs per service in CI; the highest-coverage packages today are `worker/internal/imageproc`, `worker/internal/contract`, `api/internal/auth` and `api/internal/handler` |

---

## Report Artifacts

| Artifact                  | Path                                                                                                                                                |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frontend coverage HTML    | `frontend/coverage/index.html`                                                                                                                      |
| Frontend LCOV             | `frontend/coverage/lcov.info`                                                                                                                       |
| Frontend Cobertura XML    | `frontend/coverage/cobertura-coverage.xml`                                                                                                          |
| Frontend JUnit XML        | `frontend/reports/frontend-junit.xml`                                                                                                               |
| Docker acceptance JSON    | `reports/acceptance-report.json`                                                                                                                    |
| Docker acceptance summary | `reports/acceptance-summary.md`                                                                                                                     |
| Docker logs               | `reports/docker/compose.log`, `reports/docker/postgres.log`, `reports/docker/api.log`, `reports/docker/realtime.log`, `reports/docker/frontend.log` |
| Code-level summary        | `reports/code-level-tests-summary.txt`                                                                                                              |

---

## GitHub Actions CI

Config: `.github/workflows/ci.yml`

| Job                   | Trigger                         | Steps                                                                                             |
| --------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------- |
| `go-api-tests`        | push / PR                       | `gofmt` check → `go vet` → `go test -cover` in `api/`                                             |
| `go-realtime-tests`   | push / PR                       | `gofmt` check → `go vet` → `go test -cover` in `realtime/`                                        |
| `go-worker-tests`     | push / PR                       | `gofmt` check → `go vet` → `go test -cover` in `worker/`                                          |
| `code-level-tests`    | push / PR                       | lint → typecheck → contract drift → contract + frontend tests → build; uploads `reports/frontend` |
| `customer-regression` | after `code-level-tests` passes | Docker Compose full-stack regression; uploads `reports/acceptance*`, `reports/docker*`            |

---

## Gitee Go Pipelines

| File                              | Description                                                      |
| --------------------------------- | ---------------------------------------------------------------- |
| `.workflow/quality-gate.yml`      | Code-level quality gate (lint, typecheck, contract, test, build) |
| `.workflow/docker-regression.yml` | Quality gate → Docker client-side regression                     |

Both pipelines upload `./reports` to artifact repository `unimart-test-reports`.

**Required manual steps in the Gitee web UI (not automatable from repo config):**

1. Create the `unimart-test-reports` artifact repository in Gitee Go, or update `artifactRepository` in the YAML files to match an existing repo
2. Enable pipelines after committing the workflow files
3. Configure branch protection on `main`: require PR, set pipeline status as merge prerequisite

### Docker runner prerequisites

- Docker Engine installed with `docker compose` subcommand available
- Ports `80`, `8080`, `5432` and `9000` free on the runner
- Node.js 20+ (for `fetch`, `File`, `FormData`, `AbortSignal.timeout` in the acceptance script)
- Access to `.env.docker.example` in the repo root
- Prefer a self-hosted Docker runner on Gitee Go; shared runners without a Docker daemon will fail the Docker regression layer

### Known limitations

- Docker API regression covers the HTTP delivery chain only; no visual regression or DOM interaction checks (Playwright covers the browser smoke path separately)
- The default script values target the local stack. For parallel or shared machines, set a unique `COMPOSE_PROJECT_NAME`, explicit `DOCKER_ACCEPTANCE_*` URLs, and `E2E_BASE_URL` before running the stack
- Test data (accounts, products, orders, uploads) persists in test volumes. Use a unique Compose project for acceptance and inspect its volumes before any cleanup
- Local Docker acceptance relies on `AUTH_COOKIE_SECURE=false` (HTTP); not equivalent to production HTTPS
- Go integration tests in `api/internal/store` skip automatically when `TEST_DATABASE_URL` is unset (CI provides a `postgres:16-alpine` service container)
