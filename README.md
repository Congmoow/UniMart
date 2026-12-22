# UniMart

<p align="center">
  <strong>A campus second-hand trading platform with a polyglot backend</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white" alt="TypeScript"/>
  <img src="https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black" alt="React"/>
  <img src="https://img.shields.io/badge/Vite-5-646CFF?logo=vite&logoColor=white" alt="Vite"/>
  <img src="https://img.shields.io/badge/Go-1.26-00ADD8?logo=go&logoColor=white" alt="Go"/>
  <img src="https://img.shields.io/badge/Rust-codec-B7410E?logo=rust&logoColor=white" alt="Rust"/>
  <img src="https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white" alt="PostgreSQL"/>
  <img src="https://img.shields.io/badge/Redis-7-DC382D?logo=redis&logoColor=white" alt="Redis"/>
  <img src="https://img.shields.io/badge/Meilisearch-1.13-FF5CAA?logo=meilisearch&logoColor=white" alt="Meilisearch"/>
  <img src="https://img.shields.io/badge/MinIO-S3-005C99?logo=minio&logoColor=white" alt="MinIO"/>
  <img src="https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white" alt="Docker"/>
  <img src="https://img.shields.io/badge/GitHub_Actions-CI-2088FF?logo=githubactions&logoColor=white" alt="GitHub Actions"/>
</p>

**Language:** English | [简体中文](./README-zh-CN.md)

---

## Table of Contents

