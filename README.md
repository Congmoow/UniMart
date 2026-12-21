# UniMart

<p align="center">
  <strong>A campus second-hand trading platform built on TypeScript Monorepo</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white" alt="TypeScript"/>
  <img src="https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black" alt="React"/>
  <img src="https://img.shields.io/badge/Vite-5-646CFF?logo=vite&logoColor=white" alt="Vite"/>
  <img src="https://img.shields.io/badge/Express-4-000000?logo=express&logoColor=white" alt="Express"/>
  <img src="https://img.shields.io/badge/Prisma-6-2D3748?logo=prisma&logoColor=white" alt="Prisma"/>
  <img src="https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white" alt="PostgreSQL"/>
  <img src="https://img.shields.io/badge/Redis-7-DC382D?logo=redis&logoColor=white" alt="Redis"/>
  <img src="https://img.shields.io/badge/Go-1.23-00ADD8?logo=go&logoColor=white" alt="Go"/>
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

- **Frontend/Backend separation** — React SPA communicates with an Express REST API via Axios and JWT
- **Shared contract layer** — `packages/shared` keeps Zod schemas and TypeScript DTOs in sync between the two sides; any breaking interface change surfaces at compile time
- **Database-driven** — Prisma ORM + PostgreSQL with a complete data model, indexed queries, and a migration chain
- **Multi-layer testing** — Jest (backend unit/integration) + Vitest (frontend component/logic) + Go tests (worker) + Docker API end-to-end regression
- **Multi-runtime backend** — Node.js/Express serves the REST API while a Go worker consumes a Redis Stream to compress uploaded images asynchronously (atomic temp-file swap, retry-safe idempotent jobs, dead-letter stream)
- **Containerized deployment** — Docker Compose orchestrates the frontend (nginx), backend (Node.js), image worker (Go), Redis, and database (PostgreSQL); one command brings up the full stack locally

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

**Three-layer automated quality gate (verified by one command):**

| Layer | Tool | Coverage |
| --- | --- | --- |
| Backend unit/integration | Jest 29 + Supertest | 137 unit tests (23 suites) + 3 database integration suites |
| Frontend component/logic | Vitest 1 + Testing Library | 74 tests (14 files) |
| Go image worker | `go test ./...` | 8 tests for resize/compression, no-op guard, path traversal rejection, corrupt-file safety, event contract validation |
| Go API | `go test ./...` | 11 tests covering JWT jti round-trip, tamper rejection, refresh-token hashing, login envelope/cookie, product page, user profile, favorite check and order transitions |
| Contract layer | `node --test` + Ajv 2020 | 13 tests validating OpenAPI/JSON Schema examples, generated types and Zod parity |
| Full-stack API regression | Docker Compose + Node fetch | `npm run test:acceptance` boots nginx + Express + PostgreSQL and validates endpoints from the client side |

---

## Engineering Highlights

> Each item is framed as problem → decision → outcome rather than a list of buzzwords.

