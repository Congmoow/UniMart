# Testing & Acceptance Guide

> Detailed breakdown of the multi-layer test suite, acceptance commands, report locations, and CI/Gitee Go configuration.

Back to README: [README.md](../README.md) | [README-zh-CN.md](../README-zh-CN.md)

---

## Test Layers

### Layer 1 — Go service tests

| Service | Command | Coverage focus |
| ------- | ------- | -------------- |
| `api/` | `cd api && go test ./...` | JWT/session lifecycle (`internal/auth`), handler contracts for auth, products, users, favorites, orders, chat, admin and uploads (`internal/handler`), Meilisearch client (`internal/search`), migration runner (`internal/migrate`) |
| `worker/` | `cd worker && go test ./...` | image resize/compression, no-op guard, path traversal rejection, corrupt-file safety, Redis Stream event contract |
| `realtime/` | `cd realtime && go test ./...` | gateway wiring (WebSocket behaviour is covered by the Playwright smoke suite) |

Handler tests use in-memory `store.Store` doubles, so no database is required. SQL-heavy code in `api/internal/store` is not unit tested yet — pgx integration tests are tracked in the README roadmap.

### Layer 2 — Frontend tests

| Tool | Key directories |
| ---- | --------------- |
| Vitest 1 + Testing Library | `frontend/src/components/__tests__/`, `pages/__tests__/`, `lib/__tests__/`, `api/__tests__/` |

Goal: catch regressions in component rendering, user interactions, form validation and API request shaping before they reach the Docker stack.

### Layer 3 — Contract tests

| Tool | Files |
| ---- | ----- |
| `node --test` + Ajv 2020 | `contracts/__tests__/contract.test.mjs` |

Validates that `contracts/openapi.yaml` still exposes the documented surface, that request examples satisfy both the OpenAPI schemas and the Zod schemas in `@unimart/shared`, and that generated TS/Go artifacts match the versioned event schema. `npm run check:contracts` re-runs generation and fails if the committed artifacts drifted.

### Layer 4 — Docker API regression

Entry point: `scripts/docker-acceptance.mjs`
Root command: `npm run test:acceptance`

Spins up the Compose stack (nginx, Go API, realtime, PostgreSQL, Redis, Meilisearch, MinIO, worker) and issues HTTP requests from the client side to validate:

- `/api` and `/uploads` proxy routing through nginx
- Authentication (register, login, token refresh)
- Product creation, file upload
- Order creation and status transitions
- Data persistence across container restarts

### Layer 5 — Browser and performance smoke

| Tool | Command | Scope |
| ---- | ------- | ----- |
| Playwright | `npm run test:e2e` | loads the app through nginx, checks the home/marketplace rendering and the auth modal |
| k6 | `k6 run perf/k6-smoke.js` | search/API latency smoke against a running stack |

---

## Local Full Acceptance Flow

Run in the repository root in order:

```bash
npm ci
npm run lint
npm run typecheck
npm run check:contracts
npm run test:go
npm run test:contract
npm run test:coverage:frontend
npm run build
docker compose --env-file .env.docker.example up --build -d
npm run test:acceptance
docker compose --env-file .env.docker.example down -v --remove-orphans
```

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

# Browser smoke
npm run test:e2e
```

### Notes on composite commands

| Command                                        | What it does                                                                    |
| ---------------------------------------------- | ------------------------------------------------------------------------------- |
| `npm run test:code`                            | `test:acceptance-report` + `test:contract` + `test:coverage:frontend`            |
| `npm run test:all`                             | `test:go` + `test:code`                                                          |
| `npm run test:ci`                              | lint + typecheck + contract drift + `test:code` + build (used by CI)             |
| `npm run test:acceptance-report`               | Validates acceptance report helper success/failure paths                         |
| `npm --workspace unimart-frontend run test:ci` | Frontend coverage + JUnit XML via Vitest                                         |

---

## Coverage

| Area | Gate | Notes |
| ---- | ---- | ----- |
| Frontend | statements / lines / functions ≥ 80%, branches ≥ 70% | Applies to the modules explicitly listed in `frontend/vitest.config.ts` (entry point, key components, lib helpers) |
| Go services | reported, not gated | `go test -cover ./...` runs per service in CI; the highest-coverage packages today are `worker/internal/imageproc`, `worker/internal/contract`, `api/internal/auth` and `api/internal/handler` |

---

## Report Artifacts

| Artifact                  | Path                                                                        |
| ------------------------- | --------------------------------------------------------------------------- |
| Frontend coverage HTML    | `frontend/coverage/index.html`                                              |
| Frontend LCOV             | `frontend/coverage/lcov.info`                                               |
| Frontend Cobertura XML    | `frontend/coverage/cobertura-coverage.xml`                                  |
| Frontend JUnit XML        | `frontend/reports/frontend-junit.xml`                                       |
| Docker acceptance JSON    | `reports/acceptance-report.json`                                            |
| Docker acceptance summary | `reports/acceptance-summary.md`                                             |
| Docker logs               | `reports/docker/compose.log`, `reports/docker/postgres.log`, `reports/docker/api.log`, `reports/docker/realtime.log`, `reports/docker/frontend.log` |
| Code-level summary        | `reports/code-level-tests-summary.txt`                                      |

---

## GitHub Actions CI

Config: `.github/workflows/ci.yml`

| Job                   | Trigger                         | Steps                                                                                  |
| --------------------- | ------------------------------- | -------------------------------------------------------------------------------------- |
| `go-api-tests`        | push / PR                       | `gofmt` check → `go vet` → `go test -cover` in `api/`                                   |
| `go-realtime-tests`   | push / PR                       | `gofmt` check → `go vet` → `go test -cover` in `realtime/`                              |
| `go-worker-tests`     | push / PR                       | `gofmt` check → `go vet` → `go test -cover` in `worker/`                                |
| `code-level-tests`    | push / PR                       | lint → typecheck → contract drift → contract + frontend tests → build; uploads `reports/frontend` |
| `customer-regression` | after `code-level-tests` passes | Docker Compose full-stack regression; uploads `reports/acceptance*`, `reports/docker*`   |

---

## Gitee Go Pipelines

| File                              | Description                                                     |
| --------------------------------- | --------------------------------------------------------------- |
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
- The script assumes fixed local ports and the default compose project name — not suitable for parallel runs on the same machine
- Test data (accounts, products, orders, uploads) persists in test volumes unless `docker compose down -v` is run
- Local Docker acceptance relies on `AUTH_COOKIE_SECURE=false` (HTTP); not equivalent to production HTTPS
- Go tests in `api/internal/store` require a database and are not part of the default suite yet
