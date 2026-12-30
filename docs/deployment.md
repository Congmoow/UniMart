# Docker Deployment Guide

> Full Docker Compose setup, environment variable reference, database migration mechanism, and production checklist.

Back to README: [README.md](../README.md) | [README-zh-CN.md](../README-zh-CN.md)

---

## Docker Files

| File                          | Purpose                                                                                                                                                                                          |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `docker-compose.yml`          | Orchestrates `postgres`, `migrate`, `redis`, `api`, `realtime`, `meilisearch`, `search-sync`, `minio`, `image-worker`, `otel-collector`, `tempo`, `prometheus`, `grafana`, `loki` and `frontend` |
| `.env.docker.example`         | Environment variable template for Docker deployment                                                                                                                                              |
| `api/Dockerfile`              | Multi-stage builds of `api`, `search-sync` and `migrate` (Go)                                                                                                                                    |
| `realtime/Dockerfile`         | Multi-stage build for the Go WebSocket gateway                                                                                                                                                   |
| `worker/Dockerfile`           | Multi-stage build for the Go image-compression worker + Rust codec                                                                                                                               |
| `frontend/Dockerfile`         | Multi-stage build for the React SPA                                                                                                                                                              |
| `frontend/nginx/default.conf` | nginx config: static files + `/api`, `/uploads`, `/ws`, `/minio/` reverse proxy                                                                                                                  |
| `observability/`              | OTel Collector, Tempo, Prometheus scrape config, Grafana provisioning (datasources + dashboard), Loki config                                                                                     |

There is no Node.js runtime in the stack: all backend services are Go, the codec is Rust, and Node is only used for the frontend build and repository tooling.

---

## First-Time Setup

### 1. Copy the environment template

```bash
cp .env.docker.example .env
```

### 2. Edit `.env`

| Variable                       | Required | Description                                                                  |
| ------------------------------ | -------- | ---------------------------------------------------------------------------- |
| `POSTGRES_DB`                  | ✅       | Database name                                                                |
| `POSTGRES_USER`                | ✅       | Database user                                                                |
| `POSTGRES_PASSWORD`            | ✅       | Database password — **must change in production**                            |
| `DATABASE_URL`                 | ✅       | Full connection string; host must be `postgres` inside the compose network   |
| `JWT_SECRET`                   | ✅       | JWT signing secret — **must change in production**                           |
| `VITE_API_URL`                 | ✅       | Recommended: `/api` (proxied by nginx)                                       |
| `AUTH_COOKIE_SECURE`           | No       | `false` for local HTTP; `true` for production HTTPS                          |
| `AUTH_COOKIE_SAME_SITE`        | No       | Refresh cookie SameSite policy (default `lax`)                               |
| `DATABASE_WAIT_SECONDS`        | No       | How long the one-shot `migrate` service waits for PostgreSQL (default `60`)  |
| `REDIS_URL`                    | No       | Redis connection string; defaults to `redis://redis:6379` inside Compose     |
| `AUTH_RATE_LIMIT_WINDOW_MS`    | No       | Auth rate-limit window in ms (default `900000` = 15 minutes)                 |
| `AUTH_RATE_LIMIT_MAX_REQUESTS` | No       | Max auth requests per IP per window (default `20`)                           |
| `MEILI_MASTER_KEY`             | No       | Meilisearch master key (default `unimart-dev-master-key`)                    |
| `MEILI_INDEX`                  | No       | Meilisearch index name (default `products`)                                  |
| `SEARCH_SYNC_INTERVAL_SECONDS` | No       | Seconds between PostgreSQL → Meilisearch sync runs (default `5`)             |
| `MINIO_ENDPOINT`               | No       | MinIO endpoint inside the network (default `minio:9000`)                     |
| `MINIO_PUBLIC_ENDPOINT`        | No       | Browser-reachable host for presigned PUT signing (default `localhost`)       |
| `MINIO_PUBLIC_PREFIX`          | No       | Same-origin nginx prefix rewritten onto presigned URLs (default `/minio`)    |
| `MINIO_PUBLIC_USE_SSL`         | No       | Whether presigned URLs use HTTPS (default `false`)                           |
| `OTEL_EXPORTER_OTLP_ENDPOINT`  | No       | OTLP HTTP endpoint for traces (default `http://otel-collector:4318`)         |
| `MINIO_ACCESS_KEY`             | No       | MinIO access key                                                             |
| `MINIO_SECRET_KEY`             | No       | MinIO secret key — **must change in production**                             |
| `MINIO_BUCKET`                 | No       | Upload bucket (default `unimart-uploads`)                                    |
| `IMAGE_OPTIMIZE_STREAM`        | No       | Redis Stream for upload optimization jobs (default `unimart:image:optimize`) |
| `IMAGE_WORKER_GROUP`           | No       | Consumer group used by the Go worker (default `image-workers`)               |
| `IMAGE_MAX_WIDTH`              | No       | Images wider than this are resized, aspect ratio preserved (default `1600`)  |
| `IMAGE_JPEG_QUALITY`           | No       | JPEG re-encode quality, 1–100 (default `82`)                                 |

