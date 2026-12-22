# UniMart multi-language target architecture

> Execution plan for the polyglot end state. Cost is not the constraint; final system quality is.
> Contract layer (`contracts/`) is complete and is the prerequisite for every phase below.
>
> **Implementation status:** Phases 1–7 are merged on `main`, with post-audit runtime/contract hardening on `fix/refactor-audit-gaps`.
> The Node.js workspace has been deleted: `api/` serves every REST domain, `realtime/` owns WebSockets,
> `search-sync` keeps Meilisearch current, `worker/` + `codec-rust/` handle image encoding, and the
> database is migrated by `api/cmd/migrate` (versioned SQL + `schema_migrations` + category seeding)
> instead of Prisma. Direct browser-to-MinIO presigned uploads remove the shared local upload volume
> from Compose, and OpenTelemetry W3C `traceparent` propagation connects frontend, Go services, Redis
> Streams, Tempo, and Loki. The only remaining Node usage is the frontend build and repository tooling.
>
> **Verification note:** Unit tests, contract generation/drift checks, ESLint, TypeScript, Vitest,
> Rust codec test, and `docker compose config -q` pass locally.
>
> **Local runtime verification (2026-12-22):** With Docker Desktop enabled, `docker compose up --build -d`,
> `docker-acceptance.mjs` (46 checks), Playwright E2E (3 tests), k6 smoke (100% checks, p95 7.15 ms),
> Prometheus metrics, Tempo trace-by-ID, and Loki trace-correlated log queries all passed. Docker Desktop
> host port forwarding can become stale after repeated container recreation; query the observability
> APIs from the Compose network when that happens. nginx uses embedded-DNS variable `proxy_pass` so
> restarted API/realtime containers do not leave stale upstream IPs.

## Target architecture

| Layer         | Final technology                                                | Responsibility                                                                                                                                   |
| ------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Browser       | React 18 + TypeScript + Vite + W3C `traceparent`                | UI, contract-derived DTOs, presigned uploads, search suggestions & facets                                                                        |
| Edge          | nginx                                                           | static assets, `/api`, `/uploads`, `/ws`, and `/minio/` reverse proxy                                                                            |
| Public API    | Go (`api/`) + chi + pgx + OpenAPI-generated types               | all REST endpoints, auth, transactions, search facets/suggestions, presign/complete                                                              |
| Realtime      | Go WebSocket gateway + Redis Pub/Sub                            | chat push, JWT/denylist handshake, ping keepalive, origin checks                                                                                 |
| Async         | Go image worker + Rust codec sidecar                            | MinIO IO, resize/re-encode, MIME detection, AVIF/WebP encoding                                                                                   |
| Search        | Meilisearch + sync worker + async API sync                      | product search, facets, suggestions, typo tolerance, ranking rules                                                                               |
| Storage       | MinIO/S3 + presigned PUT uploads                                | images and avatars (no shared local volume in Compose)                                                                                           |
| Data          | PostgreSQL 16 + SQL migrations (`api/cmd/migrate`)              | source of truth                                                                                                                                  |
| Cache/broker  | Redis 7                                                         | rate limit, token denylist, streams, pub/sub                                                                                                     |
| Observability | OpenTelemetry + Collector + Tempo + Prometheus + Grafana + Loki | traces, metrics, trace-correlated JSON logs, provisioned dashboard                                                                               |
| CI/CD         | GitHub Actions                                                  | Go (`-race` + pgx integration), Rust codec, contracts, Vitest, Compose validate, Docker acceptance, Playwright E2E, k6, CodeQL/Trivy/govulncheck |

## Phase 1 — Go API foundation (implemented)

**Scope:** `api/` Go module; health endpoint; auth (register/login/refresh/logout/me/reset-password), products and categories endpoints.

**Acceptance:**

- `go test ./...` passes in `api/`.
- Response envelope matches `contracts/openapi.yaml`; contract tests pass.
- Existing frontend auth/product flows work through nginx.
- Compose starts `api` with Postgres/Redis healthy dependencies.

## Phase 2 — complete REST migration (implemented)

**Scope:** migrated orders, users, favorites, uploads, chat REST, admin. Deleted Express business code and Node container from Compose. Aligned `GET /api/products/latest`, `GET /api/products/my`, and admin list/statistics payloads with the frontend contract. Fixed PostgreSQL reserved-keyword `"user"` quoting in `api/internal/store/pgx_store.go`, `AdminListOrders` argument bug in `api/internal/store/pgx_social_store.go`, and `UpdateProduct` image replacement.

**Acceptance:**