| Decision | Problem it solves | How it works / outcome |
| --- | --- | --- |
| **Shared contract layer (TypeScript + Zod)** | Drift between frontend and backend fields and validation | `@unimart/shared` exports both DTO types and Zod schemas; backend route middleware and frontend login/register forms parse with the same definitions — type-time and runtime guarantees together |
| **Contract-first REST + events** | Cross-language drift once Go services consume TS-produced payloads | `contracts/openapi.yaml` and versioned JSON Schema for Redis Stream events are the source of truth; TS/Go types are generated and committed, CI checks generation freshness and validates examples against both Zod and OpenAPI |
| **Dual-token auth** | XSS token theft vs. seamless refresh | Access token lives only in memory; refresh token is stored in an `httpOnly` cookie, hashed in the DB, and supports rotation and revocation |
| **Redis-backed rate limiting & token revocation** | Brute-force login attempts and still-valid access tokens after logout | Auth routes use fixed-window limiters (per-IP, `RateLimit-*` + `Retry-After` headers, 429 on excess); logout writes the access token's `jti` to a Redis denylist with TTL = remaining lifetime; password reset revokes all refresh sessions. Redis calls fail open to an in-memory store when `REDIS_URL` is unset or Redis is unreachable, and `TRUST_PROXY` keeps client IPs correct behind nginx |
| **Go API + Redis Streams** | Large uploads block the API and waste bandwidth/storage | Upload endpoints persist the file and `XADD` a job (best-effort, never fails the upload); a Go consumer group resizes JPEG/PNG wider than 1600px and re-encodes them, writes to a temp file and only swaps if bytes shrink; failures go to a dead-letter stream. File paths from the queue are validated against directory traversal |
| **Go API strangler** | Move the public API to Go without breaking existing clients | `api/` serves auth, products, categories, users, favorites, orders, chat, admin and uploads with pgx and OpenAPI-generated types; nginx routes matching paths to Go while Node keeps the remaining domains. Frontend continues to call `/api` unchanged |
| **Order state machine + transactions** | Overselling under concurrent orders, illegal transitions | All transitions run in `prisma.$transaction` via guarded `updateMany` (old status must match); price is written to a snapshot for historical accuracy |
| **Layered architecture** | Business logic coupled to HTTP/ORM, hard to unit test | Router → Controller → Service → Prisma; services throw `BusinessException` subclasses and a global error handler maps them to HTTP statuses |
| **Database modeling & indexes** | List filtering/sorting slows as data grows | Composite indexes on `status + createdAt`, `sellerId + createdAt`, `status + price`; `ProductImage` keeps `sort_order` |
| **Engineering & CI** | Uneven commits, manual integration regression | ESLint + Prettier + Husky/lint-staged locally; GitHub Actions runs lint → typecheck → test → build, then boots the full Docker Compose stack for API acceptance regression |

---

## Features

| Module             | Description                                                                                    | Status  |
| ------------------ | ---------------------------------------------------------------------------------------------- | ------- |
| User Auth          | Register, login, logout, JWT + refresh token, cookie management, auth rate limiting, revoked-token rejection | ✅ Done |
| User Profile       | Avatar upload, nickname / department / grade / bio editing                                     | ✅ Done |
| Product Listing    | Create product, multi-image upload, category, price                                            | ✅ Done |
| Product Management | Edit, delist / relist, delete                                                                  | ✅ Done |
| Product Browsing   | Paginated list, category filter, price range, keyword search, product detail                   | ✅ Done |
| Favorites          | Add / remove favorites, favorites list                                                         | ✅ Done |
| Orders             | Create order, order list, status transitions (PENDING → SHIPPED → COMPLETED / CANCELLED), price snapshot | ✅ Done |
| Messaging          | Buyer–seller session per product, send messages, read receipts, recall                         | ✅ Done |
| File Upload        | Product images and avatar upload, static file serving, async compression via Go worker | ✅ Done |
| Admin Panel        | User / product / order list and management (ADMIN role required)                               | ✅ Done |
| Automated Testing  | Backend unit/integration (Jest), frontend component/logic (Vitest), Docker API regression      | ✅ Done |
| Docker Deployment  | One-command Compose startup; nginx reverse proxy for `/api`                                    | ✅ Done |

---

## Tech Stack

| Category        | Technologies                                                                          |
| --------------- | ------------------------------------------------------------------------------------- |
| Frontend        | React 18, Vite 5, TypeScript 5, Tailwind CSS 3, React Router v6, Axios, Framer Motion |
| Backend         | Node.js 20, Express 4, TypeScript 5 (remaining domains)               |
| Go API          | Go 1.23, chi, pgx, OpenAPI-generated types, JWT + bcrypt               |
| Database        | PostgreSQL 16, Prisma 6 (`@prisma/adapter-pg`)                                        |
| Cache & Security | Redis 7 (`ioredis`), fixed-window rate limiting, JWT `jti` denylist                   |
| Object Storage  | MinIO (S3-compatible), presigned PUT uploads, worker read/write                     |
| Auth            | JWT (`jsonwebtoken`), bcrypt, httpOnly Cookie                                         |
| Async Worker    | Go 1.23, `go-redis` v9, `golang.org/x/image` (CatmullRom resize), Redis Streams       |
| Shared Contract | `packages/shared`, Zod 3, OpenAPI 3.1, JSON Schema 2020-12, generated TS/Go types |
| Testing         | Jest 29, Supertest, Vitest 1, @testing-library/react                                  |
| Tooling         | ESLint 8, Prettier 3, Husky 9, lint-staged 15, Turborepo                                         |
| Containers      | Docker, Docker Compose, nginx                                                         |
| CI/CD           | GitHub Actions, CodeQL, Trivy, govulncheck                                            |