- [Overview](#overview)
- [Screenshots](#screenshots)
- [Engineering Highlights](#engineering-highlights)
- [Features](#features)
- [Tech Stack](#tech-stack)
- [Architecture](#architecture)
- [Directory Structure](#directory-structure)
- [Quick Start](#quick-start)
- [Docker Deployment](#docker-deployment)
- [Testing & Quality](#testing--quality)
- [CI/CD](#cicd)
- [Database Design](#database-design)
- [Roadmap](#roadmap)
- [Resume Description](#resume-description)
- [License](#license)

---

## Overview

UniMart is a second-hand goods trading platform for university students. Users can list idle items, browse the marketplace, filter by category or keyword, complete transactions, manage orders, and communicate with the other party through in-app messaging.

**This is not a simple front-end demo.** It is a complete full-stack project featuring:

- **Frontend/backend separation** — React SPA talks to a Go REST API over `/api` via nginx, with JWT access tokens in memory and a refresh cookie
- **Shared contract layer** — `contracts/openapi.yaml` is the REST source of truth; TypeScript and Go types are generated from it, and `packages/shared` keeps Zod schemas and DTOs aligned with the frontend
- **Polyglot backend** — Go API (chi + pgx), Go WebSocket gateway (Redis Pub/Sub), Go search sync worker (Meilisearch), Go image worker with a Rust AVIF/WebP codec sidecar; there is no Node runtime in production
- **Database-driven** — PostgreSQL 16 with versioned SQL migrations applied by a Go migrator, indexed queries, and idempotent category seeding
- **Multi-layer testing** — Go unit/handler tests for every service, Vitest for frontend logic, contract tests (`node --test` + Ajv), and Docker API regression
- **Containerized deployment** — Docker Compose orchestrates nginx, the Go services, Meilisearch, MinIO, Redis, PostgreSQL and the observability stack; one command brings up everything locally

---

## Screenshots

### Home

![Home](docs/images/HomePage.png)

### Marketplace

![Marketplace](docs/images/ProductList.png)

### Publish Product

![Publish](docs/images/PublishPage.png)

### Admin Dashboard

![Admin](docs/images/BackgroundManagement.png)

**Four-layer automated quality gate:**

| Layer                        | Tool                          | Coverage                                                                                                                                   |
| ---------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Go API                       | `go test ./...` (`api/`)      | Auth/token lifecycle, handler contracts for every domain, Meilisearch client, config parsing, migrator, and pgx integration tests          |
| Go realtime gateway          | `go test ./...` (`realtime/`) | WebSocket handshake/JWT/denylist, origin allowlist, two-client broadcast, disconnect/reconnect, OTLP telemetry                             |
| Go image worker & Rust codec | `go test` + `cargo test`      | Resize/compression, no-op guard, path traversal rejection, corrupt-file safety, event contract validation, AVIF/WebP codec sidecar         |
| Frontend component/logic     | Vitest 1 + Testing Library    | Component rendering, auth session/logout, pagination, profile editing, admin dashboard, and API client tests                               |
| Contract layer               | `node --test` + Ajv 2020      | OpenAPI/JSON Schema request & response examples, generated TS/Go types, and strict Zod parity                                              |
| Full-stack API & E2E         | Docker Compose + Playwright   | `npm run test:acceptance` and `npm run test:e2e` validate nginx, presigned MinIO uploads, AVIF/WebP negotiation, search, WS, & persistence |

---

## Engineering Highlights

> Each item is framed as problem → decision → outcome rather than a list of buzzwords.

| Decision                                          | Problem it solves                                                     | How it works / outcome                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------------------------------- | --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Shared contract layer (TypeScript + Zod)**      | Drift between frontend and API fields and validation                  | `@unimart/shared` exports DTO types and Zod schemas; frontend forms parse with them, and the generated OpenAPI types keep the Go handlers honest — contract tests assert the Zod examples still satisfy the OpenAPI schemas                                                                                                                                                  |
| **Contract-first REST + events**                  | Cross-language drift once several runtimes consume the same payloads  | `contracts/openapi.yaml` and versioned JSON Schema for Redis Stream events are the source of truth; TS/Go types are generated and committed, CI checks generation freshness and validates examples against both Zod and OpenAPI                                                                                                                                              |
| **Dual-token auth**                               | XSS token theft vs. seamless refresh                                  | Access token lives only in memory; refresh token is stored in an `httpOnly` cookie, hashed in the DB, and supports rotation and revocation                                                                                                                                                                                                                                   |
| **Redis-backed rate limiting & token revocation** | Brute-force login attempts and still-valid access tokens after logout | Auth routes use fixed-window limiters (per-IP `X-Forwarded-For` keying, `RateLimit-*` + `Retry-After` headers, 429 on excess); logout writes the access token's `jti` to a Redis denylist with TTL = remaining lifetime; password reset revokes all refresh sessions. Redis failures degrade open so auth stays available                                                    |
| **Go API + Redis Streams**                        | Large uploads block the API and waste bandwidth/storage               | Upload endpoints persist the file (MinIO presigned PUT or local fallback) and `XADD` a job (best-effort, never fails the upload); a Go consumer group resizes JPEG/PNG wider than 1600px and re-encodes them, writes to a temp file and only swaps if bytes shrink; failures go to a dead-letter stream. File paths from the queue are validated against directory traversal |
| **Go-only public API**                            | Keeping two API implementations in sync                               | `api/` serves every REST domain (auth, products, categories, users, favorites, orders, chat, admin, uploads) with chi + pgx and OpenAPI-generated types; nginx routes `/api/*` and `/uploads/*` to it, `/ws` to the realtime gateway. The Node workspace was deleted once parity was reached                                                                                 |
| **Order state machine + transactions**            | Overselling under concurrent orders, illegal transitions              | Transitions run inside pgx transactions with guarded `UPDATE ... WHERE status = $expected`; price is written to a snapshot for historical accuracy                                                                                                                                                                                                                           |
| **Store/handler split**                           | Business logic coupled to HTTP, hard to unit test                     | chi route → handler (validation, envelope, error mapping) → `store.Store` interface backed by pgx; handlers are tested against in-memory doubles, SQL lives in one place                                                                                                                                                                                                     |
| **Database modeling & indexes**                   | List filtering/sorting slows as data grows                            | Composite indexes on `status + createdAt`, `sellerId + createdAt`, `status + price`; `ProductImage` keeps `sort_order`                                                                                                                                                                                                                                                       |
| **Engineering & CI**                              | Uneven commits, manual integration regression                         | ESLint + Prettier + Husky/lint-staged locally; GitHub Actions runs lint → typecheck → test → build, then boots the full Docker Compose stack for API acceptance regression                                                                                                                                                                                                   |

---

## Features

| Module             | Description                                                                                                  | Status  |
| ------------------ | ------------------------------------------------------------------------------------------------------------ | ------- |
| User Auth          | Register, login, logout, JWT + refresh token, cookie management, auth rate limiting, revoked-token rejection | ✅ Done |
| User Profile       | Avatar upload, nickname / department / grade / bio editing                                                   | ✅ Done |
| Product Listing    | Create product, multi-image upload, category, price                                                          | ✅ Done |
| Product Management | Edit, delist / relist, delete                                                                                | ✅ Done |
| Product Browsing   | Paginated list, category filter, price range, keyword search, product detail                                 | ✅ Done |
| Favorites          | Add / remove favorites, favorites list                                                                       | ✅ Done |
| Orders             | Create order, order list, status transitions (PENDING → SHIPPED → COMPLETED / CANCELLED), price snapshot     | ✅ Done |
| Messaging          | Buyer–seller session per product, send messages, read receipts, recall                                       | ✅ Done |
| File Upload        | Product images and avatar upload, direct MinIO presigned upload, async compression via Go worker             | ✅ Done |
| Admin Panel        | User / product / order list and management (ADMIN role required)                                             | ✅ Done |
| Search             | Meilisearch-backed keyword search, facets and typo tolerance synced from PostgreSQL                          | ✅ Done |
| Realtime Chat      | WebSocket gateway with Redis Pub/Sub fanout and REST fallback                                                | ✅ Done |
| Automated Testing  | Go tests for every service, frontend Vitest suite, contract tests, Docker API regression                     | ✅ Done |
| Docker Deployment  | One-command Compose startup; nginx reverse proxy for `/api`, `/uploads` and `/ws`                            | ✅ Done |

---

## Tech Stack

| Category         | Technologies                                                                          |
| ---------------- | ------------------------------------------------------------------------------------- |
| Frontend         | React 18, Vite 5, TypeScript 5, Tailwind CSS 3, React Router v7, Axios, Framer Motion |
| Public API       | Go 1.26, chi v5, pgx v5, OpenAPI-generated types, JWT + bcrypt                        |
| Realtime         | Go 1.26 WebSocket gateway, Redis Pub/Sub                                              |
| Search           | Meilisearch 1.13 + Go sync worker (periodic PostgreSQL snapshot + stale pruning)      |
| Database         | PostgreSQL 16, versioned SQL migrations applied by `api/cmd/migrate`                  |
| Cache & Security | Redis 7, fixed-window rate limiting, JWT `jti` denylist                               |
| Object Storage   | MinIO (S3-compatible), presigned PUT uploads, AVIF/WebP content negotiation           |
| Auth             | JWT (`golang-jwt/jwt/v5`), bcrypt, httpOnly Cookie                                    |
| Async Worker     | Go 1.26, `go-redis` v9, `golang.org/x/image` (CatmullRom resize), Redis Streams       |
| Codec            | Rust AVIF/WebP sidecar (`ravif`, `webp`), invoked by the Go worker                    |
| Shared Contract  | `packages/shared`, Zod 4, OpenAPI 3.0.3, JSON Schema 2020-12, generated TS/Go types   |
| Testing          | Go `testing`, Vitest 1, @testing-library/react, `node --test` + Ajv, Playwright, k6   |
| Observability    | OpenTelemetry Collector, Tempo, Prometheus, Grafana, Loki                             |
| Tooling          | ESLint 8, Prettier 3, Husky 9, lint-staged 15, Turborepo                              |
| Containers       | Docker, Docker Compose, nginx                                                         |
| CI/CD            | GitHub Actions, CodeQL, Trivy, govulncheck                                            |

---

## Architecture

```
                              ┌─────────────────────────────────────────────┐
                              │             contracts/                      │
                              │   OpenAPI 3.0.3  ·  event JSON Schema        │
                              └───────────────┬─────────────────┬───────────┘
                                              │ generate        │ generate
                         ┌────────────────────┘                 └─────────────────────┐
                         ▼                                                             ▼
  ┌──────────┐    ┌──────────────────────────┐   HTTP /api/*   ┌─────────────────────────────┐
  │          │    │        frontend/          │ ─────────────► │            api/             │
  │  Browser │───►│  React 18 · Vite · TS     │                │  Go · chi · pgx · JWT       │
  │          │    │  Tailwind CSS · Router v6  │ ◄─────────────│  OpenAPI-generated types    │
  └──────────┘    └──────────────────────────┘   JSON res      └──────────┬──────────────────┘
         │                                                                 │
         │ /ws                                          ┌──────────────────┼──────────────────┐
         ▼                                              ▼                  ▼                  ▼
  ┌───────────────┐                            ┌───────────────┐  ┌───────────────┐  ┌───────────────┐
  │  realtime/    │◄──── Redis Pub/Sub ────────│  PostgreSQL   │  │     Redis     │  │  Meilisearch  │
  │  Go WS gateway│                            │  16 + SQL     │  │ limit/denylist│  │  + sync job   │
  └───────────────┘                            │  migrations   │  │ streams/pubsub│  └───────────────┘
                                               └───────┬───────┘  └───────┬───────┘
                                                       │                  │ XREADGROUP
                                                       │          ┌───────▼────────┐
                                                       │          │  worker/ (Go)  │──► codec-rust (AVIF/WebP)
                                                       └─────────►│  MinIO / S3    │
                                                                  └────────────────┘

  ╔══════════════════════════════════════════════════════════════════════════════════╗
  ║  DevOps                                                                          ║
  ║                                                                                  ║
  ║  Docker Compose ──► nginx (80) · api (8080) · realtime (8081) · migrate (one-shot)║
  ║                     postgres · redis · meilisearch · minio · worker · loki        ║
  ║                                                                                  ║
  ║  GitHub Actions  ──► lint → typecheck → contracts → tests → build                ║
  ║                            └──► Docker API regression (docker-acceptance.mjs)     ║
  ╚══════════════════════════════════════════════════════════════════════════════════╝
```

> Interactive diagram (rendered natively by GitHub):

```mermaid
flowchart LR
  subgraph Client["Browser"]
    SPA["React 18 SPA<br/>Vite · Tailwind · React Router"]
  end

  subgraph Sources["Contract sources"]
    Contract["contracts/openapi.yaml<br/>+ event JSON Schema"]
  end

  subgraph Stack["Docker Compose stack"]
    Nginx["nginx :80<br/>static assets + reverse proxy"]
    Migrate["migrate (one-shot)<br/>SQL migrations + seed"]
    GoAPI["Go API :8080<br/>chi · pgx · MinIO"]
    Realtime["Go realtime :8081<br/>WebSocket gateway"]
    SearchSync["search-sync<br/>PostgreSQL → Meilisearch"]
    DB[("PostgreSQL 16")]
    Redis[("Redis 7<br/>rate limit · jti denylist · streams · pub/sub")]
    Meili[("Meilisearch 1.13")]
    Minio[("MinIO / S3")]
    Worker["Go image worker<br/>+ Rust codec sidecar"]
  end

  SPA -->|"HTTP /api/* (JWT / Cookie)"| Nginx
  Nginx -->|"/api/* + /uploads/*"| GoAPI
  Nginx -->|"/ws"| Realtime
  GoAPI -->|"pgx"| DB
  GoAPI -->|"INCR / SETEX / PUBLISH / XADD"| Redis
  GoAPI -->|"presigned PUT / object GET"| Minio
  Realtime -->|"SUBSCRIBE"| Redis
  SearchSync -->|"snapshot"| DB
  SearchSync -->|"index documents"| Meili
  Redis -->|"XREADGROUP"| Worker
  Worker -->|"optimized objects"| Minio
  Migrate -->|"schema + seed"| DB
  SPA -.->|"import generated types & Zod schemas"| Contract
  GoAPI -.->|"generated Go types"| Contract
```

---

## Directory Structure

```text
UniMart/
├─ frontend/              # React + Vite SPA (Tailwind, Vitest, nginx, Dockerfile)
├─ api/                   # Go public API (all REST domains, pgx + chi, migrations + migrate cmd)
├─ realtime/              # Go WebSocket gateway (Redis Pub/Sub)
├─ worker/                # Go image compression worker (Redis Streams consumer, Dockerfile)
├─ codec-rust/            # Rust AVIF/WebP codec sidecar (ravif + webp)
├─ contracts/             # OpenAPI + event JSON Schema (contract source of truth)
├─ packages/
│  └─ shared/             # Shared Zod schemas, DTOs and generated contract types
├─ observability/         # Prometheus, Grafana provisioning, Loki config
├─ e2e/                   # Playwright smoke suite
├─ perf/                  # k6 search/API smoke script
├─ scripts/               # Utility scripts (Docker acceptance, CI helpers, contract generation)
├─ docs/                  # Deployment, testing and migration documentation
├─ .github/workflows/     # GitHub Actions CI configuration
├─ .workflow/             # Gitee Go pipeline configuration
├─ docker-compose.yml     # Docker Compose orchestration
├─ .env.docker.example    # Docker environment variable template
└─ package.json           # npm workspaces root config
```

Sub-module architecture docs:

- [frontend/ARCHITECTURE.md](./frontend/ARCHITECTURE.md)
- [contracts/README.md](./contracts/README.md)
- [worker/README.md](./worker/README.md)

---

## Quick Start

### Prerequisites

- Node.js 20+ (frontend + tooling only — no Node runtime in production)
- npm 10+
- Go 1.26+ for `api/`, `realtime/` and `worker/`
- PostgreSQL 16 and Redis 7 — or skip both and use the Docker setup below

### 1. Install Dependencies

```bash
npm install
```

### 2. Start PostgreSQL and Redis

```bash
docker compose up -d postgres redis
```

### 3. Apply Migrations and Seed Categories

```bash
export DATABASE_URL='postgresql://campus_market:password@localhost:5432/campus_market'
npm run db:migrate       # applies api/migrations/*.sql, seeds default categories
```

The migrator records applied files in `schema_migrations`, adopts databases that
already contain every core table, and refuses to run when a previously applied
migration file was edited.

### 4. Start Development Servers

```bash
npm run dev              # Go API on :8080 + Vite dev server on :5173
```

| Service      | URL                          |
| ------------ | ---------------------------- |
| Frontend     | http://localhost:5173        |
| Go API       | http://localhost:8080        |
| Health check | http://localhost:8080/health |

---

## Docker Deployment

One command to bring up nginx, the Go API, the realtime gateway, the image worker, Meilisearch, MinIO, Redis, PostgreSQL and the observability stack:

```bash
# 1. Copy the environment template
cp .env.docker.example .env

# 2. Edit .env — at minimum change the database password and JWT_SECRET

# 3. Build and start
docker compose up --build -d
```

| Service       | URL                                                                         |
| ------------- | --------------------------------------------------------------------------- |
| Frontend      | http://localhost                                                            |
| Go API        | http://localhost:8080 (all `/api/*` and `/uploads/*` traffic through nginx) |
| Realtime      | `ws://localhost/ws` through nginx; internal `http://realtime:8081`          |
| Grafana       | http://localhost:3001                                                       |
| Prometheus    | http://localhost:9090                                                       |
| MinIO console | http://localhost:9001                                                       |
| PostgreSQL    | localhost:5432                                                              |
| Redis         | internal only (`redis:6379` inside the Compose network)                     |
| Meilisearch   | internal only (`http://meilisearch:7700`)                                   |
| Image worker  | internal only (Go service consuming `unimart:image:optimize`)               |

```bash
docker compose logs -f        # stream logs
docker compose down           # stop
docker compose down -v        # stop and remove volumes (data lost)
```

> Full configuration details, initialization mechanism, and production notes: [docs/deployment.md](./docs/deployment.md)

---

## Testing & Quality

| Type              | Tool                       | Description                                                                              |
| ----------------- | -------------------------- | ---------------------------------------------------------------------------------------- |
| Code style        | ESLint + Prettier          | Unified formatting for TypeScript + React                                                |
| Commit check      | Husky + lint-staged        | pre-commit auto-format and ESLint fix (staged files only)                                |
| Type checking     | TypeScript 5               | End-to-end type validation across the shared package and frontend                        |
| Go API tests      | `go test ./...`            | Auth/token lifecycle, handler contracts for all domains, Meilisearch client, migrator    |
| Go worker tests   | `go test ./...`            | Image resize/compression, path traversal rejection, corrupt-input safety, event contract |
| Frontend tests    | Vitest 1 + Testing Library | Component rendering, utilities, and API request tests                                    |
| Contract tests    | `node --test` + Ajv        | OpenAPI/JSON Schema examples, generated TS/Go types and Zod parity                       |
| Browser E2E       | Playwright                 | Smoke flow over the Docker stack (`npm run test:e2e`)                                    |
| Docker regression | Node.js `fetch`            | Spins up the full Compose stack and validates API endpoints from the client side         |
| CI                | GitHub Actions             | Runs lint → typecheck → contracts → tests → build, then Docker regression                |

```bash
npm run lint               # ESLint (frontend + shared)
npm run typecheck          # TypeScript check (frontend + shared)
npm test                   # Go services + frontend Vitest suite
npm run test:go            # api/ + realtime/ + worker/ go test
npm run test:contract      # OpenAPI + event contract tests
npm run generate:contracts # regenerate TS/Go contract types
npm run check:contracts    # fail if generated artifacts drifted from the spec
npm run build              # Build: shared → frontend
npm run test:acceptance    # Docker API end-to-end regression
npm run test:e2e           # Playwright smoke suite
```

Coverage: the frontend Vitest gate enforces statements / lines / functions ≥ 80% and branches ≥ 70% over the explicitly listed modules in `frontend/vitest.config.ts`. Go coverage is reported per package by `go test -cover ./...` in CI (currently strongest in `worker/internal/imageproc`, `worker/internal/contract`, `api/internal/auth` and `api/internal/handler`) — there is no repo-wide Go threshold yet.

> Full acceptance testing details (layer breakdown, report paths, Gitee Go setup): [docs/testing-acceptance.md](./docs/testing-acceptance.md)

---

## CI/CD

**GitHub Actions** — `.github/workflows/ci.yml`

| Trigger                 | When                              |
| ----------------------- | --------------------------------- |
| `push` to `main`        | On every merge to the main branch |
| `push` to `codex/**`    | AI-assisted development branches  |
| `push` to `refactor/**` | Multi-language migration branches |
| `pull_request`          | All PRs must pass before merging  |

| Job                   | Steps                                                                                                                 |
| --------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `go-api-tests`        | `gofmt` check → `go vet` → `go test -cover` on `api/`                                                                 |
| `go-realtime-tests`   | `gofmt` check → `go vet` → `go test -cover` on `realtime/`                                                            |
| `go-worker-tests`     | `gofmt` check → `go vet` → `go test -cover` on `worker/`                                                              |
| `code-level-tests`    | lint → typecheck → contract drift check → contract + frontend tests → build; uploads frontend coverage artifacts      |
| `customer-regression` | Requires `code-level-tests` to pass; starts Docker Compose full stack, runs API regression, uploads acceptance report |

---

## Database Design

Schema source: `api/migrations/0001_baseline.sql` (applied by `api/cmd/migrate`).

| Entity              | Description                                                                               |
| ------------------- | ----------------------------------------------------------------------------------------- |
| `user`              | Account record (student ID, phone, password hash, role, enabled flag)                     |
| `user_profile`      | User profile (avatar, name, department, grade, credit score, bio)                         |
| `product`           | Product listing (title, description, price, original price, category, status, view count) |
| `product_image`     | Product images (multi-image support with sort order)                                      |
| `category`          | Product category (seeded idempotently by the migrator)                                    |
| `orders`            | Order record (buyer/seller/product refs, price snapshot, meet location and time)          |
| `chat_session`      | Messaging session (unique per buyer + seller + product triple)                            |
| `chat_message`      | Message record (content, type, read status, recall flag)                                  |
| `favorite`          | Favorite relationship (unique constraint on user × product)                               |
| `refresh_session`   | Refresh token session (hashed storage, supports token rotation and revocation)            |
| `schema_migrations` | Applied migration versions with checksums and adoption markers                            |

---

## Roadmap

- Mobile responsive layout improvements (currently desktop-first)
- Product recommendation and search result ranking
- Enhanced admin permission control and audit logging
- Full-stack production deployment with a managed database and object storage

---

## Resume Description

> Ready-to-use project description for a resume — adjust details as needed.

Built a campus second-hand trading platform on a TypeScript monorepo with a polyglot Go/Rust backend: React 18 + Vite frontend, Go public API (chi + pgx) covering every REST domain, Go WebSocket gateway with Redis Pub/Sub, Meilisearch-based search with a Go sync worker, and a Go image worker with a Rust AVIF/WebP codec sidecar. Made `contracts/openapi.yaml` and versioned JSON Schema the source of truth, generating TypeScript and Go types with CI checks for drift and Zod parity. Designed a dual-token auth flow (access token in memory + httpOnly refresh cookie) with silent refresh, Redis-backed rate limiting, and access-token revocation via a `jti` denylist. Replaced the Node/Prisma data layer with versioned SQL migrations applied by a Go migrator that adopts legacy databases and verifies checksums. Built a multi-layer test suite (Go handler/service tests, Vitest, contract tests, Playwright, k6, Docker API regression) and automated the quality pipeline (lint → typecheck → contracts → tests → build → Docker regression) with GitHub Actions.

---

## License

Copyright (c) 2026 **WangZhongWu**

This project is licensed for **learning and portfolio demonstration purposes only**.
See the [LICENSE](./LICENSE) file for full terms.