- All REST routes served by Go and documented in `contracts/openapi.yaml` (`v1.1.0`) with full response schemas.
- `api/internal/handler` unit tests and `api/internal/store/pgx_integration_test.go` (run against `postgres:16-alpine` in CI via `TEST_DATABASE_URL`).
- `scripts/docker-acceptance.mjs` validates `schema_migrations` (`0001_baseline.sql`) and MinIO object readback.

## Phase 3 — Go realtime gateway (implemented)

**Scope:** Go WebSocket service, Redis Pub/Sub fanout, JWT + denylist handshake, ping keepalive, configurable origin allowlist (`ALLOWED_ORIGINS`), Prometheus counters, OTel spans, structured JSON logs. Frontend uses WS with REST fallback.

**Acceptance:**

- Unit/WS tests in `realtime/cmd/realtime/main_test.go` verify missing/invalid/revoked/forbidden rejections, origin checks, two-client broadcast, and disconnect/reconnect.
- `e2e/smoke.spec.ts` exercises two-client realtime message delivery through nginx `/ws`.

## Phase 4 — search service (implemented)

**Scope:** Meilisearch indexer (`search-sync`, default 5s interval) plus best-effort async API sync on product mutations; `GET /api/products/suggestions` and facet distribution (`categoryId`, `location`) with PostgreSQL fallback; frontend search bar suggestions and facet filter chips in `SearchResults.tsx`.

**Acceptance:**

- `EnsureIndex` configures typo tolerance, ranking rules, and faceting (`api/internal/search/meili_test.go`).
- `perf/k6-smoke.js` benchmarks `/products`, `/products?keyword=...`, `/products/suggestions`, and `/categories` with explicit p95 thresholds.

## Phase 5 — storage and image pipeline (implemented)

**Scope:** MinIO presigned PUT uploads (`POST /api/upload/presign` + `POST /api/upload/complete` with path/existence check and Redis Stream enqueue); nginx `/minio/` same-origin proxy preserving `Host` for SigV4; frontend `fileApi.uploadImage` uses direct presigned PUT with multipart `503` fallback; Go worker reuses a single MinIO client, detects MIME types by extension, propagates `traceparent`, and invokes the Rust AVIF/WebP codec sidecar.

**Acceptance:**

- `backend-uploads` shared local volume removed from `docker-compose.yml`.
- Worker keeps originals untouched when codec fails or output does not shrink.
- `codec-rust` unit test runs in CI (`rust-codec-tests`).

## Phase 6 — observability and engineering (implemented)

**Scope:** OpenTelemetry v1.47.0 SDK (`internal/telemetry`) across `api/`, `search-sync`, `realtime/`, and `worker/` with W3C `traceparent` extraction/injection and OTLP trace + structured JSON log export (`otlploghttp`) carrying `trace_id`/`span_id`; frontend `http.ts` injects W3C `traceparent`; OTel Collector (`otlphttp/loki` + `otlp/tempo`) + Tempo + Prometheus + Loki + provisioned Grafana datasources/dashboard (`observability/`); GitHub Actions runs Go tests (with Postgres service for `store` integration), Rust codec tests, contract drift check, Compose config validation, Docker acceptance, Playwright E2E, k6 smoke, and security scans (`security.yml`).

**Acceptance:**

- Every HTTP request carries `X-Request-ID` (= trace ID) and `traceparent` headers and logs structured JSON with `trace_id`/`span_id`.
- Grafana links Loki logs and Tempo traces via `trace_id`.
- CI runs on `main`, `codex/**`, `refactor/**`, and pull requests.

## Phase 7 — Node retirement (complete)

- `api/cmd/migrate` + `api/internal/migrate` + embedded `api/migrations/*.sql` replaces Prisma/Node bootstrap.
- `backend/` workspace deleted; orphaned `packages.backend` entry removed from `package-lock.json`.
- `contracts/openapi.yaml` (`v1.1.0`) documents full routes and response schemas; `packages/shared` derives DTOs from generated OpenAPI types.
- `api/internal/store/pgx_integration_test.go` and `realtime/cmd/realtime/main_test.go` added.
- `worker/go.mod` promotes `github.com/minio/minio-go/v7` to a direct dependency.

## Execution rules

1. One phase = one atomic commit group; never mix phases in a commit.
2. Contract sources change first, then generated artifacts, then implementations.
3. Keep the frontend on `/api` throughout; nginx owns the routing switch.
4. Every phase ends with lint, typecheck, contract tests, Go tests, build and Compose config validation.
5. Rollback is a nginx routing change back to the previous service, not a data migration.