---

## Architecture

```
                              ┌─────────────────────────────────────────────┐
                              │             packages/shared                  │
                              │      Zod Schemas  ·  TypeScript DTOs         │
                              └───────────────┬─────────────────┬───────────┘
                                              │                 │
                         ┌────────────────────┘                 └─────────────────────┐
                         ▼                                                             ▼
  ┌──────────┐    ┌──────────────────────────┐   HTTP /api/*   ┌─────────────────────────────┐
  │          │    │        frontend/          │ ─────────────► │         backend/             │
  │  Browser │───►│  React 18 · Vite · TS     │                │  Express · TypeScript · JWT  │
  │          │    │  Tailwind CSS · Router v6  │ ◄─────────────│  Multer · Zod · bcrypt       │
  └──────────┘    └──────────────────────────┘   JSON res      └──────────┬──────────────────┘
                              │                                             │
                      nginx /uploads                               ┌────────▼────────┐
                      static proxy                                 │   Prisma ORM    │
                                                                   └────────┬────────┘
                                                                            │
                                                                   ┌────────▼────────┐
                                                                   │   PostgreSQL    │
                                                                   └─────────────────┘

  ╔══════════════════════════════════════════════════════════════════════════════════╗
  ║  DevOps                                                                          ║
  ║                                                                                  ║
  ║  Docker Compose ──► nginx (port 80) + Node.js (3000) + PostgreSQL (5432)        ║
  ║                                                                                  ║
  ║  GitHub Actions  ──► lint → typecheck → test → build                            ║
  ║                            └──► Docker API regression (docker-acceptance.mjs)   ║
  ╚══════════════════════════════════════════════════════════════════════════════════╝
```

> Interactive diagram (rendered natively by GitHub):

```mermaid
flowchart LR
  subgraph Client["Browser"]
    SPA["React 18 SPA<br/>Vite · Tailwind · React Router"]
  end

  subgraph Shared["@unimart/shared (packages/shared)"]
    Contract["Zod Schemas + TypeScript DTOs"]
  end

  subgraph Stack["Docker Compose stack"]
    Nginx["nginx :80<br/>static assets + /api reverse proxy"]
    GoAPI["Go API :8080<br/>chi · pgx · OpenAPI types"]
    API["Express API :3000<br/>remaining REST domains"]
    DB[("PostgreSQL 16")]
    Redis[("Redis 7<br/>rate limit · jti denylist · image stream")]
    Worker["Go image worker<br/>resize + re-encode JPEG/PNG"]
    Uploads["/uploads shared volume"]
  end

  SPA -->|"HTTP /api/* (JWT / Cookie)"| Nginx
  Nginx -->|"all /api/* REST + /ws realtime"| GoAPI
  Nginx -->|"other /api/*"| API
  GoAPI -->|"pgx"| DB
  GoAPI -->|"INCR / SETEX / GET / XADD"| Redis
  API -->|"Prisma ORM"| DB
  API -->|"INCR / SETEX / GET / XADD"| Redis
  API -->|"save upload"| Uploads
  Redis -->|"XREADGROUP"| Worker
  Worker -->|"atomic temp-file swap"| Uploads
  SPA -.->|"import types & Zod schemas"| Contract
  API -.->|"import types & Zod schemas"| Contract
```

---

## Directory Structure