> `DATABASE_URL` must not contain Prisma-style query parameters such as `?schema=public`. pgx forwards unknown query parameters as PostgreSQL startup settings and the connection fails with `unrecognized configuration parameter`.

### 3. Build and start

```bash
docker compose up --build -d
```

### 4. Verify

| Service       | URL                                                                     |
| ------------- | ----------------------------------------------------------------------- |
| Frontend      | http://localhost                                                        |
| Go API        | http://localhost:8080                                                   |
| Health check  | http://localhost:8080/health                                            |
| Grafana       | http://localhost:3001                                                   |
| Prometheus    | http://localhost:9090                                                   |
| Tempo         | http://localhost:3200                                                   |
| OTel OTLP     | `localhost:4317` (gRPC) / `localhost:4318` (HTTP)                       |
| MinIO console | http://localhost:9001                                                   |
| PostgreSQL    | localhost:5432                                                          |
| Redis         | internal only (`redis:6379`)                                            |
| Meilisearch   | internal only (`http://meilisearch:7700`)                               |
| Realtime      | internal `realtime:8081`, exposed as `/ws` through nginx                |
| Image worker  | internal only (Go worker consuming the `unimart:image:optimize` stream) |

---

## Common Commands

```bash
# Stream all logs
docker compose logs -f

# Stream logs for a specific service
docker compose logs -f api
docker compose logs -f realtime
docker compose logs -f search-sync
docker compose logs -f image-worker
docker compose logs -f migrate
docker compose logs -f frontend
docker compose logs -f minio
docker compose logs -f redis
docker compose logs -f postgres

# 停止当前项目的服务并保留数据卷
docker compose down

# Restart a single service
docker compose restart api
```

