<div align="center">

# UniMart

**Production-Grade Campus Second-Hand Marketplace · Polyglot Go / Rust / TypeScript Architecture**

[![CI](https://github.com/Congmoow/UniMart/actions/workflows/ci.yml/badge.svg)](https://github.com/Congmoow/UniMart/actions/workflows/ci.yml)
[![Security](https://github.com/Congmoow/UniMart/actions/workflows/security.yml/badge.svg)](https://github.com/Congmoow/UniMart/actions/workflows/security.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-22C55E.svg)](./LICENSE)

<p>
  <img src="https://img.shields.io/badge/Go-1.26-00ADD8?logo=go&logoColor=white" alt="Go 1.26" />
  <img src="https://img.shields.io/badge/Rust-AVIF%2FWebP_Codec-B7410E?logo=rust&logoColor=white" alt="Rust Codec" />
  <img src="https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black" alt="React 18" />
  <img src="https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white" alt="TypeScript 5" />
  <img src="https://img.shields.io/badge/TanStack_Query-v5-FF4154?logo=reactquery&logoColor=white" alt="TanStack Query v5" />
  <img src="https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white" alt="PostgreSQL 16" />
  <img src="https://img.shields.io/badge/Redis-7-DC382D?logo=redis&logoColor=white" alt="Redis 7" />
  <img src="https://img.shields.io/badge/Meilisearch-1.13-FF5CAA?logo=meilisearch&logoColor=white" alt="Meilisearch 1.13" />
  <img src="https://img.shields.io/badge/MinIO-S3-C72E49?logo=minio&logoColor=white" alt="MinIO" />
  <img src="https://img.shields.io/badge/OpenTelemetry-Grafana%2FPrometheus-F46800?logo=grafana&logoColor=white" alt="Observability" />
</p>

<p>
  <a href="#-product-gallery">Showcase</a> ·
  <a href="#-system-architecture">Architecture</a> ·
  <a href="#-core-engineering-flows">Key Flows</a> ·
  <a href="#-engineering-highlights">Highlights</a> ·
  <a href="#-benchmarks--verification">Benchmarks</a> ·
  <a href="#-quick-start">Quick Start</a> ·
  <a href="./README-zh-CN.md">简体中文</a>
</p>

<br />

<a href="docs/images/HomePage.webp"><img src="docs/images/HomePage.webp" alt="Campus Corner search, six illustrated categories and the latest listings" width="100%" /></a>

<p>Screenshots feature fictional accounts, sample listings and generated product photos. <a href="design-qa.md">View the design checks</a></p>

</div>

---

## Overview

**UniMart** is a full-stack campus second-hand trading platform engineered as a production-style distributed system rather than a CRUD prototype. Students list idle items, search with typo tolerance and facets, negotiate in real time over WebSockets, and place race-safe orders backed by PostgreSQL row locks.

| Pillar                         | What Is Actually Built & Verified                                                                                                                                                                              |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Polyglot Services**          | Go 1.26 REST API (`chi` + `pgx`), Go WebSocket gateway, Go incremental Meilisearch syncer, Go Redis Streams image worker + **Rust** AVIF/WebP codec sidecar (zero Node runtime in prod)                        |
| **Contract-First Type Safety** | Single source of truth in `contracts/openapi.yaml` & JSON Schema 2020-12 → generated Go `contract.*` structs (zero untyped response maps) & `@unimart/shared` TS + runtime Zod forms                           |
| **Security & Consistency**     | `SELECT ... FOR UPDATE` order locking (**0 oversells** in concurrent k6 race), single-use Redis WS tickets + instant ban kick, dual-token auth + Redis `jti` denylist, upload magic-byte verification          |
| **Observability & CI Gate**    | Prometheus RED + `pgxpool` + runtime metrics across 4 targets, 12-panel Grafana + OTel/Tempo + Loki, 7-job GitHub Actions CI (`-race`, PG16, Docker acceptance, Playwright E2E, k6) + CodeQL/govulncheck/Trivy |

---

<a name="-product--observability-showcase"></a>

## 📸 Product gallery

[Mobile](#mobile) · [Browse](#browsing-and-favorites) · [Sell](#selling) · [Trade](#chat-and-orders) · [Account](#account-and-profile) · [Admin](#admin-console) · [Monitoring](#service-monitoring)

Select a screenshot to open it at full size. Expand each group for more screens.

### Mobile

Home, marketplace, orders and chat.

<p align="center">
  <a href="docs/images/campus/mobile-home.webp"><picture><source media="(max-width: 640px)" srcset="docs/images/campus/mobile-home.webp" width="48%" /><img src="docs/images/campus/mobile-home.webp" alt="Mobile home with search and categories" width="23%" /></picture></a>
  <a href="docs/images/campus/mobile-market.webp"><picture><source media="(max-width: 640px)" srcset="docs/images/campus/mobile-market.webp" width="48%" /><img src="docs/images/campus/mobile-market.webp" alt="Two-column mobile marketplace with filters" width="23%" /></picture></a>
  <a href="docs/images/campus/mobile-orders.webp"><picture><source media="(max-width: 640px)" srcset="docs/images/campus/mobile-orders.webp" width="48%" /><img src="docs/images/campus/mobile-orders.webp" alt="Mobile order list with handoff actions" width="23%" /></picture></a>
  <a href="docs/images/campus/mobile-chat.webp"><picture><source media="(max-width: 640px)" srcset="docs/images/campus/mobile-chat.webp" width="48%" /><img src="docs/images/campus/mobile-chat.webp" alt="Mobile chat with listing details and an order update" width="23%" /></picture></a>
</p>

### Browsing and favorites

Filter by campus and price, then check photos, condition and seller details. Saved items show when a listing has sold.

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <strong>Marketplace</strong><br />
      <a href="docs/images/ProductList.webp"><img src="docs/images/ProductList.webp" alt="Browse listings by category, campus and price" width="100%" /></a>
    </td>
    <td width="50%" align="center" valign="top">
      <strong>Listing details</strong><br />
      <a href="docs/images/ProductDetailPage.webp"><img src="docs/images/ProductDetailPage.webp" alt="Camera photo, asking price, seller and buying options" width="100%" /></a>
    </td>
  </tr>
</table>

<details>
<summary>View search results and saved items</summary>

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <strong>Search results</strong><br />
      <a href="docs/images/SearchResultsPage.png"><img src="docs/images/SearchResultsPage.png" alt="Four listings returned for a graduation sale search" width="100%" /></a>
    </td>
    <td width="50%" align="center" valign="top">
      <strong>Saved items</strong><br />
      <a href="docs/images/MyFavoritesPage.png"><img src="docs/images/MyFavoritesPage.png" alt="Saved listings filtered by availability, with sold items marked" width="100%" /></a>
    </td>
  </tr>
</table>

</details>

### Selling

Preview a listing while adding photos and setting a price. After publishing, filter by status, edit the listing or put it back on sale.

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <strong>Listing preview</strong><br />
      <a href="docs/images/PublishPage.png"><img src="docs/images/PublishPage.png" alt="A textbook listing with cover photo, description, price and live preview" width="100%" /></a>
    </td>
    <td width="50%" align="center" valign="top">
      <strong>My listings</strong><br />
      <a href="docs/images/MyProductsPage.png"><img src="docs/images/MyProductsPage.png" alt="Manage available, reserved and sold listings" width="100%" /></a>
    </td>
  </tr>
</table>

<details>
<summary>View the listing editor and seller profile</summary>

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <strong>Edit a listing</strong><br />
      <a href="docs/images/campus/edit-product.webp"><img src="docs/images/campus/edit-product.webp" alt="Update a listing’s photos, title and price" width="100%" /></a>
    </td>
    <td width="50%" align="center" valign="top">
      <strong>Seller profile</strong><br />
      <a href="docs/images/campus/seller.webp"><img src="docs/images/campus/seller.webp" alt="Seller bio, active listings and contact button" width="100%" /></a>
    </td>
  </tr>
</table>

</details>

### Chat and orders

Agree on a meeting time and place in chat. Each order shows the next action for the buyer or seller.

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <strong>Conversations</strong><br />
      <a href="docs/images/ChatPage.png"><img src="docs/images/ChatPage.png" alt="Agree on a handoff in chat with the listing and order notice in view" width="100%" /></a>
    </td>
    <td width="50%" align="center" valign="top">
      <strong>My orders</strong><br />
      <a href="docs/images/MyOrdersPage.png"><img src="docs/images/MyOrdersPage.png" alt="Buyer and seller views, order status and receipt confirmation" width="100%" /></a>
    </td>
  </tr>
</table>

<details>
<summary>Follow an order from checkout to receipt confirmation</summary>

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <strong>Checkout</strong><br />
      <a href="docs/images/CheckoutPage.png"><img src="docs/images/CheckoutPage.png" alt="Contact details, handoff method and amount due in person" width="100%" /></a>
    </td>
    <td width="50%" align="center" valign="top">
      <strong>Order receipt</strong><br />
      <a href="docs/images/OrderSuccessPage.png"><img src="docs/images/OrderSuccessPage.png" alt="Check the order number, item and amount before contacting the seller" width="100%" /></a>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top">
      <strong>Order details</strong><br />
      <a href="docs/images/OrderDetailPage.png"><img src="docs/images/OrderDetailPage.png" alt="Order progress, meeting point and issue reporting" width="100%" /></a>
    </td>
    <td width="50%" align="center" valign="top">
      <strong>Confirm receipt</strong><br />
      <a href="docs/images/campus/receive.webp"><img src="docs/images/campus/receive.webp" alt="Review the item and price before confirming receipt" width="100%" /></a>
    </td>
  </tr>
</table>

</details>

### Account and profile

Sign in with a student ID or phone number. The profile links to listings, orders, saved items and conversations.

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <strong>Sign in</strong><br />
      <a href="docs/images/LoginPage.png"><img src="docs/images/LoginPage.png" alt="Sign in with a student ID or phone number" width="100%" /></a>
    </td>
    <td width="50%" align="center" valign="top">
      <strong>My profile</strong><br />
      <a href="docs/images/UserProfilePage.png"><img src="docs/images/UserProfilePage.png" alt="Personal profile with campus, listings, orders, favorites and chat" width="100%" /></a>
    </td>
  </tr>
</table>

<details>
<summary>View registration and profile editing</summary>

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <strong>Create an account</strong><br />
      <a href="docs/images/campus/register.webp"><img src="docs/images/campus/register.webp" alt="Registration form with student ID and password" width="100%" /></a>
    </td>
    <td width="50%" align="center" valign="top">
      <strong>Edit profile</strong><br />
      <a href="docs/images/campus/edit-profile.webp"><img src="docs/images/campus/edit-profile.webp" alt="Edit the profile picture, bio and campus" width="100%" /></a>
    </td>
  </tr>
</table>

</details>

### Admin console

The dashboard tracks accounts, listings and orders. Search by order number to find both the transaction and its reports.

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <strong>Dashboard</strong><br />
      <a href="docs/images/BackgroundManagement.png"><img src="docs/images/BackgroundManagement.png" alt="Accounts, listings, orders and seven-day order value" width="100%" /></a>
    </td>
    <td width="50%" align="center" valign="top">
      <strong>Orders</strong><br />
      <a href="docs/images/campus/admin-orders.webp"><img src="docs/images/campus/admin-orders.webp" alt="Find orders and reports by order number" width="100%" /></a>
    </td>
  </tr>
</table>

<details>
<summary>View users, listings, categories and order reports</summary>

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <strong>Users</strong><br />
      <a href="docs/images/campus/admin-users.webp"><img src="docs/images/campus/admin-users.webp" alt="Search by student ID with phone numbers masked by default" width="100%" /></a>
    </td>
    <td width="50%" align="center" valign="top">
      <strong>Listings</strong><br />
      <a href="docs/images/campus/admin-products.webp"><img src="docs/images/campus/admin-products.webp" alt="Review listing images and trading status" width="100%" /></a>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top">
      <strong>Categories</strong><br />
      <a href="docs/images/campus/admin-categories.webp"><img src="docs/images/campus/admin-categories.webp" alt="Manage categories and review the item count for each" width="100%" /></a>
    </td>
    <td width="50%" align="center" valign="top">
      <strong>Order reports</strong><br />
      <a href="docs/images/campus/feedback.webp"><img src="docs/images/campus/feedback.webp" alt="Review the reporter, time and issue for a specific order" width="100%" /></a>
    </td>
  </tr>
</table>

</details>

[Mobile dialogs, empty views and retries](docs/images/campus/states.webp) · [Page not found](docs/images/campus/not-found.webp)

### Service monitoring

Twelve Grafana panels cover the API, realtime messaging, image processing and search synchronization services.

<p align="center">
  <a href="docs/images/GrafanaObservability.png"><img src="docs/images/GrafanaObservability.png" alt="Grafana dashboard for UniMart services" width="100%" /></a>
</p>

The [Grafana provisioning files](observability/grafana/provisioning/) configure panels for HTTP traffic, errors and P50/P95/P99 latency, the PostgreSQL pool, WebSocket authentication, the image queue and search sync.

---

## 🏗 System Architecture

```mermaid
flowchart TB
  subgraph Client["Browser Client"]
    SPA["React 18 SPA<br/>Vite 5 · TypeScript · Tailwind<br/>TanStack Query v5 · Zod 4"]
  end

  subgraph Edge["Edge Proxy"]
    Nginx["nginx :80<br/>SPA Static + Reverse Proxy<br/>/api · /uploads · /minio · /ws"]
  end

  subgraph Shared["Shared Contracts & Go Workspace"]
    Contracts["contracts/<br/>OpenAPI 3.0.3 · JSON Schema 2020-12"]
    Pkg["pkg/ (go.work)<br/>auth · metrics · objectstore · telemetry"]
  end

  subgraph Services["Polyglot Backend Services (No Node Runtime)"]
    API["Go API :8080<br/>chi · pgx · OrderService · /metrics"]
    RT["Go Realtime :8081<br/>WebSocket Gateway · /metrics"]
    Sync["Go Search-Sync :8083<br/>Incremental Watermark + Reconcile"]
    Worker["Go Image Worker :8082<br/>Bounded Pool · XAUTOCLAIM · DLQ"]
    Codec["Rust Codec Sidecar<br/>ravif (AVIF) · webp"]
    Migrate["Go Migrator (one-shot)<br/>Versioned SQL + Checksum Guard"]
  end

  subgraph Data["Data & Messaging Layer"]
    PG[("PostgreSQL 16<br/>Row Locks · Integrity Constraints")]
    Redis[("Redis 7<br/>Rate Limit · jti Denylist<br/>WS Tickets · Pub/Sub · Streams")]
    Meili[("Meilisearch 1.13<br/>Typo Tolerance · Facets")]
    MinIO[("MinIO (S3)<br/>Originals + AVIF/WebP")]
  end

  subgraph Obs["Observability Stack"]
    Prom["Prometheus :9090<br/>4 Scrape Targets"]
    OTel["OTel Collector :4317/4318"]
    Tempo["Tempo :3200 (Traces)"]
    Loki["Loki :3100 (Logs)"]
    Grafana["Grafana :3001<br/>12-Panel Dashboard"]
  end

  SPA --> Nginx
  Nginx -->|"/api/* · /uploads/*"| API
  Nginx -->|"/minio/*"| MinIO
  Nginx -->|"/ws?ticket=..."| RT

  API --> PG
  API --> Redis
  API --> Meili
  API --> MinIO

  RT -->|"GETDEL ticket / PubSub / Revoke"| Redis
  RT --> PG

  Sync -->|"updated_at watermark"| PG
  Sync -->|"upsert / prune"| Meili

  Redis -->|"XREADGROUP / XAUTOCLAIM"| Worker
  Worker --> Codec
  Worker --> MinIO

  Migrate --> PG

  Contracts -.->|"codegen TS + Go"| SPA
  Contracts -.->|"codegen Go"| API
  Pkg -.-> API
  Pkg -.-> RT
  Pkg -.-> Worker

  Prom -->|"scrape /metrics"| API
  Prom -->|"scrape /metrics"| RT
  Prom -->|"scrape /metrics"| Worker
  Prom -->|"scrape /metrics"| Sync
  API -.->|"OTLP"| OTel
  RT -.->|"OTLP"| OTel
  Worker -.->|"OTLP"| OTel
  OTel --> Tempo
  Prom --> Grafana
  Tempo --> Grafana
  Loki --> Grafana
```

---

## 🔄 Core Engineering Flows

### 1. Concurrency-Safe Ordering & Async Search Sync

Prevents double-selling a single-stock second-hand item under burst concurrency while keeping search index updates off the critical write path.

```mermaid
sequenceDiagram
  autonumber
  participant B1 as Buyer A
  participant B2 as Buyer B (concurrent)
  participant API as Go API (OrderService)
  participant PG as PostgreSQL 16
  participant MS as Meilisearch

  par Concurrent Checkout
    B1->>API: POST /api/orders (productId=42)
    B2->>API: POST /api/orders (productId=42)
  end

  API->>PG: BEGIN + SELECT status FROM product WHERE id=42 FOR UPDATE
  Note over PG: Buyer A acquires row lock;<br/>Buyer B blocks until commit
  API->>PG: UPDATE product SET status='RESERVED' + INSERT orders (price_snapshot)
  PG-->>API: COMMIT (Order #101)
  API-->>B1: 200 OK (typed contract.Order)
  API--)MS: Async sync (remove reserved item from on-sale index)

  PG-->>API: Buyer B sees status='RESERVED'
  API-->>B2: 400 / 409 Conflict (already reserved/sold)
```

### 2. Single-Use WebSocket Ticket & Instant Ban Revocation

Avoids leaking bearer JWTs in WebSocket URLs or proxy logs and guarantees banned users are evicted from open sockets immediately.

```mermaid
sequenceDiagram
  autonumber
  participant FE as React (useChatSocket)
  participant API as Go API
  participant Redis as Redis 7
  participant RT as Go Realtime Gateway

  FE->>API: POST /api/chat/ws-ticket { sessionId } (Bearer JWT)
  API->>Redis: SET ws:ticket:<rand> { userId, sessionId } EX 30
  API-->>FE: 200 { ticket, expiresIn: 30 }

  FE->>RT: WS Upgrade /ws?ticket=<rand>&sessionId=7
  RT->>Redis: GETDEL ws:ticket:<rand> (atomic single-use consume)
  RT->>Redis: Verify user not revoked + SUBSCRIBE chat:session:7 & auth:revoke
  RT-->>FE: 101 Switching Protocols

  Note over API,RT: Admin bans user → API marks user revoked in Redis & PUBLISH auth:revoke
  API->>Redis: PUBLISH auth:revoke { userId }
  Redis-->>RT: Revocation event
  RT-->>FE: Close WebSocket (4001) & increment unimart_realtime_revoked_disconnects_total
```

### 3. Direct-to-MinIO Upload & Resilient Image Pipeline

Offloads binary bytes from the API server while enforcing magic-byte/size validation and fault-tolerant async AVIF/WebP transcoding.

```mermaid
sequenceDiagram
  autonumber
  participant FE as Browser
  participant API as Go API
  participant MinIO as MinIO (S3)
  participant Redis as Redis Streams
  participant Worker as Go Worker Pool (N=4)
  participant Rust as Rust Codec Sidecar

  FE->>API: POST /api/upload/presign
  API-->>FE: Presigned PUT URL + objectKey
  FE->>MinIO: Direct PUT object (via /minio proxy)
  FE->>API: POST /api/upload/complete { objectKey }
  API->>MinIO: Stat + Sniff magic bytes (JPEG/PNG/WebP/GIF, ≤10 MB)
  alt Invalid type or disguised payload
    API->>MinIO: DeleteObject (purge)
    API-->>FE: 400 Bad Request
  else Valid image
    API->>Redis: XADD unimart:image:optimize (with OTel traceparent)
    API-->>FE: 200 { url }
  end

  loop Bounded Worker Pool + Periodic XAUTOCLAIM PEL Recovery
    Worker->>Redis: XREADGROUP / XAUTOCLAIM idle pending jobs
    Worker->>MinIO: Download original
    Worker->>Rust: Encode AVIF + WebP derivatives
    alt Smaller bytes produced
      Worker->>MinIO: Upload optimized + .avif + .webp
      Worker->>Redis: XACK
    else Exceeds max retries (3)
      Worker->>Redis: Write dead-letter record, then XACK
    end
  end
```

---

## 💡 Engineering Highlights

| Area                                 | Problem Addressed                                                                                                         | Implemented Solution & Outcome                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Shared Go `pkg/` + `go.work`**     | Telemetry, JWT auth, and MinIO clients duplicated across 3 Go services                                                    | Extracted shared `pkg/` module (`auth`, `metrics`, `objectstore`, `telemetry`) via `go.work` and local `replace` directives; removed 11 duplicate files while keeping isolated Docker builds (`GOWORK=off`)                                                                                                                                                                       |
| **Domain Store & Service Split**     | 48-method `store.Store` God interface and cross-domain logic in HTTP handlers                                             | Split `store.Store` into 7 focused domain interfaces (`AuthStore`, `ProductStore`, `OrderStore`, etc.), extracted `service.OrderService`, and replaced all 58 hand-built `map[string]interface{}` responses with generated `contract.*` structs                                                                                                                                   |
| **Query & Sync Optimization**        | Order list N+1 queries, unbounded list endpoints, full-table search scans                                                 | Batch pre-hydration (`hydrateOrders`) + SQL status filter & bounded pagination (`limit`/`offset`/`beforeId`); `search-sync` upgraded to `updated_at` watermark incremental sync + periodic full reconcile                                                                                                                                                                         |
| **Upload & Auth Hardening**          | Disguised uploads, spoofed proxy IPs, WS token leakage, banned user sessions                                              | Magic-byte sniffing & object purge on failure, 1 MB JSON body guard, trusted-proxy rate limiting, immediate Redis user-ban revocation, single-use 30 s WS tickets with exponential backoff reconnect                                                                                                                                                                              |
| **Resilient Stream Worker**          | Crashed workers leaving orphaned PEL jobs and unbounded goroutines                                                        | Bounded concurrency pool (`IMAGE_WORKER_CONCURRENCY=4`), periodic `XAUTOCLAIM` recovery, pending-aware atomic dead-letter write plus `XACK`, retry tracking (`MAX_RETRIES=3`), derivative upload retries, graceful channel drain, `/health` & `/metrics`                                                                                                                          |
| **Modern React SPA & Design System** | Raw `useEffect` fetch boilerplate, 39 blocking `alert`/`confirm` calls, inconsistent page styling, 1,172-line `Admin.tsx` | Unified **Campus Blue** token system (`BrandLogo`, shared `Footer`, local WebP illustrations and avatars, inline SVG image fallbacks, interactive Home Quick-Sell), **TanStack Query v5** (`queryKeys` + cache invalidation), global `ErrorBoundary` + `notify`/`confirmAction` bus (`0` native alerts), light-workspace 5-tab `Admin`, and `@unimart/shared` runtime Zod schemas |

---

## 📊 Benchmarks & Verification

### Live k6 Mixed Workload & Concurrent Oversell Test (`perf/k6-mixed-workload.js`)

Executed against the live Docker Compose stack through nginx (`BASE_URL=http://frontend/api`) with 8 browsing/searching VUs running alongside 8 concurrent buyers racing on the same single-stock listing:

| Metric                                            | Threshold    | Verified Result           | Status |
| ------------------------------------------------- | ------------ | ------------------------- | :----: |
| Total functional assertions                       | `100%`       | **490 / 490**             |   ✅   |
| Concurrent order race successes (8 VUs)           | `count == 1` | **1**                     |   ✅   |
| Concurrent order race conflicts (8 VUs)           | `count >= 1` | **7** (0 oversells)       |   ✅   |
| Browse & search latency (`browse_latency_ms` P95) | `< 400 ms`   | **6.79 ms** (avg 3.26 ms) |   ✅   |
| Overall HTTP request duration P95 (498 reqs)      | —            | **8.51 ms**               |   ✅   |

### Multi-Layer Automated Quality Gate

| Layer                     | Tooling                                             | Verified Scope                                                                                                                                                                                                                                        |
| ------------------------- | --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Go Modules (×4)**       | `gofmt` + `go vet` + `go test -race`                | `pkg`, `api` (with live PostgreSQL 16 `pgx` & migration integration tests), `realtime`, `worker`                                                                                                                                                      |
| **Rust Codec Sidecar**    | `cargo test --locked`                               | AVIF (`ravif`) & WebP (`webp`) encoding pipeline and malformed-input handling                                                                                                                                                                         |
| **Frontend SPA**          | ESLint + `tsc` + Vitest + Testing Library           | `npm --workspace unimart-frontend run test:ci` covers auth, HTTP refresh, query-cache isolation, pagination, chat, order interactions, admin and forms. Coverage includes all `src/**/*.ts(x)` with the original grouped gate retained for core files |
| **API & Event Contracts** | `openapi-typescript` + `node --test` + Ajv          | Contract tests cover order contact snapshots, exact order chat sessions, reports, pagination and generated Go/TS/Zod parity. Run `npm run test:contract` for the current count                                                                        |
| **Full-Stack Regression** | Docker Compose + Acceptance + Playwright + k6       | Acceptance covers migration, order protection, contact/report persistence and restart behavior. Playwright covers account switching, exact order chat participants, reports and realtime chat. Run the commands for the current count                 |
| **Security Pipeline**     | GitHub CodeQL + `npm audit` + `govulncheck` + Trivy | Static analysis (Go & TS), zero high prod npm advisories, Go vulnerability check across all 4 modules, filesystem scan                                                                                                                                |

---

## 🛠 Tech Stack

| Layer             | Technologies                                                                                                           |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------- |
| **Frontend**      | React 18, TypeScript 5, Vite 5, TanStack Query v5, React Router v7, Tailwind CSS 3, Framer Motion, Recharts, Axios     |
| **Backend (Go)**  | Go 1.26 (`go.work`), `chi` v5, `pgx` v5, `golang-jwt/jwt/v5`, `go-redis` v9, `minio-go` v7, `prometheus/client_golang` |
| **Media Codec**   | Rust (`ravif`, `webp`) standalone sidecar binary invoked by `image-worker`                                             |
| **Data & Search** | PostgreSQL 16 (versioned SQL migrations `0001`–`0004`), Redis 7, Meilisearch 1.13, MinIO (S3)                          |
| **Contracts**     | OpenAPI 3.0.3, JSON Schema 2020-12, `packages/shared` (Zod 4 + generated TS DTOs), Go `contract`                       |
| **Observability** | Prometheus, Grafana 11 (12-panel provisioned dashboard), OpenTelemetry Collector, Tempo, Loki                          |
| **DevOps & QA**   | Docker Compose, nginx, GitHub Actions (7 CI jobs + Security workflow), Vitest, Playwright, k6, Husky                   |

---

## 📁 Directory Structure

```text
UniMart/
├── go.work                     # Multi-module Go workspace (pkg, api, realtime, worker)
├── pkg/                        # Shared Go module: auth, metrics, objectstore, telemetry
├── api/                        # Go REST API, incremental search-sync, SQL migrator & migrations/
├── realtime/                   # Go WebSocket gateway (single-use ticket + Redis Pub/Sub)
├── worker/                     # Go Redis Streams image worker (bounded pool, XAUTOCLAIM, DLQ)
├── codec-rust/                 # Rust AVIF/WebP encoder sidecar
├── contracts/                  # OpenAPI 3.0.3 & Redis Stream event JSON Schema + contract tests
├── packages/shared/            # Shared Zod schemas, DTOs, and OpenAPI-generated TS types
├── frontend/                   # React 18 + Vite SPA (Campus Blue UI, TanStack Query, modular admin/, Vitest, nginx)
├── observability/              # Prometheus (4 targets), Grafana 12-panel dashboard, Tempo, Loki, OTel
├── perf/                       # k6 smoke & mixed workload / concurrent oversell scripts
├── e2e/                        # Playwright cross-browser & WebSocket smoke specs
├── scripts/                    # Contract codegen, Docker acceptance runner, CI helpers
├── docs/                       # Deployment guide, acceptance testing guide, screenshots
└── .github/workflows/          # CI (7 jobs) & Security (CodeQL, npm audit, govulncheck, Trivy)
```

Deep-dive module docs: [frontend/ARCHITECTURE.md](./frontend/ARCHITECTURE.md) · [contracts/README.md](./contracts/README.md) · [worker/README.md](./worker/README.md) · [docs/deployment.md](./docs/deployment.md) · [docs/testing-acceptance.md](./docs/testing-acceptance.md)

---

## 🚀 Quick Start

### Option A — Full Stack with Docker Compose (Recommended)

Brings up all 15 services (nginx, Go API, Realtime WS, Search-Sync, Image Worker + Rust Codec, PostgreSQL 16, Redis 7, Meilisearch, MinIO, Prometheus, Grafana, OTel Collector, Tempo, Loki):

```bash
cp .env.docker.example .env
# Edit .env to set your own POSTGRES_PASSWORD and JWT_SECRET

docker compose --env-file .env up -d --build
```

> **Mirror Tip:** If `proxy.golang.org` is slow in your network, pass `--build-arg GOPROXY=https://goproxy.cn,direct` to `docker compose build`.

| Service           | URL                   | Notes                                                            |
| ----------------- | --------------------- | ---------------------------------------------------------------- |
| **Web App (SPA)** | http://localhost      | nginx serving SPA + proxying `/api`, `/uploads`, `/ws`, `/minio` |
| **Go API**        | http://localhost:8080 | `/health`, `/metrics` (Prometheus RED + DB pool)                 |
| **Grafana**       | http://localhost:3001 | Default `admin` / `admin` → _UniMart Overview_ (12 panels)       |
| **Prometheus**    | http://localhost:9090 | Targets page verifies all 4 Go services UP                       |
| **MinIO Console** | http://localhost:9001 | S3 bucket browser (`minioadmin` / `minioadmin`)                  |

### Option B — Local Development

```bash
# 1. Install frontend & shared workspace dependencies
npm install

# 2. Boot PostgreSQL & Redis
docker compose --env-file .env.docker.example up -d postgres redis

# 3. Apply versioned SQL migrations & idempotent category seed
export DATABASE_URL="postgresql://unimart:unimart_dev_password@localhost:5432/unimart?sslmode=disable"
npm run db:migrate

# 4. Run Go API (:8080) + Vite dev server (:5173)
npm run dev
```

### Common Verification Commands

```bash
npm run test:ci            # Lint + typecheck + contract drift check + contract/frontend tests + build
npm run test:go            # Run go test across pkg, api, realtime, and worker
npm run test:acceptance    # Full-stack Docker API, migration and persistence regression
npm run test:e2e           # Playwright browser & realtime WebSocket suite
npm run perf:mixed         # k6 browse/search + concurrent order-race benchmark
```

For browser, Docker and k6 acceptance, use the isolated Compose overlay and explicit endpoint variables documented in [docs/testing-acceptance.md](./docs/testing-acceptance.md). This keeps the test traffic away from any existing local stack.

---

## 🗄 Database Design

Managed by `api/cmd/migrate` with checksum verification (`schema_migrations`):

- **`0001_baseline.sql`**: Core relational tables (`user`, `user_profile`, `category`, `product`, `product_image`, `orders`, `chat_session`, `chat_message`, `favorite`, `refresh_session`) with composite indexes on listing/sorting paths (`status + created_at`, `seller_id + created_at`, `status + price`).
- **`0002_integrity_constraints.sql`**: Soft-delete / `ON DELETE RESTRICT` & `SET NULL` referential integrity hardening, positive-price and status check constraints, and idempotent upgrade safety for existing volumes.
- **`0003_order_integrity_and_contact_snapshot.sql`**: Contact and remark snapshots on orders plus a partial unique index that permits at most one `PENDING` or `SHIPPED` order per product. The migration aborts and rolls back when legacy duplicate active orders exist. Resolve those orders through business review before retrying.
- **`0004_order_reports.sql`**: Durable order reports with order/user foreign keys, length checks and administrator paging indexes.

Orders, the `RESERVED` product transition and the initial `SYSTEM` chat message are committed in one PostgreSQL transaction. If the message insert fails, the order and reservation roll back together. Public search also rechecks PostgreSQL when Meilisearch returns a stale product document.

---

## 📄 License

Distributed under the **MIT License**. See [LICENSE](./LICENSE) for full details.

Copyright (c) 2026 WangZhongWu