```text
UniMart/
├─ frontend/              # React + Vite SPA (Tailwind, Vitest, Dockerfile)
├─ backend/               # Express REST API (Prisma, Jest, Dockerfile)
├─ api/                   # Go public API (auth, products, categories; pgx + chi)
├─ realtime/              # Go WebSocket gateway (Redis Pub/Sub)
├─ meilisearch + search-sync # full-text search index synced from PostgreSQL
├─ worker/                # Go image compression worker (Redis Streams consumer, Dockerfile)
├─ codec-rust/            # Rust AVIF/WebP codec sidecar (ravif + webp)
├─ contracts/             # OpenAPI + event JSON Schema (contract source of truth)
├─ packages/
│  └─ shared/             # Shared Zod schemas, DTOs and generated contract types
├─ scripts/               # Utility scripts (Docker acceptance, CI helpers)
├─ .github/workflows/     # GitHub Actions CI configuration
├─ .workflow/             # Gitee Go pipeline configuration
├─ docker-compose.yml     # Docker Compose orchestration
├─ .env.docker.example    # Docker environment variable template
└─ package.json           # npm workspaces root config
```

Sub-module architecture docs:

- [frontend/ARCHITECTURE.md](./frontend/ARCHITECTURE.md)
- [backend/ARCHITECTURE.md](./backend/ARCHITECTURE.md)

---

## Quick Start

### Prerequisites

- Node.js 20+
- npm 10+
- PostgreSQL 13+ — or skip this and use the Docker setup below
- Go 1.23+ — needed for `api/` and `worker/`; Docker Compose starts both automatically

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Environment Variables

```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
```

Required variables in `backend/.env`:

| Variable       | Description                                            |
| -------------- | ------------------------------------------------------ |
| `DATABASE_URL` | PostgreSQL connection string                           |
| `JWT_SECRET`   | JWT signing secret                                     |
| `FRONTEND_URL` | Frontend origin for CORS, e.g. `http://localhost:5173` |

### 3. Initialize the Database

```bash
npm --workspace unimart-backend run prisma:deploy
npm --workspace unimart-backend run prisma:generate
```

### 4. Start Development Servers

```bash
npm run dev
```

Both frontend and backend start in parallel via `concurrently`:

| Service      | URL                          |
| ------------ | ---------------------------- |
| Frontend     | http://localhost:5173        |
| Backend      | http://localhost:3000        |
| Health check | http://localhost:3000/health |

---

## Docker Deployment

One command to bring up the frontend (nginx), backend (Node.js), Go image worker, Redis, and database (PostgreSQL):

```bash
# 1. Copy the environment template
cp .env.docker.example .env

# 2. Edit .env — at minimum change the password and JWT_SECRET

# 3. Build and start
docker compose up --build -d
```

| Service     | URL                   |
| ----------- | --------------------- |
| Frontend    | http://localhost      |
| Backend API | http://localhost:3000 (remaining domains) |
| Go API      | internal `http://api:8080` (auth / products / categories) |
| PostgreSQL  | localhost:5432        |
| Redis       | internal only (`redis:6379` inside the Compose network) |
| Image worker | internal only (Go service consuming `unimart:image:optimize`) |

```bash
docker compose logs -f        # stream logs
docker compose down           # stop
docker compose down -v        # stop and remove volumes (data lost)
```

> Full configuration details, initialization mechanism, and production notes: [docs/deployment.md](./docs/deployment.md)

---

## Testing & Quality

| Type              | Tool                       | Description                                                                      |
| ----------------- | -------------------------- | -------------------------------------------------------------------------------- |
| Code style        | ESLint + Prettier          | Unified formatting for TypeScript + React                                        |
| Commit check      | Husky + lint-staged        | pre-commit auto-format and ESLint fix (staged files only)                        |
| Type checking     | TypeScript 5               | End-to-end type validation across all workspaces                                 |
| Backend tests     | Jest 29 + Supertest        | Unit and integration tests for services, controllers, middlewares, routes        |
| Frontend tests    | Vitest 1 + Testing Library | Component rendering, utilities, and API request tests                            |
| Go worker tests   | `go test ./...`            | Image resize/compression, path traversal rejection, corrupt-input safety, event contract |
| Contract tests    | `node --test` + Ajv        | OpenAPI/JSON Schema examples, generated TS/Go types and Zod parity                       |
| Docker regression | Node.js `fetch`            | Spins up the full Compose stack and validates API endpoints from the client side |
| CI                | GitHub Actions             | Runs lint → typecheck → test → build + Docker regression automatically           |