Before removing disposable test volumes, verify the Compose project name and the list of volumes. The [isolated acceptance guide](testing-acceptance.md#local-full-acceptance-flow) keeps these separate from development data.

---

## Database Migration Mechanism

`migrate` is a one-shot service built from `api/Dockerfile` (`/app/migrate`). Every stack start runs it before `api`, `realtime` and `search-sync` become healthy:

1. **Wait for PostgreSQL** — retries until the database answers or `DATABASE_WAIT_SECONDS` elapses.
2. **Ensure metadata** — creates `schema_migrations` (`version`, `checksum`, `adopted`, `applied_at`) when missing.
3. **Adopt legacy databases** — if no migration is recorded but every core table already exists (the state produced by the old Prisma bootstrap), the baseline is recorded as applied with `adopted = true` instead of being replayed. A partially initialized database without history aborts loudly.
4. **Verify checksums** — a migration file changed after it was applied fails the run; adopted rows are exempt because legacy schemas may differ.
5. **Apply pending migrations** — each `api/migrations/*.sql` file runs inside its own transaction and is recorded with its SHA-256 checksum.
6. **Seed categories** — default product categories are inserted with `INSERT ... ON CONFLICT (name) DO NOTHING`.

After the schema is current, `api`, `realtime` and `search-sync` start and nginx begins serving traffic.

### Manually re-run migrations

```bash
docker compose run --rm --entrypoint /app/migrate migrate
```

### Preflight for existing databases

`0003_order_integrity_and_contact_snapshot.sql` adds the contact snapshot columns and a partial unique index for one active order per product. Before applying it to an adopted or long-lived database, inspect active duplicates and stop for business review if any are found.

```sql
SELECT product_id, COUNT(*) AS active_orders
FROM orders
WHERE status IN ('PENDING', 'SHIPPED')
GROUP BY product_id
HAVING COUNT(*) > 1;
```

Resolve the returned orders through the normal business process and take a backup before retrying the migration. The migration fails and rolls back when duplicates remain. It does not cancel orders or choose a surviving row automatically. Never edit an already-recorded migration file. Add a new migration for a later schema change so the checksum history remains valid.

The following `0004_order_reports.sql` migration creates the durable `order_report` table with order/user foreign keys and administrator paging indexes. Existing reports are preserved by normal backups and restart flows.

### Adding a migration

1. Add the next lexical migration under `api/migrations/` (for example, `0005_<description>.sql`).
2. The file is embedded into the binary with `go:embed`, so only a rebuild is required — no extra volume or shell step.
3. Never edit a migration that has already been applied; checksums are verified on the next startup.

---

## Service Architecture

```
Browser
  │
  ▼
nginx (port 80)
  ├── /* → frontend/dist/ (static files)
  ├── /api/*, /uploads/* → api:8080
  └── /ws → realtime:8081
        │
        ├──► Go API (8080): all REST domains, MinIO presigned uploads, image stream jobs
        ├──► Go realtime gateway (8081): WebSocket handshake (JWT) + Redis Pub/Sub fanout
        ├──► PostgreSQL (5432, internal): source of truth, SQL migrations
        ├──► Redis (6379, internal): rate limiting, access-token denylist, image stream, chat pub/sub
        ├──► Meilisearch (7700, internal): product index, refreshed by search-sync
        ├──► MinIO (9000, internal): upload objects + console on 9001
        ├──► Go image worker: XREADGROUP from Redis Stream, writes via MinIO, calls the Rust codec
        └──► migrate (one-shot): schema + seed before the services start
```

- The frontend container only serves static assets and proxies API calls — it does **not** run the Vite dev server in production
- Uploads go to MinIO through presigned PUT URLs (`/api/upload/presign`); the API keeps a local `UPLOAD_DIR` fallback and serves `/uploads/*` from MinIO when object storage is configured
- The `minio` service runs the maintained community fork `pgsty/minio`: upstream MinIO archived the project, removed its Docker Hub repository and stopped serving anonymous quay.io pulls. The fork keeps the same env vars, `server` command, `/data` layout and web console, so the API and worker talk to it unchanged
- The API submits image optimization jobs to Redis Streams. The worker resizes oversized JPEG and PNG images and uses the Rust codec for alternative formats. For permanent or exhausted failures, it writes to `unimart:image:optimize:dead` before acknowledging the source message. A failed write leaves the job pending for recovery and increments `unimart_worker_dead_letter_failures_total`.
- GIF/WebP uploads are passed through untouched (animation-safe); Redis or MinIO failures never fail an upload
- `search-sync` uses an `updated_at` watermark and deduplicates product versions in a two-second overlap. Full reconciliation indexes non-deleted products. Public search and suggestions verify hits against PostgreSQL and repeat the query against the database if a hit is missing or no longer on sale.
- PostgreSQL port `5432` is mapped to the host for local inspection; restrict or remove this mapping in production
- Redis is **not published to the host** in `docker-compose.yml`; it only serves the Compose network
- The API keys rate limits on `X-Forwarded-For`; nginx sets the header, so limiters track the real client IP

---

## Production Checklist

- [ ] Replace all sample passwords and secrets (`POSTGRES_PASSWORD`, `JWT_SECRET`, `MINIO_SECRET_KEY`, `MEILI_MASTER_KEY`)
- [ ] Set `AUTH_COOKIE_SECURE=true` for HTTPS environments
- [ ] Do **not** expose port `5432` publicly
- [ ] Point MinIO at persistent storage (or replace it with an S3 bucket) and back up `MINIO_BUCKET`
- [ ] For TLS, place a cloud load balancer or upstream reverse proxy in front of nginx
- [ ] Keep `VITE_API_URL=/api` to use the same-origin proxy; switching to an external URL requires a full image rebuild
- [ ] Pin image tags for `postgres`, `redis`, `meilisearch`, `minio` and the Grafana stack used in production

---

## Troubleshooting

| Issue                                                          | Solution                                                                                                                                                            |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Port conflict (80 / 8080 / 5432 / 9000)                        | Free the port or update host port mappings in `docker-compose.yml`                                                                                                  |
| `migrate` exits with "database is partially initialized"       | The database has some but not all core tables and no migration history; restore it from a backup or start from an empty database                                    |
| `migrate` exits with "was modified after being applied"        | A previously applied SQL file was edited; revert the change or add a new migration instead                                                                          |
| `migrate` cannot reach PostgreSQL                              | Confirm `DATABASE_URL` host is `postgres` (not `localhost`) and raise `DATABASE_WAIT_SECONDS`                                                                       |
| API fails with `unrecognized configuration parameter "schema"` | Remove `?schema=public` from `DATABASE_URL` (Prisma-only parameter)                                                                                                 |
| All users share one rate-limit bucket                          | Ensure nginx forwards `X-Forwarded-For` and that no extra proxy overwrites it                                                                                       |
| Uploaded images are not compressed                             | Check `docker compose logs image-worker`; confirm the worker is healthy, `REDIS_URL` points to `redis`, and the upload is JPEG/PNG (GIF/WebP are skipped by design) |
| Some jobs appear in `unimart:image:optimize:dead`              | Inspect the `error` field (corrupt image, missing file, path validation). Uploads themselves remain available unchanged                                             |
| Search results look stale                                      | Check `docker compose logs search-sync`; confirm Meilisearch is reachable and `SEARCH_SYNC_INTERVAL_SECONDS` is set as expected                                     |
| Frontend API not working                                       | Keep `VITE_API_URL=/api`; changing to an external URL requires rebuilding the frontend image                                                                        |
| WebSocket chat does not connect                                | Verify nginx `/ws` proxy headers for `Upgrade`/`Connection` and that the access token is still valid                                                                |
| `schema_migrations` missing after start                        | The `migrate` service did not run; check `docker compose logs migrate` and re-run it manually                                                                       |
