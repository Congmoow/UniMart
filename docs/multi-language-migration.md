# UniMart multi-language target architecture

> Execution plan for the polyglot end state. Cost is not the constraint; final system quality is.
> Contract layer (`contracts/`) is complete and is the prerequisite for every phase below.
>
> **Implementation status:** Phases 1–6 are implemented on branch `refactor/unimart-rebrand`.
> The Node.js workspace has been deleted: `api/` serves every REST domain, `realtime/` owns WebSockets,
> `search-sync` keeps Meilisearch current, `worker/` + `codec-rust/` handle image encoding, and the
> database is now migrated by `api/cmd/migrate` (versioned SQL + `schema_migrations` + category seeding)
> instead of Prisma. The only remaining Node usage is the frontend build and repository tooling.

## Target architecture

| Layer | Final technology | Responsibility |
| --- | --- | --- |
| Browser | React 18 + TypeScript + TanStack Query + React Hook Form | UI, generated API client, form validation |
| Edge | nginx + CDN | static assets, `/api` routing, uploads caching |
| Public API | Go (`api/`) + chi + pgx + OpenAPI-generated types | all REST endpoints, auth, transactions |
| Realtime | Go WebSocket gateway + Redis Pub/Sub | chat push, online status |
| Async | Go image worker + Rust codec sidecar | image optimization, AVIF/WebP encoding |
| Search | Meilisearch + sync worker | product search, facets, ranking |
| Storage | MinIO/S3 + presigned uploads | images and avatars |
| Data | PostgreSQL 16 + enum/CHECK constraints + PgBouncer | source of truth |
| Cache/broker | Redis 7 | rate limit, token denylist, streams, pub/sub |
| Observability | OpenTelemetry + Prometheus + Grafana + Loki | metrics, traces, logs |
| CI/CD | GitHub Actions contract checks + Playwright + k6 + CodeQL/Trivy | quality and performance gates |

## Phase 1 — Go API foundation

**Scope:** new `api/` Go module; health endpoint; auth (register/login/refresh/logout/me/reset-password), products and categories endpoints. nginx routes `/api/auth`, `/api/products`, `/api/categories` to the Go service; Node keeps all other paths.

**Acceptance:**
- `go test ./...` passes in `api/`.
- Response envelope matches `contracts/openapi.yaml`; contract tests pass.
- Existing frontend auth/product flows work unchanged through nginx.
- Compose starts `api` with Postgres/Redis healthy dependencies.

## Phase 2 — complete REST migration

**Scope:** migrate orders, users, favorites, uploads, chat REST, admin. Remove Express business code; Node container is deleted from Compose. Frontend keeps the same `/api` base URL.

**Acceptance:**
- All 50+ REST routes served by Go; OpenAPI paths fully implemented.
- Backend Jest suite replaced by equivalent Go handler/service tests; contract suite green.
- Docker acceptance tests pass against the Go-only backend.

## Phase 3 — Go realtime gateway

**Scope:** Go WebSocket service, Redis Pub/Sub fanout, JWT handshake, chat message persistence via the Go API. Frontend uses WS with REST fallback.

**Acceptance:**
- Two clients receive the same message in real time; reconnect/resume works.
- WS handshake rejects revoked access tokens.
- Playwright E2E covers send/receive.

## Phase 4 — search service

**Scope:** Meilisearch indexer consuming a Postgres logical-sync/outbox or periodic sync; search endpoint in the Go API; frontend uses search suggestions, facets and typo tolerance.

**Acceptance:**
- Search results stay consistent with product mutations within the agreed SLA.
- k6 shows search latency materially below the previous `contains` query.
- Contract updated and tests pass.

## Phase 5 — storage and image pipeline

**Scope:** MinIO presigned uploads in Go API; Go worker reads from object storage; Rust sidecar encodes AVIF/WebP and preserves originals on failure.

**Acceptance:**
- Frontend uploads directly to MinIO with short-lived signatures.
- Worker emits modern formats with size comparisons logged.
- No local upload volume dependency remains.

## Phase 6 — observability and engineering

**Scope:** OTel instrumentation in Go services and frontend build; Prometheus/Grafana/Loki Compose stack; CodeQL/Trivy/govulncheck in CI; Playwright and k6 gates; Turborepo task graph.

**Acceptance:**
- Every request has a trace id visible in logs and Grafana.
- CI fails on high/critical vulnerabilities and contract drift.
- Full acceptance + performance report is reproducible with one command.

## Phase 7 — Node retirement (complete)

**Scope:** replace the Prisma/Node database bootstrap with a Go migrator, delete the Express workspace, move backend test coverage to Go, and update the frontend build/CI to the Go-only stack.

**What landed:**
- `api/cmd/migrate` + `api/internal/migrate` + embedded `api/migrations/*.sql`: waits for PostgreSQL, records `schema_migrations` (version, SHA-256 checksum, adoption flag), adopts databases that already contain every core table, refuses edited migrations, then seeds default categories.
- Compose `migrate` service now runs the Go binary; `backend/` (Express controllers/services/routes/middlewares, Jest suite, Prisma schema and migrations, `docker-entrypoint.sh`) is deleted.
- Handler test suite added in `api/internal/handler/handlers_test.go` (auth, products, orders, chat, favorites, users, admin, uploads), raising `api/internal` coverage from 11% to ~30% and `internal/handler` to ~55%.
- Root scripts/CI work in Go: `test:go`, `db:migrate`, `dev:api`, per-service CI jobs with `go test -cover`, contract drift check preserved.

**Remaining follow-ups (tracked in the README roadmap):** pgx integration tests for `api/internal/store`, response schemas in `contracts/openapi.yaml` so the frontend can be typed end-to-end from the contract, and WebSocket tests for `realtime/`.

## Execution rules

1. One phase = one atomic commit group; never mix phases in a commit.
2. Contract sources change first, then generated artifacts, then implementations.
3. Keep the frontend on `/api` throughout; nginx owns the routing switch.
4. Every phase ends with lint, typecheck, contract tests, Go tests, build and Compose config validation.
5. Rollback is a nginx routing change back to the previous service, not a data migration.