```bash
npm run lint             # ESLint across all workspaces
npm run typecheck        # TypeScript check across all workspaces
npm test                 # Jest (backend) + Vitest (frontend)
(cd worker && go test ./...)  # Go image worker tests
npm run test:api          # Go API tests
npm run test:contract     # OpenAPI + event contract tests
npm run generate:contracts # regenerate TS/Go contract types
npm run build            # Build: shared → backend → frontend
npm run test:acceptance  # Docker API end-to-end regression
```

Coverage thresholds: statements / lines / functions ≥ 80%, branches ≥ 70%, **measured only on the core module subset explicitly listed in `backend/jest.config.js` and `frontend/vitest.config.ts` (16 backend modules, 5 frontend files) — not whole-repo coverage**. Services such as `order`, `chat`, `favorite` and `admin` have partial tests but are outside this threshold.

> Full acceptance testing details (three-layer breakdown, report paths, Gitee Go setup): [docs/testing-acceptance.md](./docs/testing-acceptance.md)

---

## CI/CD

**GitHub Actions** — `.github/workflows/ci.yml`

| Trigger              | When                              |
| -------------------- | --------------------------------- |
| `push` to `main`     | On every merge to the main branch |
| `push` to `codex/**` | AI-assisted development branches  |
| `pull_request`       | All PRs must pass before merging  |

| Job                   | Steps                                                                                                                 |
| --------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `code-level-tests`    | lint → typecheck → test (unit / component / integration) → build; uploads coverage artifacts                          |
| `customer-regression` | Requires `code-level-tests` to pass; starts Docker Compose full stack, runs API regression, uploads acceptance report |

---

## Database Design

Core data models from `backend/prisma/schema.prisma`:

| Entity           | Description                                                                               |
| ---------------- | ----------------------------------------------------------------------------------------- |
| `User`           | Account record (student ID, phone, password hash, role, enabled flag)                     |
| `UserProfile`    | User profile (avatar, name, department, grade, credit score, bio)                         |
| `Product`        | Product listing (title, description, price, original price, category, status, view count) |
| `ProductImage`   | Product images (multi-image support with sort order)                                      |
| `Category`       | Product category                                                                          |
| `Order`          | Order record (buyer/seller/product refs, price snapshot, meet location and time)          |
| `ChatSession`    | Messaging session (unique per buyer + seller + product triple)                            |
| `ChatMessage`    | Message record (content, type, read status, recall flag)                                  |
| `Favorite`       | Favorite relationship (unique constraint on user × product)                               |
| `RefreshSession` | Refresh token session (hashed storage, supports token rotation and revocation)            |

---

## Roadmap

- Mobile responsive layout improvements (currently desktop-first)
- Product recommendation and search result ranking
- Admin analytics dashboard (transaction volume, active users)
- Enhanced admin permission control and audit logging
- Playwright E2E browser tests
- Full-stack production deployment with a managed database and persistent object storage

---

## Resume Description

> Ready-to-use project description for a resume — adjust details as needed.

Built a campus second-hand trading platform on a TypeScript Monorepo, implementing user authentication, product listing and browsing, category search, order management, in-app messaging, favorites, and admin management with React 18, Vite, Tailwind CSS, Express, Prisma, and PostgreSQL. Maintained shared Zod schemas and TypeScript DTOs in `packages/shared` to keep frontend and backend contracts in sync, plus contract-first OpenAPI/JSON Schema sources that generate typed TS/Go clients and CI parity checks. Designed a dual-token auth flow (JWT in memory + httpOnly refresh cookie) with silent token refresh, Redis-backed auth rate limiting, and access-token revocation via a `jti` denylist. Added a Go image-compression worker consuming Redis Streams to asynchronously resize/re-encode uploads. Built a multi-layer test suite (Jest unit/integration, Vitest component, Go tests, Docker API regression) and automated the full quality pipeline (lint → typecheck → test → build) with GitHub Actions. Supports one-command deployment via Docker Compose.

---

## License

Copyright (c) 2026 **WangZhongWu**

This project is licensed for **learning and portfolio demonstration purposes only**.
See the [LICENSE](./LICENSE) file for full terms.
