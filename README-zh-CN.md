# UniMart

<p align="center">
  <strong>多语言后端驱动的校园二手交易平台</strong>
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

**语言：** [English](./README.md) | 简体中文

---

## 目录

- [项目简介](#项目简介)
- [项目截图](#项目截图)
- [工程决策亮点](#工程决策亮点)
- [功能模块](#功能模块)
- [技术栈](#技术栈)
- [系统架构](#系统架构)
- [目录结构](#目录结构)
- [快速开始](#快速开始)
- [Docker 部署](#docker-部署)
- [测试与质量保障](#测试与质量保障)
- [CI/CD](#cicd)
- [数据库设计](#数据库设计)
- [后续规划](#后续规划)
- [简历描述参考](#简历描述参考)
- [License](#license)

---

## 项目简介

UniMart 是一个面向高校学生的校园二手商品交易平台。学生可以在平台上发布闲置物品、浏览商品列表、通过分类和关键词筛选商品、完成交易并管理订单，买卖双方还可以通过站内消息沟通交易细节。

**这不是一个纯页面展示项目**，而是一个包含以下能力的完整全栈工程：

- **前后端分离**：React SPA 通过 nginx 访问 Go REST API（`/api`），访问令牌只在内存中，刷新令牌走 httpOnly Cookie
- **共享契约层**：`contracts/openapi.yaml` 是 REST 契约源，TypeScript 与 Go 类型均由它生成；`packages/shared` 持有 Zod Schema 与前端 DTO
- **多语言后端**：Go API（chi + pgx）、Go WebSocket 网关（Redis Pub/Sub）、Go 搜索同步（Meilisearch）、Go 图片 Worker + Rust AVIF/WebP 编解码 sidecar；生产环境没有 Node 运行时
- **数据库驱动**：PostgreSQL 16，版本化 SQL 迁移由 Go 迁移器执行，含索引设计与幂等分类种子
- **多层测试**：各 Go 服务的单元/Handler 测试 + 前端 Vitest + 契约测试（`node --test` + Ajv）+ Docker API 端到端回归
- **容器化部署**：Docker Compose 编排 nginx、Go 各服务、Meilisearch、MinIO、Redis、PostgreSQL 与可观测性栈，一条命令本地拉起全栈

---

## 项目截图

### 首页

![首页](docs/images/HomePage.png)

### 商品列表

![商品列表](docs/images/ProductList.png)

### 发布商品

![发布商品](docs/images/PublishPage.png)

### 后台管理

![后台管理](docs/images/BackgroundManagement.png)

**四层自动化质量保障：**

| 层级                    | 工具                           | 覆盖                                                                                                             |
| ----------------------- | ------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| Go API                  | `go test ./...`（`api/`）      | 认证/令牌生命周期、各业务域 Handler 契约、Meilisearch 客户端、配置解析、迁移器及 pgx PostgreSQL 集成测试         |
| Go 实时网关             | `go test ./...`（`realtime/`） | WebSocket 握手/JWT/黑名单、Origin 校验、双端广播、重连与 OTLP 遥测                                               |
| Go Worker & Rust 编解码 | `go test` + `cargo test`       | 图片缩放/压缩、不变大才覆盖、路径穿越拦截、损坏文件安全处理、事件契约校验与 AVIF/WebP 编码 sidecar               |
| 前端组件/逻辑           | Vitest 1 + Testing Library     | 组件渲染、服务端登出、分页加载、个人资料编辑、管理后台与 API 客户端测试                                          |
| 契约层                  | `node --test` + Ajv 2020       | OpenAPI/JSON Schema 请求与响应示例、生成类型及严格 Zod 一致性校验                                                |
| 整栈 API 与 E2E 回归    | Docker Compose + Playwright    | `npm run test:acceptance` 与 `npm run test:e2e` 验收 nginx、预签名 MinIO 直传、AVIF/WebP 协商、搜索、WS 与持久化 |

---

## 工程决策亮点

> 每条都按「问题 → 决策 → 结果」组织，而不是罗列技术名词。

| 决策                               | 解决的问题                                               | 落地方式与结果                                                                                                                                                                                                                                                           |
| ---------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **共享契约层（TypeScript + Zod）** | 前后端字段与校验规则漂移                                 | `@unimart/shared` 导出 DTO 与 Zod Schema 供前端表单 `safeParse`；Go Handler 使用由 OpenAPI 生成的类型，契约测试校验 Zod 示例仍满足 OpenAPI 定义                                                                                                                          |
| **契约优先的 REST + 事件层**       | 多语言服务之间字段漂移、无版本约束                       | `contracts/openapi.yaml` 与带版本的 Redis Stream 事件 JSON Schema 作为契约源；TS/Go 类型生成并提交，CI 校验生成新鲜度并用 Ajv 验证示例与 Zod 一致性                                                                                                                      |
| **双 Token 认证**                  | XSS 窃取令牌与无感刷新的权衡                             | 访问令牌只存内存；刷新令牌放 `httpOnly` Cookie，哈希落库并支持轮转（rotation）与吊销                                                                                                                                                                                     |
| **Redis 限流与访问令牌吊销**       | 登录接口被暴力尝试、登出后 access token 在有效期内仍可用 | 认证路由使用基于 Redis 的固定窗口限流（按 `X-Forwarded-For` 真实 IP，返回 `RateLimit-*` / `Retry-After` 响应头，超限返回 429）；登出时把 access token 的 `jti` 写入 Redis 黑名单（TTL = 剩余有效期），改密码时吊销全部 refresh session。Redis 故障时降级放行以保证可用性 |
| **Go API + Redis Stream**          | 大图上传阻塞接口、浪费带宽与存储                         | 上传接口落盘（MinIO 预签名上传或本地兜底）后向 Redis Stream `XADD` 任务（best-effort，不影响上传成功）；Go 消费组异步将宽度超过 1600px 的 JPEG/PNG 缩放并重新压缩，先写临时文件且仅在体积变小时原子替换；失败任务写入死信流。队列中的路径会校验目录穿越                  |
| **Go 单一公共 API**                | 两套 API 实现难以保持一致                                | `api/` 用 chi + pgx 与 OpenAPI 生成类型提供全部 REST 业务域（认证、商品、分类、用户、收藏、订单、聊天、后台、上传）；nginx 将 `/api/*`、`/uploads/*` 转给它，`/ws` 转给实时网关。平价达成后 Node 工作区已删除                                                            |
| **订单状态机 + 事务保护**          | 并发下单超卖、非法状态流转                               | 状态迁移在 pgx 事务内用带条件的 `UPDATE ... WHERE status = $expected` 完成；价格写入 `snapshot` 保证历史准确                                                                                                                                                             |
| **Store/Handler 分层**             | 业务逻辑与 HTTP 耦合，难以单测                           | chi 路由 → Handler（校验、响应包裹、错误映射）→ `store.Store` 接口（pgx 实现）；Handler 用内存替身单测，SQL 集中在一处                                                                                                                                                   |
| **数据库建模与索引**               | 列表筛选/排序在数据量增大后变慢                          | 针对 `status + createdAt`、`sellerId + createdAt`、`status + price` 等查询路径建复合索引；`ProductImage` 带 `sort_order`                                                                                                                                                 |
| **工程化与 CI**                    | 提交质量参差、集成回归靠手测                             | ESLint + Prettier + Husky/lint-staged 本地守门；GitHub Actions 依次执行 lint → typecheck → test → build，再用 Docker Compose 拉起整栈跑 API 验收回归                                                                                                                     |

---

## 功能模块

| 模块        | 功能说明                                                                                                  | 状态      |
| ----------- | --------------------------------------------------------------------------------------------------------- | --------- |
| 用户认证    | 注册、登录、登出、JWT + 刷新令牌、Cookie 管理、认证接口限流、已吊销令牌拦截                               | ✅ 已实现 |
| 用户资料    | 头像上传、昵称/院系/年级/简介编辑                                                                         | ✅ 已实现 |
| 商品发布    | 商品创建、多图上传、分类选择、价格设置                                                                    | ✅ 已实现 |
| 商品管理    | 编辑、下架/重新上架、删除                                                                                 | ✅ 已实现 |
| 商品浏览    | 列表分页、分类筛选、价格区间、关键词搜索、商品详情                                                        | ✅ 已实现 |
| 收藏夹      | 收藏/取消收藏、收藏列表                                                                                   | ✅ 已实现 |
| 订单管理    | 创建订单、订单列表、状态流转（待发货 PENDING→已发货 SHIPPED→已完成 COMPLETED/已取消 CANCELLED）、价格快照 | ✅ 已实现 |
| 站内消息    | 买卖双方围绕商品建立会话、发送消息、消息已读/撤回                                                         | ✅ 已实现 |
| 文件上传    | 商品图片/头像上传、MinIO 预签名直传、Go Worker 异步压缩                                                   | ✅ 已实现 |
| 后台管理    | 用户列表与管理、商品列表与管理、订单列表查看                                                              | ✅ 已实现 |
| 搜索        | Meilisearch 关键词检索、分面与拼写容错，由 PostgreSQL 定期同步                                            | ✅ 已实现 |
| 实时聊天    | WebSocket 网关 + Redis Pub/Sub 广播，REST 兜底                                                            | ✅ 已实现 |
| 自动化测试  | 各 Go 服务测试、前端 Vitest、契约测试、Docker API 回归                                                    | ✅ 已实现 |
| Docker 部署 | 一键 Compose 启动，nginx 反向代理 `/api`、`/uploads`、`/ws`                                               | ✅ 已实现 |

---

## 技术栈

| 分类        | 技术                                                                                  |
| ----------- | ------------------------------------------------------------------------------------- |
| 前端        | React 18、Vite 5、TypeScript 5、Tailwind CSS 3、React Router v7、Axios、Framer Motion |
| 公共 API    | Go 1.26、chi v5、pgx v5、OpenAPI 生成类型、JWT + bcrypt                               |
| 实时网关    | Go 1.26 WebSocket 网关、Redis Pub/Sub                                                 |
| 搜索        | Meilisearch 1.13 + Go 同步 Worker（定期 PostgreSQL 快照与失效文档清理）               |
| 数据库      | PostgreSQL 16，版本化 SQL 迁移由 `api/cmd/migrate` 执行                               |
| 缓存与安全  | Redis 7、固定窗口限流、JWT `jti` 黑名单                                               |
| 对象存储    | MinIO（S3 兼容）、预签名 PUT 直传、AVIF/WebP 协商分发                                 |
| 认证        | JWT（`golang-jwt/jwt/v5`）、bcrypt、httpOnly Cookie                                   |
| 异步 Worker | Go 1.26、`go-redis` v9、`golang.org/x/image`（CatmullRom 缩放）、Redis Streams        |
| 编解码      | Rust AVIF/WebP sidecar（`ravif`、`webp`），由 Go Worker 调用                          |
| 共享契约    | `packages/shared`、Zod 4、OpenAPI 3.0.3、JSON Schema 2020-12、生成的 TS/Go 类型       |
| 测试        | Go `testing`、Vitest 1、@testing-library/react、`node --test` + Ajv、Playwright、k6   |
| 可观测性    | OpenTelemetry Collector、Tempo、Prometheus、Grafana、Loki                             |
| 工程化      | ESLint 8、Prettier 3、Husky 9、lint-staged 15、Turborepo                              |
| 容器化      | Docker、Docker Compose、nginx                                                         |
| CI/CD       | GitHub Actions、CodeQL、Trivy、govulncheck                                            |

---

## 系统架构

```
                              ┌─────────────────────────────────────────────┐
                              │             contracts/                      │
                              │   OpenAPI 3.0.3  ·  事件 JSON Schema         │
                              └───────────────┬─────────────────┬───────────┘
                                              │ 生成             │ 生成
                         ┌────────────────────┘                 └─────────────────────┐
                         ▼                                                             ▼
  ┌──────────┐    ┌──────────────────────────┐   HTTP /api/*   ┌─────────────────────────────┐
  │          │    │        frontend/          │ ─────────────► │            api/             │
  │  用户浏览器 │───►│  React 18 · Vite · TS     │                │  Go · chi · pgx · JWT       │
  │          │    │  Tailwind CSS · Router v6  │ ◄─────────────│  OpenAPI 生成类型            │
  └──────────┘    └──────────────────────────┘   JSON 响应     └──────────┬──────────────────┘
         │                                                                 │
         │ /ws                                          ┌──────────────────┼──────────────────┐
         ▼                                              ▼                  ▼                  ▼
  ┌───────────────┐                            ┌───────────────┐  ┌───────────────┐  ┌───────────────┐
  │  realtime/    │◄──── Redis Pub/Sub ────────│  PostgreSQL   │  │     Redis     │  │  Meilisearch  │
  │  Go WS 网关   │                            │  16 + SQL 迁移│  │ 限流/黑名单   │  │  + 同步任务   │
  └───────────────┘                            └───────┬───────┘  │ 队列/pub-sub  │  └───────────────┘
                                                       │          └───────┬───────┘
                                                       │                  │ XREADGROUP
                                                       │          ┌───────▼────────┐
                                                       │          │  worker/ (Go)  │──► codec-rust（AVIF/WebP）
                                                       └─────────►│  MinIO / S3    │
                                                                  └────────────────┘

  ╔══════════════════════════════════════════════════════════════════════════════════╗
  ║  DevOps                                                                          ║
  ║                                                                                  ║
  ║  Docker Compose ──► nginx (80) · api (8080) · realtime (8081) · migrate（一次性）║
  ║                     postgres · redis · meilisearch · minio · worker · loki        ║
  ║                                                                                  ║
  ║  GitHub Actions  ──► lint → typecheck → 契约 → 测试 → build                      ║
  ║                            └──► Docker API 回归测试 (docker-acceptance.mjs)        ║
  ╚══════════════════════════════════════════════════════════════════════════════════╝
```

> 交互图（GitHub 原生渲染）：

```mermaid
flowchart LR
  subgraph Client["浏览器 / Browser"]
    SPA["React 18 SPA<br/>Vite · Tailwind · React Router"]
  end

  subgraph Sources["契约源"]
    Contract["contracts/openapi.yaml<br/>+ 事件 JSON Schema"]
  end

  subgraph Stack["Docker Compose 运行栈"]
    Nginx["nginx :80<br/>静态资源 + 反向代理"]
    Migrate["migrate（一次性）<br/>SQL 迁移 + 种子"]
    GoAPI["Go API :8080<br/>chi · pgx · MinIO"]
    Realtime["Go realtime :8081<br/>WebSocket 网关"]
    SearchSync["search-sync<br/>PostgreSQL → Meilisearch"]
    DB[("PostgreSQL 16")]
    Redis[("Redis 7<br/>限流 · 黑名单 · Streams · Pub/Sub")]
    Meili[("Meilisearch 1.13")]
    Minio[("MinIO / S3")]
    Worker["Go 图片 Worker<br/>+ Rust codec sidecar"]
  end

  SPA -->|"HTTP /api/* (JWT / Cookie)"| Nginx
  Nginx -->|"/api/* + /uploads/*"| GoAPI
  Nginx -->|"/ws"| Realtime
  GoAPI -->|"pgx"| DB
  GoAPI -->|"INCR / SETEX / PUBLISH / XADD"| Redis
  GoAPI -->|"预签名 PUT / 对象读取"| Minio
  Realtime -->|"SUBSCRIBE"| Redis
  SearchSync -->|"快照读取"| DB
  SearchSync -->|"写入索引"| Meili
  Redis -->|"XREADGROUP"| Worker
  Worker -->|"优化后对象"| Minio
  Migrate -->|"建表 + 种子"| DB
  SPA -.->|"import 生成类型与 Zod schema"| Contract
  GoAPI -.->|"生成的 Go 类型"| Contract
```

---

## 目录结构

```text
UniMart/
├─ frontend/              # React + Vite SPA（含 Tailwind、Vitest、nginx、Dockerfile）
├─ api/                   # Go 公共 API（全部 REST 域、pgx + chi、迁移文件与 migrate 命令）
├─ realtime/              # Go WebSocket 网关（Redis Pub/Sub）
├─ worker/                # Go 图片压缩 Worker（Redis Streams 消费者、Dockerfile）
├─ codec-rust/            # Rust AVIF/WebP 编码侧车（ravif + webp）
├─ contracts/             # OpenAPI + 事件 JSON Schema（契约源）
├─ packages/
│  └─ shared/             # 共享 Zod Schema、DTO 与生成的契约类型
├─ observability/         # Prometheus、Grafana provisioning、Loki 配置
├─ e2e/                   # Playwright 冒烟测试
├─ perf/                  # k6 搜索/接口压测脚本
├─ scripts/               # 辅助脚本（Docker 验收、CI 脚本、契约生成）
├─ docs/                  # 部署、测试与迁移方案文档
├─ .github/workflows/     # GitHub Actions CI 配置
├─ .workflow/             # Gitee Go 流水线配置
├─ docker-compose.yml     # Docker Compose 编排配置
├─ .env.docker.example    # Docker 环境变量模板
└─ package.json           # npm workspaces 根配置
```

子模块架构详情：

- [frontend/ARCHITECTURE.md](./frontend/ARCHITECTURE.md)
- [contracts/README.md](./contracts/README.md)
- [worker/README.md](./worker/README.md)

---

## 快速开始

### 环境要求

- Node.js 20+（仅前端与工具链，生产无 Node 运行时）
- npm 10+
- Go 1.26+（`api/`、`realtime/`、`worker/`）
- PostgreSQL 16 与 Redis 7（或直接使用 Docker 方案）

### 1. 安装依赖

```bash
npm install
```

### 2. 启动 PostgreSQL 与 Redis

```bash
docker compose up -d postgres redis
```

### 3. 执行迁移与分类种子

```bash
export DATABASE_URL='postgresql://campus_market:password@localhost:5432/campus_market'
npm run db:migrate       # 应用 api/migrations/*.sql 并写入默认分类
```

迁移器把已执行文件记录在 `schema_migrations`；若数据库已具备全部核心表则自动“认领”为已迁移；若已执行的迁移文件被改动则直接报错退出。

### 4. 启动开发服务器

```bash
npm run dev              # Go API :8080 + Vite 开发服务器 :5173
```

| 服务     | 地址                         |
| -------- | ---------------------------- |
| 前端     | http://localhost:5173        |
| Go API   | http://localhost:8080        |
| 健康检查 | http://localhost:8080/health |

---

## Docker 部署

一条命令拉起 nginx、Go API、实时网关、图片 Worker、Meilisearch、MinIO、Redis、PostgreSQL 与可观测性栈：

```bash
# 1. 复制环境变量模板
cp .env.docker.example .env

# 2. 按实际情况修改 .env（至少替换数据库密码和 JWT_SECRET）

# 3. 构建并启动
docker compose up --build -d
```

| 服务         | 地址                                                             |
| ------------ | ---------------------------------------------------------------- |
| 前端         | http://localhost                                                 |
| Go API       | http://localhost:8080（`/api/*`、`/uploads/*` 经 nginx 转发）    |
| 实时网关     | 经 nginx 的 `ws://localhost/ws`；容器内部 `http://realtime:8081` |
| Grafana      | http://localhost:3001                                            |
| Prometheus   | http://localhost:9090                                            |
| MinIO 控制台 | http://localhost:9001                                            |
| PostgreSQL   | localhost:5432                                                   |
| Redis        | 仅容器网络内部（`redis:6379`）                                   |
| Meilisearch  | 仅容器网络内部（`http://meilisearch:7700`）                      |
| 图片 Worker  | 仅容器网络内部（消费 `unimart:image:optimize` 的 Go 服务）       |

```bash
docker compose logs -f        # 查看日志
docker compose down           # 停止服务
docker compose down -v        # 停止并清除数据卷
```

> 详细配置说明、初始化机制、生产注意事项见 [docs/deployment.md](./docs/deployment.md)。

---

## 测试与质量保障

| 类型              | 工具                       | 说明                                                                          |
| ----------------- | -------------------------- | ----------------------------------------------------------------------------- |
| 代码规范          | ESLint + Prettier          | 统一代码风格，支持 TypeScript + React                                         |
| 提交检查          | Husky + lint-staged        | pre-commit 自动格式化与 ESLint 修复（仅暂存文件）                             |
| 类型检查          | TypeScript 5               | 共享包与前端类型校验                                                          |
| Go API 测试       | `go test ./...`            | 覆盖认证/令牌生命周期、各业务域 Handler 契约、Meilisearch 客户端、迁移器      |
| Go Worker 测试    | `go test ./...`            | 覆盖图片缩放/压缩、体积不变大不覆盖、路径穿越拦截、损坏文件处理、事件契约校验 |
| 前端组件/逻辑测试 | Vitest 1 + Testing Library | 覆盖组件渲染、工具函数、API 请求                                              |
| 契约测试          | `node --test` + Ajv        | 验证 OpenAPI/JSON Schema 示例、生成类型与 Zod 一致性                          |
| 浏览器 E2E        | Playwright                 | Docker 栈冒烟流程（`npm run test:e2e`）                                       |
| Docker API 回归   | Node.js fetch              | 拉起完整 Compose 环境，从客户侧验证接口链路                                   |
| CI                | GitHub Actions             | 自动执行 lint → typecheck → 契约 → 测试 → build + Docker 回归                 |

```bash
npm run lint               # ESLint（前端 + 共享包）
npm run typecheck          # TypeScript 检查（前端 + 共享包）
npm test                   # Go 各服务 + 前端 Vitest
npm run test:go            # api/ + realtime/ + worker/ 的 go test
npm run test:contract      # OpenAPI + 事件契约测试
npm run generate:contracts # 重新生成 TS/Go 契约类型
npm run check:contracts    # 生成的产物与契约不一致时失败
npm run build              # 构建 shared → frontend
npm run test:acceptance    # Docker API 端到端回归
npm run test:e2e           # Playwright 冒烟测试
```

覆盖率：前端 Vitest 门禁为语句/行/函数 ≥ 80%、分支 ≥ 70%，统计范围为 `frontend/vitest.config.ts` 显式列出的模块。Go 覆盖率由 CI 中 `go test -cover ./...` 按包输出（目前较高的是 `worker/internal/imageproc`、`worker/internal/contract`、`api/internal/auth` 与 `api/internal/handler`），尚未设置全仓 Go 覆盖率阈值。

> 完整测试验收说明见 [docs/testing-acceptance.md](./docs/testing-acceptance.md)。

---

## CI/CD

**GitHub Actions** 配置位于 `.github/workflows/ci.yml`。

| 触发条件                | 说明                      |
| ----------------------- | ------------------------- |
| `push` 到 `main`        | 代码合入主干时自动运行    |
| `push` 到 `codex/**`    | AI 辅助开发分支同步检查   |
| `push` 到 `refactor/**` | 多语言改造分支同步检查    |
| `pull_request`          | PR 合并前必须通过所有检查 |

| Job                   | 执行内容                                                                      |
| --------------------- | ----------------------------------------------------------------------------- |
| `go-api-tests`        | `gofmt` 检查 → `go vet` → `go test -cover`（`api/`）                          |
| `go-realtime-tests`   | `gofmt` 检查 → `go vet` → `go test -cover`（`realtime/`）                     |
| `go-worker-tests`     | `gofmt` 检查 → `go vet` → `go test -cover`（`worker/`）                       |
| `code-level-tests`    | lint → typecheck → 契约漂移检查 → 契约 + 前端测试 → build，上传前端覆盖率制品 |
| `customer-regression` | 依赖前者通过，启动 Docker Compose 整栈，运行 API 回归测试，上传验收报告       |

---

## 数据库设计

Schema 源文件：`api/migrations/0001_baseline.sql`（由 `api/cmd/migrate` 执行）。

| 实体                | 说明                                                     |
| ------------------- | -------------------------------------------------------- |
| `user`              | 用户账号（学号、手机号、密码哈希、角色、启用状态）       |
| `user_profile`      | 用户资料（头像、昵称、院系、年级、信用分、简介）         |
| `product`           | 商品（标题、描述、价格、原价、分类、状态、浏览量）       |
| `product_image`     | 商品图片（支持多图，含排序）                             |
| `category`          | 商品分类（由迁移器幂等写入默认值）                       |
| `orders`            | 订单（买家/卖家/商品关联、价格快照、线下交易地点和时间） |
| `chat_session`      | 消息会话（买家+卖家+商品三元组唯一）                     |
| `chat_message`      | 消息记录（内容、类型、已读/撤回标记）                    |
| `favorite`          | 收藏关系（用户×商品唯一约束）                            |
| `refresh_session`   | 刷新令牌会话（哈希存储、支持 Token 轮转与吊销）          |
| `schema_migrations` | 已执行迁移版本、校验和与“认领”标记                       |

---

## 后续规划

- 移动端响应式适配优化（当前以桌面端为主）
- 商品推荐算法与搜索结果排序优化
- 完善后台权限控制与操作日志
- 补充带托管数据库与对象存储的全栈生产部署方案

---

## 简历描述参考

> 以下描述适合直接用于简历项目经历栏，可根据实际情况微调。

基于 TypeScript Monorepo 与多语言后端构建校园二手交易平台：前端 React 18 + Vite，后端为 Go 公共 API（chi + pgx）覆盖全部 REST 业务域，另有 Go WebSocket 网关（Redis Pub/Sub 实时聊天）、Go 搜索同步服务（Meilisearch）以及 Go 图片 Worker + Rust AVIF/WebP 编解码 sidecar。以 `contracts/openapi.yaml` 与带版本的 JSON Schema 为契约源生成 TypeScript/Go 类型，并在 CI 中校验生成物漂移与 Zod 一致性。设计双 Token 认证（访问令牌内存存储 + httpOnly 刷新 Cookie），支持无感刷新，并基于 Redis 实现认证接口限流与 access token `jti` 黑名单吊销。用由 Go 迁移器执行的版本化 SQL 迁移替代 Node/Prisma 数据层，支持存量库“认领”与校验和防篡改。构建多层测试体系（Go Handler/服务测试、Vitest、契约测试、Playwright、k6、Docker API 回归），并通过 GitHub Actions 自动化 lint → typecheck → 契约 → 测试 → build → Docker 回归全流程。

---

## License

Copyright (c) 2026 **WangZhongWu**

本项目仅供**个人学习与作品集展示**使用。
完整许可条款见 [LICENSE](./LICENSE) 文件。
